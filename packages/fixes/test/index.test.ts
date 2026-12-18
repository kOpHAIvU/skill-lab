import { describe, expect, it } from 'vitest';
import { packageName } from '@skill-lab/fixes';

describe('@skill-lab/fixes', () => {
  it('resolves through the workspace', () => {
    expect(packageName).toBe('@skill-lab/fixes');
  });
});
