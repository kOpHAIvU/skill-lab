import { access, readdir } from 'node:fs/promises';
import { dirname, join, relative, resolve, sep } from 'node:path';

const SKIP = new Set(['.git', 'node_modules', '.next', 'out', 'dist', 'build']);

async function isFile(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

/** Skill folders at or under `path`: the folder itself if it holds SKILL.md, else every folder below that does. */
export async function findSkills(path: string): Promise<string[]> {
  const abs = resolve(path);
  if (await isFile(join(abs, 'SKILL.md'))) return [abs];
  const found: string[] = [];
  async function walk(dir: string): Promise<void> {
    const entries = await readdir(dir, { withFileTypes: true });
    if (entries.some((e) => e.isFile() && e.name === 'SKILL.md')) {
      found.push(dir);
      return;
    }
    for (const e of entries) if (e.isDirectory() && !SKIP.has(e.name)) await walk(join(dir, e.name));
  }
  await walk(abs);
  return found.sort();
}

/** The repo a path belongs to: the nearest folder above it with `.git`, else `fallback`. */
export async function findRepoRoot(path: string, fallback: string): Promise<string> {
  let dir = resolve(path);
  for (;;) {
    if (await isFile(join(dir, '.git'))) return dir;
    const up = dirname(dir);
    if (up === dir) return resolve(fallback);
    dir = up;
  }
}

/** A path relative to the repo root with forward slashes; `.` for the root itself. */
export function repoRelative(root: string, abs: string): string {
  return relative(root, abs).split(sep).join('/') || '.';
}
