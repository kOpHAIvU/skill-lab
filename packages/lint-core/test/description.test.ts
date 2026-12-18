import { describe, expect, it } from 'vitest';
import { lintSkill } from '@skill-lab/lint-core';
import { GOOD_DESCRIPTION, skill } from './helpers';

const rules = (fields: Record<string, string>, body?: string) =>
  lintSkill(skill('x', { name: 'x', ...fields }, body), { hasLicense: true }).map((f) => f.rule);

describe('description rules', () => {
  it('requires a description and drafts one from the first paragraph', () => {
    const [f] = lintSkill(skill('x', { name: 'x' }, '# X\n\nTurns notes into a spec.\n'), { hasLicense: true });
    expect(f).toMatchObject({
      rule: 'description/missing',
      severity: 'error',
      data: { draft: 'Turns notes into a spec.' },
    });
  });

  it('errors past the 1,536-character listing cap, counting when_to_use', () => {
    const d = `Use when the user asks for a spec. ${'x'.repeat(1000)}`;
    expect(rules({ description: d, when_to_use: 'y'.repeat(600) })).toContain('description/over-listing-cap');
    expect(rules({ description: d })).not.toContain('description/over-listing-cap');
  });

  it('warns past the 1,024-character upload cap', () => {
    expect(rules({ description: `Use when asked. ${'x'.repeat(1020)}` })).toContain('description/over-upload-cap');
  });

  it('warns under 60 characters', () => {
    expect(rules({ description: 'Use when asked to write a spec.' })).toContain('description/too-short');
    expect(rules({ description: GOOD_DESCRIPTION })).not.toContain('description/too-short');
  });

  // Pilot: frontend-design's description says what, not when.
  it('warns when nothing says when to use the skill', () => {
    const what = 'Create distinctive, production-grade frontend interfaces with high design quality and polish.';
    expect(rules({ description: what })).toEqual(['description/no-when']);
  });

  it('accepts when-phrasings in English, Vietnamese, or a when_to_use key', () => {
    const what = 'Create distinctive, production-grade frontend interfaces with high design quality and polish.';
    expect(rules({ description: `${what} Trigger on "make it look better".` })).toEqual([]);
    expect(
      rules({ description: 'Viết lại văn bản cho tự nhiên hơn. Dùng khi người dùng muốn sửa giọng văn máy móc.' }),
    ).toEqual([]);
    expect(rules({ description: what, when_to_use: 'When the user asks to build UI.' })).toEqual([]);
  });
});
