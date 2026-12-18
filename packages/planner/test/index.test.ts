import { describe, expect, it } from 'vitest';
import { packageName } from '@skill-lab/planner';

describe('@skill-lab/planner', () => {
  it('resolves through the workspace', () => {
    expect(packageName).toBe('@skill-lab/planner');
  });
});
