import { cmh, fisherLess, normalQuantile, riskDifference, welchLess, wilson, type Stratum } from './stats.js';

/** G3 benchmark scoring (spec §9.2). */

export interface BenchScoreRun {
  case: string;
  arm: 'with' | 'without';
  status: 'ok' | 'infra';
  passed: boolean;
  cost_usd: number | null;
  duration_ms: number;
}

export interface BenchThresholds {
  /** Pass (helps) needs at least this delta, in points. */
  helps: number;
  /** Pass (cheaper) needs the delta within ± this many points. */
  same: number;
  /** Pass (cheaper) needs mean cost or time this much lower (0.2 = 20 %). */
  cheaper: number;
  /** Significance level for CMH, Fisher and the cost test. */
  alpha: number;
}

export const BENCH_THRESHOLDS: BenchThresholds = { helps: 10, same: 5, cheaper: 0.2, alpha: 0.1 };

export interface ArmStats {
  passed: number;
  runs: number;
  /** Pass rate, 0–1; null without runs. */
  rate: number | null;
  /** 95 % Wilson interval of the pass rate. */
  ci95: { low: number; high: number } | null;
}

export interface BenchCaseScore {
  name: string;
  with: ArmStats;
  without: ArmStats;
  /** Points; null unless both arms have runs. */
  delta: number | null;
  /** One-sided Fisher p that the skill makes this case worse. */
  fisher_p: number | null;
  worse: boolean;
}

export interface CostCompare {
  with_mean: number;
  without_mean: number;
  /** with / without. */
  ratio: number;
  /** One-sided Welch p that the skill is cheaper (or faster). */
  p: number;
}

export type BenchStatus = 'helps' | 'cheaper' | 'fail' | 'inconclusive' | 'incomplete';

export interface BenchScore {
  status: BenchStatus;
  /** Why, in one line, for the report and the job summary. */
  reason: string;
  with: ArmStats;
  without: ArmStats;
  /** Mantel–Haenszel delta across cases, in points. */
  delta: number | null;
  /** 90 % interval of the delta, in points. */
  delta_ci90: { low: number; high: number } | null;
  /** Two-sided CMH p. */
  p: number | null;
  cost: CostCompare | null;
  duration: CostCompare | null;
  cases: BenchCaseScore[];
  worse_cases: string[];
  /** Inconclusive: about how many more runs per arm would likely settle it. */
  runs_needed?: number;
  /** Runs left out: infrastructure failures. */
  excluded: number;
  thresholds: BenchThresholds;
}

const points = (x: number) => Math.round(x * 1000) / 10;

function arm(runs: readonly BenchScoreRun[]): ArmStats {
  const passed = runs.filter((r) => r.passed).length;
  if (!runs.length) return { passed: 0, runs: 0, rate: null, ci95: null };
  return { passed, runs: runs.length, rate: passed / runs.length, ci95: wilson(passed, runs.length) };
}

function compare(withV: number[], withoutV: number[]): CostCompare | null {
  if (!withV.length || !withoutV.length) return null;
  const mean = (v: number[]) => v.reduce((s, n) => s + n, 0) / v.length;
  const w = mean(withV);
  const wo = mean(withoutV);
  if (wo <= 0) return null;
  return { with_mean: w, without_mean: wo, ratio: w / wo, p: welchLess(withV, withoutV) };
}

/**
 * Scores one skill version on one test set: pass rates per case and arm, the stratified delta, per-case Fisher tests,
 * cost and time, then the decision in the order of spec §9.2. `cases` fixes the order (test-set order); cases not
 * listed are appended in the order they first appear.
 */
