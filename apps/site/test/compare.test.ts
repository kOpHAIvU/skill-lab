import type { PoolBenchScore, PoolFile, SkillRecord } from '@skill-lab/registry';
import { describe, expect, it } from 'vitest';
import { compareGroups } from '../src/lib/compare';

const record = (hash: string, name: string): SkillRecord =>
  ({
    hash,
    name,
    verdict: 'Validated',
    locations: [],
    fixes: [],
    size: { lines: 1, tokens: 1, files: 1 },
  }) as unknown as SkillRecord;

const bench = (status: PoolBenchScore['status'], delta: number, cases: string[]): PoolBenchScore => ({
  status,
  reason: '',
  with: { passed: 1, runs: 1 },
  without: { passed: 0, runs: 1 },
  delta,
  delta_ci90: null,
  p: null,
  cost_ratio: null,
  duration_ratio: null,
  cases: cases.map((name) => ({
    name,
    with: { passed: 1, runs: 1 },
    without: { passed: 0, runs: 1 },
    baseline_runs: 0,
    delta,
    fisher_p: null,
    worse: false,
  })),
  worse_cases: [],
  excluded: 0,
});

const pool = (hash: string, test_set: string, extra: Partial<PoolFile>): PoolFile =>
  ({
    version: 1,
    hash,
    skill: hash,
    path: hash,
    model: 'm',
    test_set,
    runs: [],
    quick: [],
    score: {
      status: 'pass',
      recall: 1,
      precision: 1,
      tp: 1,
      fn: 0,
      fp: 0,
      tn: 1,
      thresholds: { recall: 0.8, precision: 0.9 },
      flaky: [],
    },
    fixes: [],
    updated_at: '2026-12-18T00:00:00Z',
    ...extra,
  }) as PoolFile;

describe('compareGroups', () => {
  it('groups by test set and model, keeps the newest version per name, orders by verdict then delta', () => {
    const pools: Record<string, PoolFile[]> = {
      a1: [
        pool('a1', 'write-spec@1', {
          bench_score: bench('inconclusive', 5, ['x']),
          updated_at: '2026-12-01T00:00:00Z',
        }),
      ],
      a2: [pool('a2', 'write-spec@1', { bench_score: bench('fail', -20, ['x', 'y']) })],
      b: [pool('b', 'write-spec@1', { bench_score: bench('inconclusive', 15, ['x']) })],
      c: [pool('c', 'git-commit@1', { bench_score: bench('helps', 30, ['z']) })],
      d: [pool('d', 'git-commit@1', {})],
    };
    const groups = compareGroups(
      [record('a1', 'alpha'), record('a2', 'alpha'), record('b', 'beta'), record('c', 'gamma'), record('d', 'delta')],
      (h) => pools[h] ?? [],
    );
    expect(groups.map((g) => g.test_set)).toEqual(['git-commit@1', 'write-spec@1']);
    expect(groups[0]!.entries.map((e) => e.record.name)).toEqual(['gamma']);
    const ws = groups[1]!;
    expect(ws.entries.map((e) => [e.record.hash, e.verdict])).toEqual([
      ['b', 'Inconclusive'],
      ['a2', 'Not qualified'],
    ]);
    expect(ws.cases).toEqual(['x', 'y']);
  });
});
