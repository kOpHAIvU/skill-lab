import type { BenchStatus } from './bench.js';

/** Verdict names, as in the registry (spec §7.3). */
export type SkillVerdict = 'Unsafe' | 'Invalid' | 'Validated' | 'Qualified' | 'Not qualified' | 'Inconclusive';

/**
 * Combines the L0 verdict with G2 and G3 (spec §7.3): Unsafe and Invalid stand; a failed G2 or G3 is Not qualified;
 * G2 and G3 both passing is Qualified; an inconclusive or incomplete result is Inconclusive; with no L3 or no L4 result
 * the skill stays Validated. A disputed result (two or more deleted runs) can be shown, but never qualifies.
 */
export function skillVerdict(input: {
  l0: SkillVerdict;
  g2?: 'pass' | 'fail' | 'incomplete' | 'advice' | null;
  g3?: BenchStatus | null;
  disputed?: boolean;
}): SkillVerdict {
  const { l0, g2, g3 } = input;
  if (l0 !== 'Validated') return l0;
  if (g2 === 'fail' || g3 === 'fail') return 'Not qualified';
  const g2Done = g2 === 'pass';
  const g3Done = g3 === 'helps' || g3 === 'cheaper';
  if (g2Done && g3Done) return input.disputed ? 'Inconclusive' : 'Qualified';
  if (g2 === 'incomplete' || g3 === 'inconclusive' || g3 === 'incomplete') return 'Inconclusive';
  return 'Validated';
}
