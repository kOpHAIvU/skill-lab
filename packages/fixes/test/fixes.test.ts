import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createSkill, lintSkill } from '@skill-lab/lint-core';
import type { Finding, RepoContext, Skill } from '@skill-lab/lint-core';
import { fixesFor, toPatch } from '@skill-lab/fixes';

const DIR = '.claude/skills/frontend-design';
const SKILL_MD = [
  '---',
  'name: frontend-desing',
  'descripton: Build pages.',
  'description: Build polished React pages with the design system. Use when the user asks for a new page or screen.',
  'license: MIT',
  '---',
  '# Frontend design',
  '',
  'Theme tokens live in `src/theme.ts`.',
  'See [the guide](docs/guide.md) and `references/tokens.md`.',
  'Run `npm run tset` before you finish.',
  'Never run `rm -rf ~/projects`.',
  '',
].join('\n');

const files = [
  `${DIR}/SKILL.md`,
  'src/constants/theme.ts',
  `${DIR}/references/guide.md`,
  `${DIR}/references/colors.md`,
  `${DIR}/references/token.md`,
];
const repo: RepoContext = { files: new Set(files), npmScripts: new Set(['test', 'lint']), skills: ['frontend-design'] };

function demo(content = SKILL_MD): Skill {
  return createSkill(DIR, [{ path: 'SKILL.md', content }]);
}

const extraFinding = (rule: string, severity: Finding['severity']): Finding => ({
  rule,
  severity,
  message: rule,
  location: { file: `${DIR}/SKILL.md`, line: 12 },
  data: { excerpt: 'rm -rf ~/projects' },
});

describe('fixesFor', () => {
  const skill = demo();
  const fixes = fixesFor(skill, [...lintSkill(skill, repo), extraFinding('safety/destructive-command', 'warning')]);
  const byRule = (rule: string) => fixes.find((f) => f.rule === rule);

  it('puts gate blockers first, then review, then warnings, then the rest', () => {
    const impacts = fixes.map((f) => f.impact);
    expect(impacts.indexOf('Blocks G1')).toBeLessThan(impacts.indexOf('Costs 1 of the 5 warnings G1 allows'));
    expect(fixes[0]?.impact).toBe('Needs a maintainer review before G0 clears');
    expect(fixes.every((f) => f.source === 'L0')).toBe(true);
  });

  it('makes a mechanical edit for a moved file with the same name', () => {
    expect(byRule('refs/missing-path')).toMatchObject({
      confidence: 'mechanical',
      suggestion: 'Replace with `src/constants/theme.ts`.',
      edits: [{ line: 9, after: 'Theme tokens live in `src/constants/theme.ts`.' }],
    });
  });

  it('only suggests a file with a different name, without an edit', () => {
    const tokens = fixes.find((f) => f.rule === 'refs/missing-path' && f.problem.includes('tokens.md'));
    expect(tokens?.confidence).toBe('likely');
    expect(tokens?.edits).toBeUndefined();
  });

  it('fixes the link, the name and the misspelt key mechanically', () => {
    expect(byRule('refs/broken-link')?.edits?.[0]?.after).toBe(
      'See [the guide](references/guide.md) and `references/tokens.md`.',
    );
    expect(byRule('frontmatter/name-mismatch')?.edits?.[0]?.after).toBe('name: frontend-design');
    expect(byRule('frontmatter/unknown-key')).toMatchObject({
      confidence: 'mechanical',
      edits: [{ line: 3, after: 'description: Build pages.' }],
    });
  });

  it('keeps judgement calls as text', () => {
    expect(byRule('refs/missing-script')).toMatchObject({
      confidence: 'likely',
      suggestion: expect.stringContaining('`test`'),
    });
    expect(byRule('safety/destructive-command')).toMatchObject({ confidence: 'idea', evidence: '`rm -rf ~/projects`' });
  });
});

describe('toPatch', () => {
  async function applyIn(skill: Skill, patch: string): Promise<string> {
    const root = await mkdtemp(join(tmpdir(), 'skill-lab-patch-'));
    for (const f of skill.files) {
      await mkdir(dirname(join(root, skill.dir, f.path)), { recursive: true });
      await writeFile(join(root, skill.dir, f.path), f.content);
    }
    await writeFile(join(root, 'fix.diff'), patch);
    execFileSync('git', ['init', '-q'], { cwd: root });
    execFileSync('git', ['apply', '--check', 'fix.diff'], { cwd: root });
    execFileSync('git', ['apply', 'fix.diff'], { cwd: root });
    return readFile(join(root, skill.dir, 'SKILL.md'), 'utf8');
  }

  const read = (skill: Skill) => (file: string) => skill.files.find((f) => `${skill.dir}/${f.path}` === file)?.content;

  it('holds only mechanical fixes and applies cleanly with git apply', async () => {
    const skill = demo();
    const patch = toPatch(fixesFor(skill, lintSkill(skill, repo)), read(skill));
    expect(patch).toContain(`diff --git a/${DIR}/SKILL.md b/${DIR}/SKILL.md`);
    expect(patch).not.toContain('npm run test');
    const after = await applyIn(skill, patch);
    expect(after).toContain('name: frontend-design\n');
    expect(after).toContain('description: Build pages.\n');
    expect(after).toContain('`src/constants/theme.ts`');
    expect(after).toContain('[the guide](references/guide.md)');
    expect(after).toContain('`npm run tset`');
  });

  it('applies to a file without a final newline', async () => {
    const skill = demo(SKILL_MD.replace(/\n+$/, '').replace('Never run `rm -rf ~/projects`.', 'Edit `src/theme.ts`.'));
    const patch = toPatch(fixesFor(skill, lintSkill(skill, repo)), read(skill));
    expect(patch).toContain('\\ No newline at end of file');
    expect((await applyIn(skill, patch)).endsWith('Edit `src/constants/theme.ts`.')).toBe(true);
  });

  it('is empty when nothing is mechanical, and skips edits that no longer match the file', () => {
    const skill = demo();
    const fixes = fixesFor(skill, lintSkill(skill, repo));
    expect(
      toPatch(
        fixes.filter((f) => f.confidence !== 'mechanical'),
        read(skill),
      ),
    ).toBe('');
    expect(toPatch(fixes, () => 'changed since the lint\n')).toBe('');
  });
});
