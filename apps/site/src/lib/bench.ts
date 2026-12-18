import type { PoolFile, Verdict } from '@skill-lab/registry';

/** Badge variant for a G3 status. */
export const benchVariant = {
  helps: 'success',
  cheaper: 'success',
  fail: 'destructive',
  inconclusive: 'warning',
  incomplete: 'secondary',
} as const;

/** The newest pool with trigger runs (G2) and the newest with a benchmark score (G3); pools come newest first. */
export function gatePools(pools: readonly PoolFile[]): { g2?: PoolFile; g3?: PoolFile } {
  const g2 = pools.find((p) => p.runs.length || p.quick.length);
  const g3 = pools.find((p) => p.bench_score);
  return { ...(g2 ? { g2 } : {}), ...(g3 ? { g3 } : {}) };
}

/**
 * The verdict shown for a skill version: the L0 verdict from its record, combined with G2 and G3 from its pools
 * (spec §7.3). Mirrors `skillVerdict` in @skill-lab/scoring, which the site cannot import at build time; a test keeps
 * the two in step.
 */
export function shownVerdict(l0: Verdict, pools: readonly PoolFile[]): Verdict {
  const { g2, g3 } = gatePools(pools);
  return combine({
    l0,
    g2: g2 && g2.runs.length ? g2.score.status : null,
    g3: g3?.bench_score?.status ?? null,
    disputed: Boolean(g2?.disputed || g3?.disputed),
  });
}

export function combine(input: {
  l0: Verdict;
  g2?: 'pass' | 'fail' | 'incomplete' | 'advice' | null;
  g3?: 'helps' | 'cheaper' | 'fail' | 'inconclusive' | 'incomplete' | null;
  disputed?: boolean;
}): Verdict {
  const { l0, g2, g3 } = input;
  if (l0 !== 'Validated') return l0;
  if (g2 === 'fail' || g3 === 'fail') return 'Not qualified';
  if (g2 === 'pass' && (g3 === 'helps' || g3 === 'cheaper')) return input.disputed ? 'Inconclusive' : 'Qualified';
  if (g2 === 'incomplete' || g3 === 'inconclusive' || g3 === 'incomplete') return 'Inconclusive';
  return 'Validated';
}

/** Signed points, e.g. "+30" or "−4.5". */
export const signed = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${Math.abs(n)}` : '0');

/** "80 %" from passed/runs. */
export const pct = (passed: number, runs: number) => (runs ? `${Math.round((passed / runs) * 100)} %` : '–');
