import { describe, expect, it } from 'vitest';
import { packageName } from '@skill-lab/safety';

describe('@skill-lab/safety', () => {
  it('resolves through the workspace', () => {
    expect(packageName).toBe('@skill-lab/safety');
  });
});
