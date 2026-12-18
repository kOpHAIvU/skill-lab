import { estimateTokens } from '../text.js';
import type { Rule, Skill } from '../types.js';

export const MAX_LINES = 500;
export const COMPACTION_BUDGET = 5000;

/** Largest `##` sections first: what to move to references/. */
export function largestSections(skill: Skill, limit = 3): { heading: string; line: number; lines: number }[] {
  const lines = skill.skillMd.split('\n');
  const starts = lines.flatMap((l, i) => (/^##\s/.test(l) ? [i] : []));
  return starts
    .map((start, k) => {
      const end = starts[k + 1] ?? lines.length;
      return { heading: lines[start]!.replace(/^#+\s*/, ''), line: start + 1, lines: end - start };
    })
    .sort((a, b) => b.lines - a.lines)
    .slice(0, limit);
}

const lineCount = (text: string) => (text.endsWith('\n') ? text.split('\n').length - 1 : text.split('\n').length);

export const tooLong: Rule = {
  id: 'size/too-long',
  severity: 'warning',
  check(skill) {
    const n = lineCount(skill.skillMd);
    if (n <= MAX_LINES) return [];
    return [
      {
        message: `SKILL.md is ${n} lines; the docs advise at most ${MAX_LINES}. Move reference material into separate files.`,
        location: { file: `${skill.dir}/SKILL.md` },
        data: { lines: n, limit: MAX_LINES, sections: largestSections(skill) },
      },
    ];
  },
};

export const overCompactionBudget: Rule = {
  id: 'size/over-compaction-budget',
  severity: 'warning',
  check(skill) {
    const tokens = estimateTokens(skill.skillMd);
    if (tokens <= COMPACTION_BUDGET) return [];
    const cutLine = skill.skillMd.slice(0, COMPACTION_BUDGET * 4).split('\n').length;
    return [
      {
        message: `About ${(tokens / 1000).toFixed(1)}k tokens (estimate); after compaction only the first ${COMPACTION_BUDGET.toLocaleString('en')} are kept, so content after about line ${cutLine} is lost.`,
        location: { file: `${skill.dir}/SKILL.md`, line: cutLine },
        data: { tokens, budget: COMPACTION_BUDGET, cutLine, sections: largestSections(skill) },
      },
    ];
  },
};
