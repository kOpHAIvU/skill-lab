/**
 * Early stopping for L4 cases (spec §10.3): runs go in rounds per arm, and a case may stop at fixed points only, so
 * the stopping rule is known before any run and cannot be tuned to the data.
 */

/** Points where a case may stop, besides the configured maximum, which always ends it. */
export const STOP_POINTS = [3, 5] as const;

/** A baseline from the shared pool counts as one-sided when its pass rate is at or beyond these. */
export const BASELINE_ONE_SIDED = { low: 0.1, high: 0.9 } as const;

/** The run counts per arm at which to look, ending at `max`. */
export function stopPoints(max: number): number[] {
  return [...new Set([...STOP_POINTS.filter((p) => p < max), max])].sort((a, b) => a - b);
}

export interface ArmTally {
  passed: number;
  /** Scored runs (infra runs are left out). */
  runs: number;
}

const unanimous = (a: ArmTally) => a.runs > 0 && (a.passed === 0 || a.passed === a.runs);

/**
 * Whether a case can stop at this point: the outcome is already one-sided. Both arms must be unanimous (all pass or
 * all fail: 3/3 vs 0/3, both 3/3, both 0/3, 0/3 vs 3/3). With a reused baseline the "without" arm is the shared pool:
 * it counts as one-sided at a pass rate of 10 % or less, or 90 % or more.
 */
export function canStopEarly(withArm: ArmTally, without: ArmTally | { pooled_rate: number }): boolean {
  if (!unanimous(withArm)) return false;
  if ('pooled_rate' in without) {
    return without.pooled_rate <= BASELINE_ONE_SIDED.low || without.pooled_rate >= BASELINE_ONE_SIDED.high;
  }
  return without.runs === withArm.runs && unanimous(without);
}
