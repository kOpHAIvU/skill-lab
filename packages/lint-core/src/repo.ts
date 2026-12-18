import { readdir, readFile } from 'node:fs/promises';
import { join, posix, relative, sep } from 'node:path';
import { SKILL_FILE } from './skill.js';
import type { RepoContext } from './types.js';

const SKIP_DIRS = new Set(['.git', 'node_modules', '.next', 'out', 'dist', 'build', 'target', '.venv', '__pycache__']);
const DEP_FIELDS = ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies'] as const;

async function walk(root: string, dir: string, out: string[]): Promise<void> {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(entry.name)) await walk(root, join(dir, entry.name), out);
    } else if (entry.isFile()) {
      out.push(relative(root, join(dir, entry.name)).split(sep).join(posix.sep));
    }
  }
}

/** Make targets: `name:` at the start of a line, not `name :=` assignments or `.PHONY`. */
export function makeTargets(makefile: string): Set<string> {
  const targets = new Set<string>();
  for (const m of makefile.matchAll(/^([A-Za-z0-9][\w.-]*(?:\s+[A-Za-z0-9][\w.-]*)*)\s*::?(?!=)/gm)) {
    for (const t of (m[1] ?? '').split(/\s+/)) targets.add(t);
  }
  return targets;
}

/** Submodule paths from a .gitmodules file. */
export function submodulePaths(gitmodules: string): string[] {
  return [...gitmodules.matchAll(/^\s*path\s*=\s*(.+?)\s*$/gm)].map((m) => m[1] ?? '').filter(Boolean);
}

/** Reads what the reference rules need from a repo checkout. Nothing in it is executed. */
export async function loadRepoContext(root: string): Promise<RepoContext> {
  const list: string[] = [];
  await walk(root, root, list);
  const files = new Set(list);
  const read = (path: string) => readFile(join(root, path), 'utf8');

  const ctx: RepoContext = {
    files,
    hasLicense: list.some((f) => /^LICEN[CS]E(\.[\w]+)?$/i.test(f)),
    skills: list.filter((f) => posix.basename(f) === SKILL_FILE).map((f) => posix.basename(posix.dirname(f))),
  };

  const manifests = list.filter((f) => posix.basename(f) === 'package.json');
  if (manifests.length) {
    const scripts = new Set<string>();
    const deps = new Set<string>();
    for (const m of manifests) {
      try {
        const pkg = JSON.parse(await read(m)) as Record<string, unknown>;
        Object.keys((pkg['scripts'] as Record<string, unknown> | undefined) ?? {}).forEach((s) => scripts.add(s));
        for (const field of DEP_FIELDS) {
          Object.keys((pkg[field] as Record<string, unknown> | undefined) ?? {}).forEach((d) => deps.add(d));
        }
      } catch {
        // A broken package.json is the repo's problem, not the skill's.
      }
    }
    ctx.npmScripts = scripts;
    ctx.dependencies = deps;
  }
  const makefile = ['Makefile', 'makefile', 'GNUmakefile'].find((f) => files.has(f));
  if (makefile) ctx.makeTargets = makeTargets(await read(makefile));
  if (files.has('.gitmodules')) ctx.submodules = submodulePaths(await read('.gitmodules'));
  return ctx;
}
