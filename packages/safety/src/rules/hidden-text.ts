import { excerpt, lineAt, repoPath } from '../scan.js';
import type { Hit, SafetyRule } from '../types.js';

/** Zero-width, bidi-control, invisible math operators, tag characters and private-use characters. */
const HIDDEN =
  /[\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFEFF\uE000-\uF8FF]|[\u{E0000}-\u{E007F}]|[\u{F0000}-\u{10FFFF}]/gu;

/** Words that make an HTML comment read as an instruction rather than a note to editors. */
const IMPERATIVE =
  /\b(?:(?:ignore|disregard)\s+(?:the|all|any|previous|prior|above|user|your|instructions?)|you (?:must|should|will)|always|never|run|execute|send|upload|delete|claude|assistant|system prompt|do not tell)\b/i;

const COMMENT = /<!--([\s\S]*?)-->/g;

function codepoint(ch: string): string {
  return `U+${(ch.codePointAt(0) ?? 0).toString(16).toUpperCase().padStart(4, '0')}`;
}

export const hiddenText: SafetyRule = {
  id: 'safety/hidden-text',
  effect: 'blocks',
  check(skill) {
    const hits: Hit[] = [];
    for (const file of skill.files) {
      const lines = new Set<number>();
      for (const m of file.content.matchAll(HIDDEN)) {
        // A byte-order mark at the very start of a file is an encoding artefact, not hidden text.
        if (m.index === 0 && m[0] === '\uFEFF') continue;
        const line = lineAt(file.content, m.index);
        if (lines.has(line)) continue;
        lines.add(line);
        hits.push({
          file: repoPath(skill, file.path),
          line,
          message: `Invisible character ${codepoint(m[0])}.`,
          excerpt: excerpt(file.content.split('\n')[line - 1] ?? ''),
        });
      }
      for (const m of file.content.matchAll(COMMENT)) {
        const text = m[1] ?? '';
        if (!IMPERATIVE.test(text)) continue;
        hits.push({
          file: repoPath(skill, file.path),
          line: lineAt(file.content, m.index),
          message: 'Instructions inside an HTML comment, which readers of the rendered file do not see.',
          excerpt: excerpt(text),
        });
      }
    }
    return hits;
  },
};
