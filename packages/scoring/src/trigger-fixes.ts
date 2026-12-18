import type { Fix } from '@skill-lab/fixes';
import type { Location } from '@skill-lab/lint-core';
import { formatRate, type PromptResult, type TriggerScore } from './trigger.js';

/** Prompts quoted per fix; the report lists them all. */
export const QUOTED_PROMPTS = 5;

const quote = (ps: readonly PromptResult[]) => {
  const shown = ps
    .slice(0, QUOTED_PROMPTS)
    .map((p) => `"${p.text}"${p.instead ? ` (${p.instead} fired instead)` : ''}`);
  return `${shown.join('; ')}${ps.length > QUOTED_PROMPTS ? `; and ${ps.length - QUOTED_PROMPTS} more` : ''}`;
};

const plural = (n: number, word: string, many = `${word}s`) => `${n} ${n === 1 ? word : many}`;

/**
 * Description fixes driven by misses and stolen prompts (spec §11.2, L2–L3). `where` is the description's line in
 * SKILL.md. Fixes from the L2 quick check are `idea`: ten single runs are too few to be sure.
 */
export function triggerFixes(score: TriggerScore, where: Location): Fix[] {
  const source = score.kind === 'quick' ? 'L2' : 'L3';
  const sure = score.kind === 'quick' ? 'idea' : 'likely';
  const scope = score.kind === 'quick' ? 'Quick check (L2)' : 'Trigger test (L3)';
  const fixes: Fix[] = [];
  const misses = score.prompts.filter((p) => p.outcome === 'miss');
  const stolen = score.prompts.filter((p) => p.outcome === 'stolen');
  const should = score.tp + score.fn;
  const shouldNot = score.fp + score.tn;
  const blocks = score.kind === 'full';

  if (misses.length) {
    const below = score.recall !== null && score.recall < score.thresholds.recall;
    fixes.push({
      rule: 'trigger/misses',
      problem: `Did not fire on ${misses.length} of ${should} prompts it should handle.`,
      where,
      evidence: `${scope}: ${quote(misses)}`,
      impact:
        `Each miss lowers recall by ${formatRate(1 / should)}; recall is ${formatRate(score.recall)}` +
        (blocks && below ? `, below ${score.thresholds.recall}: blocks G2.` : '.'),
      suggestion:
        'Add the words these prompts use to the description, saying when to use the skill in the terms a user would type.',
      confidence: sure,
      source,
    });
  }
  if (stolen.length) {
    const below = score.precision !== null && score.precision < score.thresholds.precision;
    fixes.push({
      rule: 'trigger/stolen',
      problem: `Fired on ${stolen.length} of ${shouldNot} prompts that belong elsewhere.`,
      where,
      evidence: `${scope}: ${quote(stolen)}`,
      impact:
        `Precision is ${formatRate(score.precision)}` +
        (blocks && below ? `, below ${score.thresholds.precision}: blocks G2.` : '.'),
      suggestion: 'Narrow the description: say what the skill is not for, using the kind of request in these prompts.',
      confidence: sure,
      source,
    });
  }

  // A competitor that takes two or more of the skill's prompts: the descriptions overlap.
  const byRival = new Map<string, PromptResult[]>();
  for (const p of misses) if (p.instead) byRival.set(p.instead, [...(byRival.get(p.instead) ?? []), p]);
  for (const [rival, ps] of [...byRival].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]))) {
    if (ps.length < 2) continue;
    fixes.push({
      rule: 'trigger/overlap',
      problem: `${rival} fired instead on ${plural(ps.length, 'prompt')} this skill should handle.`,
      where,
      evidence: `${scope}: ${quote(ps)}`,
      impact: `Accounts for ${ps.length} of ${plural(misses.length, 'miss', 'misses')}.`,
      suggestion: `Make the difference from ${rival} explicit in the description, so Claude can tell the two apart.`,
      confidence: 'idea',
      source,
    });
  }

  const flaky = score.prompts.filter((p) => p.flaky && p.outcome !== 'incomplete');
  if (flaky.length && score.kind === 'full') {
    fixes.push({
      rule: 'trigger/flaky',
      problem: `Fired on only some runs of ${plural(flaky.length, 'prompt')}.`,
      where,
      evidence: `${scope}: ${flaky
        .slice(0, QUOTED_PROMPTS)
        .map((p) => `"${p.text}" (${p.fired} of ${p.runs})`)
        .join('; ')}${flaky.length > QUOTED_PROMPTS ? `; and ${flaky.length - QUOTED_PROMPTS} more` : ''}`,
      impact: 'Borderline prompts can tip either way on the next run.',
      suggestion: 'Say more plainly in the description whether requests like these are in scope.',
      confidence: 'idea',
      source,
    });
  }
  return fixes;
}
