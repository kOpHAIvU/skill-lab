import type { Fix } from '@skill-lab/fixes';
import type { Skill } from '@skill-lab/lint-core';
import type { CheckedReview } from './parse.js';

/** Every L1 fix says it came from Claude and never changes a verdict (spec §8.1, §11.3). */
export const L1_LABEL = 'Claude review (L1)';
const ADVICE = 'Advice from Claude; it does not change the verdict.';

const oneLine = (s: string) => s.replace(/\s+/g, ' ').trim();

/** Turns a checked review into fixes for the author: `likely` for rewrites and moves, `idea` for the rest. */
export function reviewFixes(review: CheckedReview, skill: Skill): Fix[] {
  const file = `${skill.dir}/SKILL.md`;
  const fixes: Fix[] = [];
  const current = skill.frontmatter.data['description'];
  const { description: d } = review;
  if (
    d.verdict === 'rewrite' &&
    d.proposed &&
    (typeof current !== 'string' || oneLine(current) !== oneLine(d.proposed))
  ) {
    fixes.push({
      rule: 'review/description',
      problem: 'The description could say more clearly what the skill does and when to use it.',
      where: { file, line: skill.frontmatter.keyLines['description'] ?? 1 },
      evidence: `${L1_LABEL}: ${oneLine(d.reason)}`,
      impact: `The description decides when Claude loads the skill; L3 measures it. ${ADVICE}`,
      suggestion: d.proposed.trim(),
      confidence: 'likely',
      source: 'L1',
    });
  }
  for (const s of review.sections) {
    const move = s.action === 'move';
    fixes.push({
      rule: move ? 'review/move-to-references' : 'review/cut-section',
      problem: move
        ? `Section "${s.heading}" is reference material Claude only needs sometimes.`
        : `Section "${s.heading}" adds little.`,
      where: { file, line: s.headingLine },
      evidence: `${L1_LABEL}: ${oneLine(s.reason)}`,
      impact: `Every line of SKILL.md is loaded each time the skill runs. ${ADVICE}`,
      suggestion: move
        ? `Move it to \`${s.file ?? 'references/<name>.md'}\` and link to it from SKILL.md, saying when to read it.`
        : 'Remove the section, or keep only the lines Claude needs every time.',
      confidence: move ? 'likely' : 'idea',
      source: 'L1',
    });
  }
  for (const u of review.unclear) {
    fixes.push({
      rule: 'review/unclear',
      problem: oneLine(u.problem),
      where: { file, line: u.line },
      evidence: `${L1_LABEL} quotes: "${oneLine(u.quote)}"`,
      impact: ADVICE,
      suggestion: u.suggestion.trim(),
      confidence: 'idea',
      source: 'L1',
    });
  }
  return fixes;
}
