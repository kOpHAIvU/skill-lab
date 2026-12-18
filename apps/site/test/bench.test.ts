import { skillVerdict } from '@skill-lab/scoring';
import { describe, expect, it } from 'vitest';
import { combine, pct, signed } from '../src/lib/bench';

describe('site verdict', () => {
  it('matches skillVerdict in @skill-lab/scoring for every combination', () => {
    const l0s = ['Unsafe', 'Invalid', 'Validated'] as const;
    const g2s = [null, 'pass', 'fail', 'incomplete', 'advice'] as const;
    const g3s = [null, 'helps', 'cheaper', 'fail', 'inconclusive', 'incomplete'] as const;
    for (const l0 of l0s)
      for (const g2 of g2s)
        for (const g3 of g3s)
          for (const disputed of [false, true])
            expect(combine({ l0, g2, g3, disputed }), `${l0} ${g2} ${g3} ${disputed}`).toBe(
              skillVerdict({ l0, g2, g3, disputed }),
            );
  });

  it('formats', () => {
    expect(signed(30)).toBe('+30');
    expect(signed(-4.5)).toBe('−4.5');
    expect(pct(24, 30)).toBe('80 %');
    expect(pct(0, 0)).toBe('–');
  });
});
