import { readBaseline, type PoolBenchScore, type PoolFile } from '@skill-lab/registry';
import { scoreBench, type BenchScoreRun } from '@skill-lab/scoring';

const runKey = (r: { source: string; run_id: number; attempt: number }) => `${r.source}#${r.run_id}#${r.attempt}`;

/**
 * G3 for one pool (spec §9.2): the skill's own "with" runs, against its own "without" runs plus the shared baseline
 * runs of the same model, test set and case (spec §10.3). Baseline runs held for review are left out, including the
 * pool's own copy of a held run. Returns undefined when the pool has no L4 runs.
 */
export async function poolBenchScore(
  registry: string,
  pool: PoolFile,
  caseOrder: readonly string[],
): Promise<PoolBenchScore | undefined> {
  const own = pool.bench_runs ?? [];
  if (!own.length) return undefined;
  const names = [...new Set([...caseOrder.filter((c) => own.some((r) => r.case === c)), ...own.map((r) => r.case)])];
  const runs: BenchScoreRun[] = [];
  const fromBaseline = new Map<string, number>();
  for (const name of names) {
    const base = await readBaseline(registry, pool.model, pool.test_set, name);
    const held = new Set((base?.runs ?? []).filter((r) => r.held).map(runKey));
    const mine = own.filter((r) => r.case === name && !(r.arm === 'without' && held.has(runKey(r))));
    const seen = new Set(mine.filter((r) => r.arm === 'without').map(runKey));
    const shared = (base?.runs ?? []).filter((r) => !r.held && !seen.has(runKey(r)));
    fromBaseline.set(name, shared.length);
    runs.push(...mine.map((r) => ({ ...r })));
    runs.push(...shared.map((r) => ({ ...r, case: name, arm: 'without' as const })));
  }
  const s = scoreBench(runs, { cases: names });
  const stopped = (name: string) => {
    const at = own.filter((r) => r.case === name && r.stopped_at !== undefined).map((r) => r.stopped_at!);
    return at.length ? { stopped_at: Math.min(...at) } : {};
  };
  const arm = (a: { passed: number; runs: number }) => ({ passed: a.passed, runs: a.runs });
  return {
    status: s.status,
    reason: s.reason,
    with: arm(s.with),
    without: arm(s.without),
    delta: s.delta,
    delta_ci90: s.delta_ci90,
    p: s.p === null ? null : round(s.p),
    cost_ratio: s.cost ? round(s.cost.ratio) : null,
    duration_ratio: s.duration ? round(s.duration.ratio) : null,
    cases: s.cases.map((c) => ({
      name: c.name,
      with: arm(c.with),
      without: arm(c.without),
      baseline_runs: fromBaseline.get(c.name) ?? 0,
      delta: c.delta,
      fisher_p: c.fisher_p === null ? null : round(c.fisher_p),
      worse: c.worse,
      ...stopped(c.name),
    })),
    worse_cases: s.worse_cases,
    ...(s.runs_needed !== undefined ? { runs_needed: s.runs_needed } : {}),
    excluded: s.excluded,
  };
}

const round = (n: number) => Math.round(n * 10000) / 10000;
