import { describe, expect, it } from 'vitest';
import { packageName } from '@skill-lab/runner';

describe('@skill-lab/runner', () => {
  it('resolves through the workspace', () => {
    expect(packageName).toBe('@skill-lab/runner');
  });
});
