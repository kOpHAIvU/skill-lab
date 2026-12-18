import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { caseFileText, caseName, importEvalDir } from '../src/plugin-eval.js';
import { loadCaseFile } from '../src/load.js';

const EVALS = new URL('../../../fixtures/plugin-eval/evals', import.meta.url).pathname;

describe('import claude plugin eval cases', async () => {
  const { imported, rejected } = await importEvalDir(EVALS);
  const byName = Object.fromEntries(imported.map((c) => [c.case.name, c]));

  it('finds cases at any depth and skips results/', () => {
    expect(imported.map((c) => c.source).sort()).toEqual(['commit-message', 'group/Nested_Case', 'spec-file']);
    expect(rejected.map((r) => r.source).sort()).toEqual(['judge-only', 'resumed']);
  });

  it('maps prompt.md and graders/*.md', () => {
    const c = byName['commit-message']!;
    expect(c.case).toMatchObject({
      prompt:
        'Write me a commit message for this change: I renamed getUser to fetchUser and updated the three call sites.',
      runs: 4,
      timeout_seconds: 900,
      setup: [],
    });
    expect(c.case.checks).toEqual([
      {
        type: 'llm',
        name: 'mentions-rename',
        criteria: 'PASS if the message says getUser was renamed to fetchUser.\nFAIL if it does not mention the rename.',
      },
      { type: 'regex', name: 'subject', target: 'output', pattern: '^[A-Z][^\\n]{0,71}$', flags: 'm' },
    ]);
    expect(c.notes).toEqual(
      expect.arrayContaining([
        'max_turns dropped',
        'allowed_tools dropped',
        'grader skill-fired: type tool_used has no Skill Lab equivalent; left out',
      ]),
    );
  });

  it('maps a standalone case.yaml and lists what it cannot carry', () => {
    const c = byName['spec-file']!;
    expect(c.case).toMatchObject({
      prompt: 'Write a short spec for CSV export and save it as docs/export.md.',
      runs: 3,
      timeout_seconds: 600,
    });
    expect(c.case.checks).toEqual([
      { type: 'file_exists', name: 'spec-written', path: 'docs/*.md' },
      { type: 'regex', name: 'no-todo', target: 'file', path: 'docs/export.md', pattern: 'TODO', absent: true },
    ]);
    expect(c.notes).toEqual(
      expect.arrayContaining([
        'scaffold_script seed.sh not imported: turn it into setup commands by hand',
        'grader no-todo: weight 2 ignored (every check must pass)',
        'grader three-headings: match "count:3" is not supported; left out',
        'grader not-created: exists: false is not supported; left out',
      ]),
    );
  });

  it('turns names into case names', () => {
    expect(byName['nested-case']?.case.checks).toEqual([
      { type: 'regex', name: 'lists', target: 'output', pattern: '\\.md' },
    ]);
    expect(caseName('Spec File')).toBe('spec-file');
  });

  it('rejects cases with no check that can pass a run, or a resumed transcript', () => {
    expect(rejected.find((r) => r.source === 'judge-only')?.reason).toMatch(/llm check alone never passes/);
    expect(rejected.find((r) => r.source === 'resumed')?.reason).toMatch(/history_file/);
  });

  it('writes files the case loader accepts', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'evals-'));
    try {
      for (const c of imported) {
        const file = join(dir, `${c.case.name}.yaml`);
        await writeFile(file, caseFileText(c));
        const loaded = await loadCaseFile(file);
        expect(loaded).toEqual(c.case);
      }
      expect(await readFile(join(dir, 'spec-file.yaml'), 'utf8')).toMatch(
        /^# Imported from claude plugin eval case spec-file\./,
      );
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
