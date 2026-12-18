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
    h.update(f.path)
      .update('\0')
      .update(f.binary ? `binary:${f.digest ?? ''}` : f.content)
      .update('\0');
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

/** Binary when the first 8 KB hold a NUL byte or are not valid UTF-8 (the check git and most editors use). */
export function isBinary(bytes: Uint8Array): boolean {
  const head = bytes.subarray(0, 8192);
  if (head.includes(0)) return true;
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(head.length < bytes.length ? trimPartial(head) : head);
    return false;
  } catch {
    return true;
  }
}

/** Drops a UTF-8 sequence cut off at the end of the 8 KB window. */
function trimPartial(head: Uint8Array): Uint8Array {
  let end = head.length;
  let back = 0;
  while (back < 3 && end > 0 && ((head[end - 1] ?? 0) & 0xc0) === 0x80) {
    end--;
    back++;
  }
  if (end > 0 && ((head[end - 1] ?? 0) & 0xc0) === 0xc0) end--;
  return head.subarray(0, end);
}

async function walk(root: string, dir: string, out: SkillFile[]): Promise<void> {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (entry.name === '.git' || entry.name === 'node_modules') continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) await walk(root, full, out);
    else if (entry.isFile()) {
      const path = relative(root, full).split(sep).join(posix.sep);
      const bytes = await readFile(full);
      if (isBinary(bytes)) {
        out.push({ path, content: '', binary: true, digest: createHash('sha256').update(bytes).digest('hex') });
      } else {
        out.push({ path, content: bytes.toString('utf8') });
      }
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
