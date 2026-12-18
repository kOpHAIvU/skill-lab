import { describe, expect, it } from 'vitest';
import { scoreBench, type BenchScoreRun } from '../src/bench.js';
import { cmh, fisherLess, studentTCdf, welchLess, wilson } from '../src/stats.js';
import { skillVerdict } from '../src/verdict.js';

/** `passes` per case for one arm, `runs` runs each. */
function arm(armName: 'with' | 'without', passes: number[], runs = 5, cost = 1, ms = 1000): BenchScoreRun[] {
  return passes.flatMap((p, i) =>
    Array.from({ length: runs }, (_, j) => ({
      case: `c${i + 1}`,
      arm: armName,
      status: 'ok' as const,
      passed: j < p,
      cost_usd: cost + (j % 2) * 0.01,
      duration_ms: ms + j,
    })),
  );
}

describe('stats', () => {
  it('Wilson interval', () => {
    const { low, high } = wilson(24, 30);
    expect(low).toBeCloseTo(0.627, 2);
    expect(high).toBeCloseTo(0.905, 2);
    expect(wilson(0, 0)).toEqual({ low: 0, high: 1 });
  });

  it('one-sided Fisher', () => {
    expect(fisherLess(0, 5, 5, 5)).toBeCloseTo(1 / 252, 6);
    expect(fisherLess(5, 5, 0, 5)).toBe(1);
    expect(fisherLess(1, 5, 4, 5)).toBeCloseTo(0.103, 3);
  });

  it('CMH ignores uninformative strata', () => {
    expect(cmh([{ a: 5, n1: 5, b: 5, n2: 5 }]).p).toBe(1);
    expect(cmh([]).p).toBe(1);
  });

  it('Student t and Welch', () => {
    expect(studentTCdf(0, 5)).toBeCloseTo(0.5, 6);
    expect(studentTCdf(2.015, 5)).toBeCloseTo(0.95, 3);
    expect(welchLess([1, 1.1, 0.9, 1], [2, 2.1, 1.9, 2])).toBeLessThan(0.001);
    expect(welchLess([1], [2])).toBe(1);
  });
});

describe('scoreBench', () => {
  it('passes the spec §9.2 example: 24/30 vs 15/30, delta +30, p ≈ 0.03', () => {
    const s = scoreBench([...arm('with', [4, 4, 4, 4, 4, 4]), ...arm('without', [3, 2, 3, 2, 3, 2])]);
    expect(s.with).toMatchObject({ passed: 24, runs: 30 });
    expect(s.without).toMatchObject({ passed: 15, runs: 30 });
    expect(s.delta).toBe(30);
    expect(s.p!).toBeGreaterThan(0.02);
    expect(s.p!).toBeLessThan(0.05);
    expect(s.status).toBe('helps');
    expect(s.worse_cases).toEqual([]);
  });

  it('fails a broken skill: one case collapses', () => {
    const s = scoreBench([...arm('with', [5, 5, 0, 5, 5, 5]), ...arm('without', [4, 4, 5, 4, 4, 4])]);
    expect(s.cases.find((c) => c.name === 'c3')).toMatchObject({ worse: true, delta: -100 });
    expect(s.status).toBe('fail');
    expect(s.reason).toContain('c3');
  });

  it('fails a skill that clearly does not help (enough runs to rule out +10)', () => {
    const s = scoreBench([...arm('with', Array(10).fill(6), 20), ...arm('without', Array(10).fill(6), 20)]);
    expect(s.delta).toBe(0);
    expect(s.delta_ci90!.high).toBeLessThan(10);
    expect(s.status).toBe('fail');
  });

  it('passes a skill that does the same work for much less', () => {
    const s = scoreBench([...arm('with', [3, 3, 3, 3, 3, 3], 5, 0.5), ...arm('without', [3, 3, 3, 3, 3, 3], 5, 1)]);
    expect(s.status).toBe('cheaper');
    expect(s.cost!.ratio).toBeCloseTo(0.5, 1);
  });

  it('is inconclusive with a small positive delta and few runs, and estimates runs needed', () => {
    const s = scoreBench([...arm('with', [3, 3, 2], 5), ...arm('without', [2, 3, 2], 5)]);
    expect(s.status).toBe('inconclusive');
    expect(s.runs_needed).toBeGreaterThan(0);
  });

  it('leaves out infra runs and reports incomplete without both arms', () => {
    const runs = arm('with', [5, 5]);
    runs.push({ case: 'c1', arm: 'without', status: 'infra', passed: false, cost_usd: null, duration_ms: 0 });
    const s = scoreBench(runs, { cases: ['c1', 'c2', 'c3'] });
    expect(s.status).toBe('incomplete');
    expect(s.excluded).toBe(1);
    expect(s.cases.map((c) => c.name)).toEqual(['c1', 'c2']);
  });
});

describe('skillVerdict', () => {
  it('combines L0, G2 and G3', () => {
    expect(skillVerdict({ l0: 'Unsafe', g2: 'pass', g3: 'helps' })).toBe('Unsafe');
    expect(skillVerdict({ l0: 'Validated' })).toBe('Validated');
    expect(skillVerdict({ l0: 'Validated', g2: 'pass' })).toBe('Validated');
    expect(skillVerdict({ l0: 'Validated', g2: 'pass', g3: 'helps' })).toBe('Qualified');
    expect(skillVerdict({ l0: 'Validated', g2: 'pass', g3: 'cheaper' })).toBe('Qualified');
    expect(skillVerdict({ l0: 'Validated', g2: 'fail', g3: 'helps' })).toBe('Not qualified');
    expect(skillVerdict({ l0: 'Validated', g2: 'pass', g3: 'fail' })).toBe('Not qualified');
    expect(skillVerdict({ l0: 'Validated', g2: 'pass', g3: 'inconclusive' })).toBe('Inconclusive');
    expect(skillVerdict({ l0: 'Validated', g2: 'pass', g3: 'helps', disputed: true })).toBe('Inconclusive');
  });
});
