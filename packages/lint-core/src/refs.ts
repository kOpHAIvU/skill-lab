import { posix } from 'node:path';
import { closest } from './text.js';
import type { RepoContext, Skill } from './types.js';

/** How a reference turned out (spec §8.1). */
export type RefStatus = 'ok' | 'broken-link' | 'missing-path' | 'missing-script' | 'missing-skill' | 'unverifiable';

export type RefKind = 'link' | 'path' | 'npm-script' | 'make-target' | 'script-file' | 'skill' | 'package' | 'url';

export interface Ref {
  kind: RefKind;
  /** The text as written. */
  raw: string;
  /** Repo-relative file the reference is in. */
  file: string;
  line: number;
  status: RefStatus;
  /** Why it is unverifiable, or what was looked for. */
  note?: string;
  /** Closest existing match, which becomes the suggested fix (spec §11). */
  suggestion?: string;
}

const KNOWN_EXT =
  /\.(?:md|mdx|txt|json|ya?ml|toml|ini|cfg|conf|env\.example|[cm]?[jt]sx?|css|scss|html|py|sh|bash|ps1|rb|go|rs|java|kt|kts|gradle|properties|xml|sql|graphql|proto|swift|php|cs|c|h|cpp|hpp|vue|svelte|lock)$/i;
