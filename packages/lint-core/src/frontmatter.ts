import { parseDocument } from 'yaml';
import type { Frontmatter } from './types.js';

/**
 * Parses the `---` block at the top of SKILL.md the way Claude Code reads it: the block must start on line 1, and
 * YAML that does not parse (or is not a mapping) means the skill loads with no fields at all.
 */
export function parseFrontmatter(source: string): Frontmatter {
  const lines = source.split('\n');
  const empty = (error: string, bodyStartLine = 1): Frontmatter => ({ data: {}, error, keyLines: {}, bodyStartLine });
  if (lines[0]?.trimEnd() !== '---') return empty('SKILL.md does not start with a --- line');
  const end = lines.findIndex((l, i) => i > 0 && l.trimEnd() === '---');
  if (end === -1) return empty('The frontmatter block is never closed with ---');
  const yamlText = lines.slice(1, end).join('\n');
  const doc = parseDocument(yamlText, { prettyErrors: false });
  if (doc.errors.length > 0) {
    const e = doc.errors[0]!;
    const line = e.linePos?.[0]?.line;
    return empty(`YAML does not parse${line ? ` (line ${line + 1})` : ''}: ${e.message.split('\n')[0]}`, end + 2);
  }
  const data: unknown = doc.toJS();
  if (data === null || data === undefined) return { data: {}, keyLines: {}, bodyStartLine: end + 2 };
  if (typeof data !== 'object' || Array.isArray(data))
    return empty('The frontmatter is not a key: value mapping', end + 2);
  const keyLines: Record<string, number> = {};
  for (let i = 1; i < end; i++) {
    const m = /^([A-Za-z0-9_-]+)\s*:/.exec(lines[i] ?? '');
    if (m?.[1] && !(m[1] in keyLines)) keyLines[m[1]] = i + 1;
  }
  return { data: data as Record<string, unknown>, keyLines, bodyStartLine: end + 2 };
}
