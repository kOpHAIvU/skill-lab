import { describe, expect, it } from 'vitest';
import { canStopEarly, stopPoints } from '@skill-lab/scoring';

describe('early stopping', () => {
  it('looks only at fixed points: 3, 5 and the maximum', () => {
    expect(stopPoints(5)).toEqual([3, 5]);
    expect(stopPoints(10)).toEqual([3, 5, 10]);
    expect(stopPoints(4)).toEqual([3, 4]);
    expect(stopPoints(2)).toEqual([2]);
  });

  it('stops when both arms are unanimous', () => {
    expect(canStopEarly({ passed: 3, runs: 3 }, { passed: 0, runs: 3 })).toBe(true);
    expect(canStopEarly({ passed: 3, runs: 3 }, { passed: 3, runs: 3 })).toBe(true);
    expect(canStopEarly({ passed: 0, runs: 3 }, { passed: 0, runs: 3 })).toBe(true);
    expect(canStopEarly({ passed: 0, runs: 3 }, { passed: 3, runs: 3 })).toBe(true);
  });

  it('keeps going on a split arm, uneven arms, or no scored runs', () => {
    expect(canStopEarly({ passed: 2, runs: 3 }, { passed: 0, runs: 3 })).toBe(false);
    expect(canStopEarly({ passed: 3, runs: 3 }, { passed: 1, runs: 3 })).toBe(false);
    expect(canStopEarly({ passed: 3, runs: 3 }, { passed: 0, runs: 2 })).toBe(false);
    expect(canStopEarly({ passed: 0, runs: 0 }, { passed: 0, runs: 0 })).toBe(false);
  });

  it('with a reused baseline, needs a pooled rate of 10 % or less, or 90 % or more', () => {
    expect(canStopEarly({ passed: 3, runs: 3 }, { pooled_rate: 0.1 })).toBe(true);
    expect(canStopEarly({ passed: 3, runs: 3 }, { pooled_rate: 0.95 })).toBe(true);
    expect(canStopEarly({ passed: 3, runs: 3 }, { pooled_rate: 0.5 })).toBe(false);
    expect(canStopEarly({ passed: 1, runs: 3 }, { pooled_rate: 0 })).toBe(false);
  });
});
