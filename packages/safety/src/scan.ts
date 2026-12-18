import type { Skill } from '@skill-lab/lint-core';
import type { Hit } from './types.js';

const EXCERPT_MAX = 120;

export function excerpt(text: string): string {
  const t = text.trim().replace(/\s+/g, ' ');
  return t.length > EXCERPT_MAX ? `${t.slice(0, EXCERPT_MAX - 1)}…` : t;
}

/** 1-based line of a character offset. */
export function lineAt(content: string, offset: number): number {
  let line = 1;
  for (let i = 0; i < offset && i < content.length; i++) if (content.charCodeAt(i) === 10) line++;
  return line;
}

/** Path of a file relative to the repo root, as findings report it. */
export function repoPath(skill: Skill, file: string): string {
  return skill.dir ? `${skill.dir}/${file}` : file;
}

/**
 * Runs each pattern over every line of every file and reports one hit per matching line.
 * Patterns must not use the `g` flag.
 */
export function scanLines(skill: Skill, patterns: readonly RegExp[], message: string): Hit[] {
  const hits: Hit[] = [];
  for (const file of skill.files) {
    file.content.split('\n').forEach((text, i) => {
      if (patterns.some((p) => p.test(text))) {
        hits.push({ file: repoPath(skill, file.path), line: i + 1, message, excerpt: excerpt(text) });
      }
    });
  }
  return hits;
}