const GLOB_OR_PLACEHOLDER = /[*?{}<>[\]|$]|\.\.\.|\bxxx\b|\bfoo\b|\bexample\b|^\/|^~|:\/\//i;
const SCRIPT_PATH = /^(?:\.\/)?(?:[\w.-]+\/)*[\w.-]+\.(?:sh|bash|py|js|mjs|ts|ps1)$/;
const SKILL_NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** Text of a Markdown file with fenced code blocks blanked out, keeping line numbers. */
export function stripFences(markdown: string): string {
  let inFence = false;
  return markdown
    .split('\n')
    .map((line) => {
      if (/^\s*(?:```|~~~)/.test(line)) {
        inFence = !inFence;
        return '';
      }
      return inFence ? '' : line;
    })
    .join('\n');
}

function exists(repo: RepoContext, path: string): boolean {
  const files = repo.files;
  if (!files) return false;
  const p = posix.normalize(path).replace(/\/+$/, '');
  if (files.has(p)) return true;
  const prefix = `${p}/`;
  for (const f of files) if (f.startsWith(prefix)) return true;
  return false;
}

function inSubmodule(repo: RepoContext, path: string): boolean {
  return (repo.submodules ?? []).some((s) => path === s || path.startsWith(`${s}/`));
}

/** Closest repo file by file name, preferring one with the same name in another folder. */
function closestFile(repo: RepoContext, path: string): string | undefined {
  const files = [...(repo.files ?? [])];
  const base = posix.basename(path);
  const sameName = files.filter((f) => posix.basename(f) === base);
  if (sameName.length) return closest(path, sameName, Infinity);
  const near = closest(
    base,
    files.map((f) => posix.basename(f)),
    3,
  );
  return near ? files.find((f) => posix.basename(f) === near) : undefined;
}

/** "your `src/theme.ts`": the reference is about the reader's own project (spec §8.1). */
function aboutUserProject(lineText: string, token: string): boolean {
  const before = lineText.slice(0, Math.max(0, lineText.indexOf(token)));
  return /\b(?:your|the user'?s|their)(?:\s+own)?(?:\s+project'?s?)?\s*$/i.test(before);
}

/** "Build `out/story.html`", "save it as `report.md`": a file the skill tells Claude to create, not one it relies on. */
export function isOutput(lineText: string, token: string): boolean {
  const before = lineText.slice(0, Math.max(0, lineText.indexOf(token)));
  return /\b(?:build|create|write|save|generate|produce|output|export|make|add|scaffold)s?\b(?:\s+(?:it|this|them|the\s+\w+|a\s+(?:new\s+)?\w+))?(?:\s+(?:as|to|into|in|at))?\s*$/i.test(
    before,
  );
}

function resolvePath(skill: Skill, repo: RepoContext, fromFile: string, target: string): string | undefined {
  const fromDir = posix.dirname(`${skill.dir}/${fromFile}`);
  const candidates =
    target.startsWith('./') || target.startsWith('../')
      ? [posix.join(fromDir, target)]
      : [posix.join(skill.dir, target), posix.normalize(target), posix.join(fromDir, target)];
  return candidates.find((c) => !c.startsWith('..') && exists(repo, c));
}

/** Every link and inline-code reference in the skill's Markdown files, classified and resolved. */
export function resolveRefs(skill: Skill, repo: RepoContext): Ref[] {
  if (!repo.files) return [];
  const refs: Ref[] = [];
  const otherSkills = (repo.skills ?? []).filter((s) => s !== skill.folder);

  for (const file of skill.files) {
    if (!/\.mdx?$/i.test(file.path)) continue;
    const repoFile = `${skill.dir}/${file.path}`;
    const lines = stripFences(file.content).split('\n');
    lines.forEach((text, i) => {
      const line = i + 1;
      const add = (ref: Omit<Ref, 'file' | 'line'>) => refs.push({ file: repoFile, line, ...ref });

      // Markdown links and images: [text](target "title")
      for (const m of text.matchAll(/!?\[[^\]]*\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)/g)) {
        const target = decodeURI(m[1] ?? '').split('#')[0] ?? '';
        if (!target || /^[a-z][a-z0-9+.-]*:/i.test(target)) continue;
        const from = posix.dirname(repoFile);
        const resolved = posix.join(from, target);
        if (resolved.startsWith('..')) {
          add({ kind: 'link', raw: m[1] ?? '', status: 'broken-link', note: 'Points outside the repo.' });
        } else if (inSubmodule(repo, resolved)) {
          add({ kind: 'link', raw: m[1] ?? '', status: 'unverifiable', note: 'Inside a git submodule.' });
        } else if (exists(repo, resolved)) {
          add({ kind: 'link', raw: m[1] ?? '', status: 'ok' });
        } else {
          const suggestion = closestFile(repo, resolved);
          add({
            kind: 'link',
            raw: m[1] ?? '',
            status: 'broken-link',
            note: resolved,
            ...(suggestion ? { suggestion: posix.relative(from, suggestion) } : {}),
          });
        }
      }

      // Inline code: `token`
      for (const m of text.matchAll(/(?<!`)`([^`\n]+)`(?!`)/g)) {
        const raw = (m[1] ?? '').trim();
        if (!raw) continue;
        const ctxBefore = text.slice(0, m.index);
        const ctxAfter = text.slice((m.index ?? 0) + m[0].length);

        if (/^https?:\/\//i.test(raw)) {
          // Checked over the network in the daily run (refs/dead-url), not here.
          continue;
        }

        const npm = /^(?:npm\s+run(?:-script)?|pnpm(?:\s+run)?|yarn(?:\s+run)?|bun\s+run)\s+([\w:.-]+)/.exec(raw);
        if (npm) {
          const name = npm[1] ?? '';
          const builtin =
            /^(?:pnpm|yarn)\s+(?:install|add|remove|dlx|exec|i|why|up|upgrade|outdated|create|init|test)\b/.test(raw);
          if (builtin) continue;
          if (!repo.npmScripts)
            add({ kind: 'npm-script', raw, status: 'unverifiable', note: 'The repo has no package.json.' });
          else if (repo.npmScripts.has(name)) add({ kind: 'npm-script', raw, status: 'ok' });
          else {
            const suggestion = closest(name, [...repo.npmScripts]);
            add({
              kind: 'npm-script',
              raw,
              status: 'missing-script',
              note: `No npm script "${name}".`,
              ...(suggestion ? { suggestion } : {}),
            });
          }
          continue;
        }

        const make = /^make\s+([\w.-]+)/.exec(raw);
        if (make) {
          const name = make[1] ?? '';
          if (!repo.makeTargets)
            add({ kind: 'make-target', raw, status: 'unverifiable', note: 'The repo has no Makefile.' });
          else if (repo.makeTargets.has(name)) add({ kind: 'make-target', raw, status: 'ok' });
          else {
            const suggestion = closest(name, [...repo.makeTargets]);
            add({
              kind: 'make-target',
              raw,
              status: 'missing-script',
              note: `No Make target "${name}".`,
              ...(suggestion ? { suggestion } : {}),
            });
          }
          continue;
        }

        const script = /^(?:(?:ba|z)?sh\s+|python3?\s+|node\s+)?(\S+)/.exec(raw)?.[1] ?? '';
        if (
          SCRIPT_PATH.test(script) &&
          (/^(?:(?:ba|z)?sh|python3?|node)\s/.test(raw) ||
            /\.(?:sh|bash|ps1)$/.test(script) ||
            /^(?:\.\/)?scripts\//.test(script))
        ) {
          if (aboutUserProject(text, m[0])) {
            add({ kind: 'script-file', raw, status: 'unverifiable', note: "About the reader's own project." });
          } else if (resolvePath(skill, repo, file.path, script)) add({ kind: 'script-file', raw, status: 'ok' });
          else {
            const suggestion = closestFile(repo, posix.join(skill.dir, script.replace(/^\.\//, '')));
            add({
              kind: 'script-file',
              raw,
              status: 'missing-script',
              note: `No file ${script}.`,
              ...(suggestion ? { suggestion } : {}),
            });
          }
          continue;
        }

        // Skill names: `/name`, "the `name` skill", "skill `name`"
        const slash = /^\/([a-z0-9]+(?:-[a-z0-9]+)*)$/.exec(raw)?.[1];
        const named =
          SKILL_NAME.test(raw) && (/^\s*skills?\b/i.test(ctxAfter) || /\bskills?\s*$/i.test(ctxBefore))
            ? raw
            : undefined;
        const skillName = slash ?? named;
        if (skillName) {
          if (skillName === skill.folder || (repo.skills ?? []).includes(skillName))
            add({ kind: 'skill', raw, status: 'ok' });
          else {
            const suggestion = closest(skillName, otherSkills);
            add({
              kind: 'skill',
              raw,
              status: 'missing-skill',
              note: `No skill "${skillName}" in this repo.`,
              ...(suggestion ? { suggestion } : {}),
            });
          }
          continue;
        }

        // Scoped npm packages: `@scope/name`
        if (/^@[a-z0-9-~][a-z0-9-._~]*\/[a-z0-9-~][a-z0-9-._~]*$/.test(raw)) {
          if (!repo.dependencies)
            add({ kind: 'package', raw, status: 'unverifiable', note: 'The repo has no package.json.' });
          else if (repo.dependencies.has(raw)) add({ kind: 'package', raw, status: 'ok' });
          else add({ kind: 'package', raw, status: 'missing-path', note: `${raw} is not a dependency of this repo.` });
          continue;
        }

        // Paths: a known extension, a leading ./ or ../, or a trailing /
        const isPath =
          !/\s/.test(raw) &&
          !GLOB_OR_PLACEHOLDER.test(raw) &&
          (KNOWN_EXT.test(raw) || /^\.\.?\//.test(raw) || /^[\w.-]+(?:\/[\w.-]+)*\/$/.test(raw)) &&
          /^[\w./@-]+$/.test(raw);
        if (!isPath || isOutput(text, m[0])) continue;
        if (aboutUserProject(text, m[0])) {
          add({ kind: 'path', raw, status: 'unverifiable', note: "About the reader's own project." });
          continue;
        }
        const found = resolvePath(skill, repo, file.path, raw);
        if (found) add({ kind: 'path', raw, status: 'ok' });
        else if (inSubmodule(repo, posix.normalize(raw)))
          add({ kind: 'path', raw, status: 'unverifiable', note: 'Inside a git submodule.' });
        else {
          const suggestion = closestFile(repo, raw);
          add({
            kind: 'path',
            raw,
            status: 'missing-path',
            note: `Not found in the skill folder or the repo.`,
            ...(suggestion ? { suggestion } : {}),
          });
        }
      }
    });
  }
  return refs;
}

const cache = new WeakMap<Skill, WeakMap<RepoContext, Ref[]>>();

/** resolveRefs, computed once per skill and repo so each refs/* rule can share it. */
export function refsOf(skill: Skill, repo: RepoContext): Ref[] {
  let byRepo = cache.get(skill);
  if (!byRepo) cache.set(skill, (byRepo = new WeakMap()));
  let refs = byRepo.get(repo);
  if (!refs) byRepo.set(repo, (refs = resolveRefs(skill, repo)));
  return refs;
}
