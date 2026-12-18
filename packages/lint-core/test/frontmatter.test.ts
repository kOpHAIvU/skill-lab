import { describe, expect, it } from 'vitest';
import { createSkill, lintSkill, parseFrontmatter } from '@skill-lab/lint-core';
import { GOOD_DESCRIPTION, skill } from './helpers';

const rulesOf = (s: ReturnType<typeof skill>) => lintSkill(s, { hasLicense: true }).map((f) => f.rule);

describe('parseFrontmatter', () => {
  it('reads keys and their lines', () => {
    const fm = parseFrontmatter('---\nname: a\ndescription: b\n---\n# Body\n');
    expect(fm.data).toEqual({ name: 'a', description: 'b' });
    expect(fm.keyLines).toEqual({ name: 2, description: 3 });
    expect(fm.bodyStartLine).toBe(5);
    expect(fm.error).toBeUndefined();
  });

  it('rejects a block that does not start on line 1', () => {
    expect(parseFrontmatter('\n---\nname: a\n---\n').error).toMatch(/does not start/);
  });

  it('rejects YAML that does not parse', () => {
    expect(parseFrontmatter('---\nname: [a\ndescription: b\n---\n').error).toMatch(/YAML does not parse/);
  });
});

describe('frontmatter rules', () => {
  it('passes a clean skill', () => {
    expect(rulesOf(skill('write-spec', { name: 'write-spec', description: GOOD_DESCRIPTION }))).toEqual([]);
  });

  it('flags a missing block as an error and stops description checks', () => {
    const findings = lintSkill(skill('write-spec', null), { hasLicense: true });
    expect(findings.map((f) => f.rule)).toEqual(['frontmatter/missing']);
    expect(findings[0]).toMatchObject({
      severity: 'error',
      location: { line: 1 },
      data: { proposedName: 'write-spec' },
    });
  });

  it('flags unknown keys with the nearest valid one', () => {
    const [f] = lintSkill(
      skill('write-spec', { name: 'write-spec', description: GOOD_DESCRIPTION, allowed_tools: 'Bash' }),
      { hasLicense: true },
    );
    expect(f).toMatchObject({
      rule: 'frontmatter/unknown-key',
      location: { line: 4 },
      data: { nearest: 'allowed-tools' },
    });
  });

  // Pilot: composition-patterns has `name: vercel-composition-patterns`.
  it('flags a name that differs from the folder', () => {
    const [f] = lintSkill(
      skill('composition-patterns', { name: 'vercel-composition-patterns', description: GOOD_DESCRIPTION }),
      { hasLicense: true },
    );
    expect(f).toMatchObject({
      rule: 'frontmatter/name-mismatch',
      severity: 'warning',
      location: { file: '.claude/skills/composition-patterns/SKILL.md', line: 2 },
    });
    expect(f?.message).toContain('/composition-patterns');
  });

  it('flags names that are not kebab-case or too long', () => {
    const s = skill('Write_Spec', { name: 'Write_Spec', description: GOOD_DESCRIPTION });
    const f = lintSkill(s, { hasLicense: true }).find((x) => x.rule === 'frontmatter/name-invalid');
    expect(f).toMatchObject({ severity: 'error', data: { proposedName: 'write-spec' } });
    const long = 'a'.repeat(65);
    expect(rulesOf(skill(long, { name: long, description: GOOD_DESCRIPTION }))).toContain('frontmatter/name-invalid');
  });

  it('gives byte-identical folders the same hash', () => {
    const files = [{ path: 'SKILL.md', content: 'x' }];
    expect(createSkill('a/write-spec', files).hash).toBe(createSkill('b/write-spec', [...files]).hash);
    expect(createSkill('a/x', files).hash).not.toBe(createSkill('a/x', [{ path: 'SKILL.md', content: 'y' }]).hash);
  });
});
