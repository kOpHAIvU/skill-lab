import { describe, expect, it } from 'vitest';
import { g1, lintSkill } from '@skill-lab/lint-core';
import { GOOD_DESCRIPTION, skill } from './helpers';

const fields = { name: 'x', description: GOOD_DESCRIPTION };

describe('size rules', () => {
  // Pilot: test-quality is 579 lines.
  it('warns over 500 lines and names the largest sections', () => {
    const body = `# T\n\n## Small\n${'a\n'.repeat(20)}## Big\n${'b\n'.repeat(540)}`;
    const f = lintSkill(skill('x', fields, body), { hasLicense: true }).find((x) => x.rule === 'size/too-long');
    expect(f?.data?.['lines']).toBeGreaterThan(500);
    expect((f?.data?.['sections'] as { heading: string }[])[0]?.heading).toBe('Big');
  });

  // Pilot: unslop is about 8.3k tokens.
  it('warns over the 5,000-token compaction budget and says where the cut falls', () => {
    const body = `# T\n\n${'word '.repeat(80)}\n`.repeat(90);
    const f = lintSkill(skill('x', fields, body), { hasLicense: true }).find(
      (x) => x.rule === 'size/over-compaction-budget',
    );
    expect(f?.message).toMatch(/estimate/);
    expect(f?.data?.['tokens']).toBeGreaterThan(5000);
    expect(f?.location.line).toBeGreaterThan(1);
  });
});

describe('meta/no-license', () => {
  it('warns with no license anywhere', () => {
    expect(lintSkill(skill('x', fields)).map((f) => f.rule)).toEqual(['meta/no-license']);
  });

  it('accepts a license key, a license file in the folder, or one in the repo', () => {
    expect(lintSkill(skill('x', { ...fields, license: 'MIT' }))).toEqual([]);
    expect(lintSkill(skill('x', fields, undefined, { 'LICENSE.txt': 'MIT' }))).toEqual([]);
    expect(lintSkill(skill('x', fields), { hasLicense: true })).toEqual([]);
  });
});

describe('g1', () => {
  it('passes with 0 errors and up to 5 warnings', () => {
    const w = { rule: 'r', severity: 'warning' as const, message: '', location: { file: 'f' } };
    expect(g1(Array(5).fill(w)).passed).toBe(true);
    expect(g1(Array(6).fill(w)).passed).toBe(false);
    expect(g1([{ ...w, severity: 'error' }]).passed).toBe(false);
  });

  it('sorts errors before warnings', () => {
    const findings = lintSkill(skill('Bad_Name', { name: 'Bad_Name', description: 'short' }));
    expect(findings[0]?.severity).toBe('error');
  });
});
