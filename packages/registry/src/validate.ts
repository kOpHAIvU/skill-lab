import { execFile } from 'node:child_process';
import { access, mkdtemp, realpath, rm, unlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { promisify } from 'node:util';
import { findSkills, lintSkill, loadRepoContext, loadSkill, repoRelative } from '@skill-lab/lint-core';
import type { Finding, KnownSkill, Skill } from '@skill-lab/lint-core';
import { fixesFor, toPatch } from '@skill-lab/fixes';
import { screen } from '@skill-lab/safety';
import { readAllSkills, readReviews, readSources, writeIndex, writeSkill, paths } from './files.js';
import { buildRecord, indexEntry } from './record.js';
import type { Source, SkillRecord, Verdict } from './types.js';
import { checkUrls, deadUrlFindings, findUrls } from './urls.js';
import type { Fetcher, Resolver } from './urls.js';

const run = promisify(execFile);

/** File in a repo's root that removes all its skills from the registry (spec §13). */
export const IGNORE_FILE = '.skill-lab-ignore';

export interface ValidateOptions {
  /** registry/ folder. */
  registry: string;
  /** Only this `owner/repo`; every source when absent. */
  only?: string;
  /** Where sources are cloned from; tests point this at local repos. */
  baseUrl?: string;
  /** Check external URLs (refs/dead-url). The daily run does; a submission run may skip it. */
  urls?: boolean;
  fetcher?: Fetcher;
  resolver?: Resolver;
  now?: Date;
}

export interface SourceResult {
  source: string;
  status: 'ok' | 'opted-out' | 'error';
  sha?: string;
  error?: string;
  skills: { hash: string; name: string; path: string; verdict: Verdict; fixes: number }[];
  /** Skills left out because their frontmatter says `skill-lab: false`. */
  optedOut: string[];
}

const label = (s: Source) => `${s.owner}/${s.repo}${s.ref ? `@${s.ref}` : ''}${s.path ? `:${s.path}` : ''}`;

/**
 * Shallow clone at the default branch or `ref`. Nothing in the clone is run: hooks are off, submodules and LFS are
 * not fetched, and symlinks are checked out as plain files so a skill cannot point the loader outside the clone.
 * Owner, repo and ref passed the sources schema, so they hold no shell or option characters; execFile uses no shell.
 */
async function clone(source: Source, baseUrl: string, dir: string): Promise<string> {
  const url = `${baseUrl.replace(/\/$/, '')}/${source.owner}/${source.repo}${baseUrl.startsWith('https:') ? '.git' : ''}`;
  const env = { ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_LFS_SKIP_SMUDGE: '1', GIT_CONFIG_NOSYSTEM: '1' };
  const config = ['-c', 'core.hooksPath=/dev/null', '-c', 'core.symlinks=false', '-c', 'protocol.file.allow=always'];
  const branch = source.ref ? ['--branch', source.ref] : [];
  await run('git', [...config, 'clone', '--quiet', '--depth', '1', '--no-tags', '--single-branch', ...branch, '--', url, dir], {
    env,
    timeout: 120_000,
  });
  const { stdout } = await run('git', ['rev-parse', 'HEAD'], { cwd: dir, env });
  return stdout.trim();
}

async function exists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

const inside = (root: string, path: string) => path === root || path.startsWith(`${root}${sep}`);

/** Runs L0 on every source and writes registry/skills/<hash>.json and registry/index.json (spec §5.1, §12). */
export async function validate(options: ValidateOptions): Promise<SourceResult[]> {
  const now = options.now ?? new Date();
  const today = now.toISOString().slice(0, 10);
  const registry = resolve(options.registry);
  const baseUrl = options.baseUrl ?? 'https://github.com';
  const { sources } = await readSources(registry);
  const { reviews } = await readReviews(registry);
  const records = new Map((await readAllSkills(registry)).map((r) => [r.hash, r]));
  const touched = new Set<string>();
  const results: SourceResult[] = [];
  const work = await mkdtemp(join(tmpdir(), 'skill-lab-validate-'));

  const removeLocations = (owner: string, repo: string, within?: (path: string) => boolean) => {
    for (const r of records.values()) {
      const kept = r.locations.filter(
        (l) => !(l.owner.toLowerCase() === owner.toLowerCase() && l.repo.toLowerCase() === repo.toLowerCase() && (!within || within(l.path))),
      );
      if (kept.length !== r.locations.length) {
        r.locations = kept;
        touched.add(r.hash);
      }
    }
  };

  try {
    for (const [i, source] of sources.entries()) {
      if (options.only && `${source.owner}/${source.repo}`.toLowerCase() !== options.only.toLowerCase()) continue;
      const result: SourceResult = { source: label(source), status: 'ok', skills: [], optedOut: [] };
      results.push(result);
      const dir = join(work, String(i));
      try {
        result.sha = await clone(source, baseUrl, dir);
      } catch (e) {
        result.status = 'error';
        result.error = `Could not fetch: ${(e as Error).message.split('\n')[0] ?? ''}`.slice(0, 300);
        continue;
      }

      const inScope = (path: string) => !source.path || path === source.path || path.startsWith(`${source.path}/`);
      if (await exists(join(dir, IGNORE_FILE))) {
        result.status = 'opted-out';
        removeLocations(source.owner, source.repo, inScope);
        continue;
      }

      const root = await realpath(dir);
      const scope = resolve(root, source.path ?? '.');
      if (!inside(root, scope) || !(await exists(scope))) {
        result.status = 'error';
        result.error = `Path ${source.path ?? ''} not found at ${result.sha.slice(0, 7)}.`;
        continue;
      }

      const repo = await loadRepoContext(root);
      const skills: Skill[] = [];
      for (const abs of await findSkills(scope)) {
        const skill = await loadSkill(root, repoRelative(root, abs));
        if (skill.frontmatter.data['skill-lab'] === false) {
          result.optedOut.push(skill.dir);
          removeLocations(source.owner, source.repo, (p) => p === skill.dir);
          continue;
        }
        skills.push(skill);
      }

      const urlRefs = new Map(skills.map((s) => [s, findUrls(s)]));
      const statuses = options.urls
        ? await checkUrls(
            [...urlRefs.values()].flat().map((r) => r.url),
            options.fetcher,
            options.resolver ? { resolve: options.resolver } : {},
          )
        : new Map();

      for (const skill of skills) {
        const id = `${source.owner}/${source.repo}/${skill.dir}`;
        const known: KnownSkill[] = [...records.values()]
          .flatMap((r) =>
            r.locations.map((l) => ({
              id: `${l.owner}/${l.repo}/${l.path}`,
              hash: r.hash,
              description: r.description,
              firstSeen: l.first_seen,
            })),
          )
          .filter((k) => k.id.toLowerCase() !== id.toLowerCase());
        const g0 = screen(skill);
        const lint: Finding[] = [
          ...lintSkill(skill, { ...repo, known }),
          ...deadUrlFindings(urlRefs.get(skill) ?? [], statuses),
        ];
        const fixes = fixesFor(skill, [...g0.findings, ...lint]);
        const byFile = new Map(skill.files.map((f) => [`${skill.dir}/${f.path}`, f.content]));
        const record: SkillRecord = buildRecord({
          skill,
          g0,
          lint,
          fixes,
          patch: toPatch(fixes, (f) => byFile.get(f)),
          seen: { owner: source.owner, repo: source.repo, sha: result.sha, path: skill.dir },
          today,
          now: now.toISOString(),
          reviews,
          ...(records.has(skill.hash) ? { previous: records.get(skill.hash)! } : {}),
        });
        records.set(record.hash, record);
        touched.add(record.hash);
        result.skills.push({
          hash: record.hash,
          name: record.name,
          path: skill.dir,
          verdict: record.verdict,
          fixes: record.fixes.length,
        });
      }
    }

    for (const hash of touched) {
      const r = records.get(hash);
      if (!r) continue;
      if (r.locations.length === 0) {
        records.delete(hash);
        await unlink(join(registry, paths.skill(hash))).catch(() => undefined);
      } else {
        await writeSkill(registry, r);
      }
    }
    await writeIndex(registry, {
      version: 1,
      generated_at: now.toISOString(),
      skills: [...records.values()].map(indexEntry).sort((a, b) => a.name.localeCompare(b.name) || a.hash.localeCompare(b.hash)),
    });
  } finally {
    await rm(work, { recursive: true, force: true });
  }
  return results;
}

/** Markdown for the job summary and the submission issue. */
export function summarize(results: readonly SourceResult[], reportUrl: (hash: string) => string): string {
  const lines: string[] = [];
  for (const r of results) {
    const at = r.sha ? ` at \`${r.sha.slice(0, 7)}\`` : '';
    if (r.status === 'error') {
      lines.push(`**${r.source}**: ${r.error ?? 'failed'}`);
      continue;
    }
    if (r.status === 'opted-out') {
      lines.push(`**${r.source}**${at}: opted out with \`${IGNORE_FILE}\`; removed from the registry.`);
      continue;
    }
    lines.push(`**${r.source}**${at}: ${r.skills.length} skill${r.skills.length === 1 ? '' : 's'} checked.`, '');
    if (r.skills.length) {
      lines.push('| Skill | Verdict | Fixes |', '|---|---|---|');
      for (const s of r.skills) lines.push(`| [${s.name}](${reportUrl(s.hash)}) \`${s.path}\` | ${s.verdict} | ${s.fixes} |`);
    }
    for (const p of r.optedOut) lines.push(`- \`${p}\` opted out with \`skill-lab: false\`.`);
    lines.push('');
  }
  return `${lines.join('\n').trim()}\n`;
}

