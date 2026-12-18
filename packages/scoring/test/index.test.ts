import { describe, expect, it } from 'vitest';
import { packageName } from '@skill-lab/scoring';

describe('@skill-lab/scoring', () => {
  it('resolves through the workspace', () => {
    expect(packageName).toBe('@skill-lab/scoring');
  });
});
