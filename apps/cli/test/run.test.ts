import { describe, expect, it } from 'vitest';
import { run } from '@skill-lab/cli';

describe('skill-lab cli', () => {
  it('prints usage with no arguments', () => {
    expect(run([])).toEqual({ code: 0, out: expect.stringContaining('Usage: skill-lab') });
  });

  it('rejects unknown commands with exit code 2', () => {
    expect(run(['bogus']).code).toBe(2);
  });
});