export function scoreBench(
  runs: readonly BenchScoreRun[],
  options: { cases?: readonly string[]; thresholds?: Partial<BenchThresholds> } = {},
): BenchScore {
  const t = { ...BENCH_THRESHOLDS, ...options.thresholds };
  const usable = runs.filter((r) => r.status === 'ok');
  const names = [...(options.cases ?? [])];
  for (const r of usable) if (!names.includes(r.case)) names.push(r.case);

  const strata: Stratum[] = [];
  const cases: BenchCaseScore[] = names
    .map((name) => {
      const w = usable.filter((r) => r.case === name && r.arm === 'with');
      const wo = usable.filter((r) => r.case === name && r.arm === 'without');
      const sw = arm(w);
      const swo = arm(wo);
      const both = sw.runs > 0 && swo.runs > 0;
      if (both) strata.push({ a: sw.passed, n1: sw.runs, b: swo.passed, n2: swo.runs });
      const fisher_p = both ? fisherLess(sw.passed, sw.runs, swo.passed, swo.runs) : null;
      return {
        name,
        with: sw,
        without: swo,
        delta: both ? points(sw.rate! - swo.rate!) : null,
        fisher_p,
        worse: fisher_p !== null && fisher_p < t.alpha && sw.rate! < swo.rate!,
      };
    })
    .filter((c) => c.with.runs || c.without.runs);

  const paired = cases.filter((c) => c.delta !== null);
  const pairedNames = new Set(paired.map((c) => c.name));
  const inPairs = usable.filter((r) => pairedNames.has(r.case));
  const base = {
    with: arm(inPairs.filter((r) => r.arm === 'with')),
    without: arm(inPairs.filter((r) => r.arm === 'without')),
    cases,
    worse_cases: cases.filter((c) => c.worse).map((c) => c.name),
    excluded: runs.length - usable.length,
    thresholds: t,
  };
  if (!paired.length) {
    return {
      ...base,
      status: 'incomplete',
      reason: 'No case has runs in both arms yet.',
      delta: null,
      delta_ci90: null,
      p: null,
      cost: null,
      duration: null,
    };
  }

  const { delta: rd, se } = riskDifference(strata);
  const z90 = normalQuantile(0.95);
  const delta = points(rd);
  const ci = { low: points(rd - z90 * se), high: points(rd + z90 * se) };
  const { p } = cmh(strata);
  const costOf = (a: 'with' | 'without') =>
    inPairs.filter((r) => r.arm === a && r.cost_usd !== null).map((r) => r.cost_usd!);
  const timeOf = (a: 'with' | 'without') => inPairs.filter((r) => r.arm === a).map((r) => r.duration_ms);
  const cost = compare(costOf('with'), costOf('without'));
  const duration = compare(timeOf('with'), timeOf('without'));
  const cheaperBy = (c: CostCompare | null) => c !== null && c.ratio <= 1 - t.cheaper && c.p < t.alpha;
  const cheaper = cheaperBy(cost) || cheaperBy(duration);
  const scored = { ...base, delta, delta_ci90: ci, p, cost, duration };

  if (base.worse_cases.length) {
    return { ...scored, status: 'fail', reason: `Significantly worse on ${base.worse_cases.join(', ')}.` };
  }
  if (delta >= t.helps && p < t.alpha) {
    return { ...scored, status: 'helps', reason: `Delta ${fmt(delta)} points, p ${p.toFixed(3)}.` };
  }
  if (Math.abs(delta) <= t.same && cheaper) {
    const what = cheaperBy(cost) ? 'cost' : 'time';
    const c = cheaperBy(cost) ? cost! : duration!;
    return {
      ...scored,
      status: 'cheaper',
      reason: `Same results (delta ${fmt(delta)}), ${Math.round((1 - c.ratio) * 100)} % lower ${what}.`,
    };
  }
  if (ci.high < t.helps && !cheaper) {
    return {
      ...scored,
      status: 'fail',
      reason: `Delta ${fmt(delta)} points; the 90 % interval stays below +${t.helps}.`,
    };
  }
  return {
    ...scored,
    status: 'inconclusive',
    reason: `Delta ${fmt(delta)} points (90 % interval ${fmt(ci.low)} to ${fmt(ci.high)}), not enough runs to decide.`,
    runs_needed: runsNeeded(rd, se, base.with.runs, base.without.runs, t),
  };
}

const fmt = (n: number) => (n > 0 ? `+${n}` : `${n}`);

/**
 * Rough extra runs per arm for the decision to settle, assuming the observed delta holds: enough that the 90 %
 * interval either clears zero with delta ≥ +10 (helps) or falls below +10 (fail). Margins under 2 points are treated
 * as 2 so the estimate stays finite.
 */
export function runsNeeded(
  rd: number,
  se: number,
  withRuns: number,
  withoutRuns: number,
  t: BenchThresholds = BENCH_THRESHOLDS,
): number {
  const z = normalQuantile(1 - t.alpha / 2);
  const helps = t.helps / 100;
  const margin = Math.max(0.02, rd >= helps ? rd : helps - rd);
  const target = margin / z;
  const n = Math.min(withRuns, withoutRuns);
  if (!Number.isFinite(se) || n === 0) return 0;
  const need = Math.ceil(n * (se / target) ** 2);
  return Math.max(1, need - n);
}
