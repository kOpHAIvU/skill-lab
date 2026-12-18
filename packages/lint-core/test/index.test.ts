import { describe, expect, it } from 'vitest';
import { packageName } from '@skill-lab/lint-core';

describe('@skill-lab/lint-core', () => {
  it('resolves through the workspace', () => {
    expect(packageName).toBe('@skill-lab/lint-core');
  });
});
