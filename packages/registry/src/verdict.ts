import type { Review, Verdict } from './types.js';

/**
 * L0 verdict (spec §7.3): Unsafe if G0 blocks, Invalid if G1 fails, else Validated. A G0 `review` finding keeps the
 * skill Validated; the report shows the warning until a maintainer clears it in reviews.yaml.
 * An upheld safety review makes the skill Unsafe.
 */
export function l0Verdict(
  g0: 'pass' | 'review' | 'unsafe',
  g1Passed: boolean,
  reviews: readonly Review[] = [],
): Verdict {
  if (g0 === 'unsafe') return 'Unsafe';
  if (g0 === 'review' && reviews.some((r) => r.kind === 'safety' && r.decision === 'upheld')) return 'Unsafe';
  if (!g1Passed) return 'Invalid';
  return 'Validated';
}
