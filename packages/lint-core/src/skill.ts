import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { join, posix, relative, sep } from 'node:path';
import { parseFrontmatter } from './frontmatter.js';
import type { Skill, SkillFile } from './types.js';

export const SKILL_FILE = 'SKILL.md';

/** Content hash of a skill folder: sha256 over sorted paths and their bytes. */
export function hashFiles(files: SkillFile[]): string {
  const h = createHash('sha256');
  for (const f of [...files].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))) {
    h.update(f.path).update('\0').update(f.content).update('\0');
  }
  return h.digest('hex');
}

/** Builds a Skill from files already in memory. `dir` is the folder relative to the repo root. */
export function createSkill(dir: string, files: SkillFile[]): Skill {
  const normalized = dir.split(sep).join(posix.sep).replace(/\/+$/, '');
  const folder = posix.basename(normalized);
  const skillMd = files.find((f) => f.path === SKILL_FILE)?.content ?? '';
  const frontmatter = parseFrontmatter(skillMd);
  const body = skillMd
    .split('\n')
    .slice(frontmatter.bodyStartLine - 1)
    .join('\n');
  return { folder, dir: normalized, files, skillMd, frontmatter, body, hash: hashFiles(files) };
}

async function walk(root: string, dir: string, out: SkillFile[]): Promise<void> {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (entry.name === '.git' || entry.name === 'node_modules') continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) await walk(root, full, out);
    else if (entry.isFile()) {
      out.push({ path: relative(root, full).split(sep).join(posix.sep), content: await readFile(full, 'utf8') });
    }
  }
}

/** Reads a skill folder from disk. Nothing in it is executed. */
export async function loadSkill(repoRoot: string, skillDir: string): Promise<Skill> {
  const files: SkillFile[] = [];
  const abs = join(repoRoot, skillDir);
  await walk(abs, abs, files);
  return createSkill(relative(repoRoot, abs) || skillDir, files);
}
