import { cp, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createSkill, lintSkill } from '@skill-lab/lint-core';
import { fixesFor, toPatch } from '@skill-lab/fixes';
import { screen } from '@skill-lab/safety';
import {
  buildRecord,
  check,
  checkRegistry,
  indexEntry,
  l0Verdict,
  readAllSkills,
  readSources,
  writeSkill,
  writeSources,
} from '@skill-lab/registry';
import type { SkillRecord } from '@skill-lab/registry';

const REPO_REGISTRY = resolve(import.meta.dirname, '../../../registry');
const SHA = 'a'.repeat(40);

function record(body = '# Spec\n\nAsk for the goal, then draft.\n', extra = ''): SkillRecord {
  const skill = createSkill('.claude/skills/write-spec', [
    {
      path: 'SKILL.md',
      content: `---\nname: write-spec\ndescription: Write a feature spec from a rough idea. Use when the user asks to spec out a feature.\nlicense: MIT\n${extra}---\n${body}`,
    },
  ]);
  const g0 = screen(skill);
  const lint = lintSkill(skill, { files: new Set(['.claude/skills/write-spec/SKILL.md']), skills: ['write-spec'] });
  const fixes = fixesFor(skill, [...g0.findings, ...lint]);
  return buildRecord({
    skill,
    g0,
    lint,
    fixes,
    patch: toPatch(fixes, (f) => (f === '.claude/skills/write-spec/SKILL.md' ? skill.skillMd : undefined)),
    seen: { owner: 'acme', repo: 'skills', sha: SHA, path: '.claude/skills/write-spec' },
    today: '2026-12-18',
    now: '2026-12-18T09:00:00.000Z',
  });
}

describe('schemas', () => {
  it('accept the files committed in registry/', async () => {
    expect(await checkRegistry(REPO_REGISTRY)).toEqual([]);
  });

  it('accept a record built from a real lint run, and its index entry', () => {
    const r = record();
    expect(check('skill', r)).toEqual({ ok: true, value: r });
    expect(check('index', { version: 1, generated_at: r.checked_at, skills: [indexEntry(r)] }).ok).toBe(true);
  });

  it.each([
    ['a path that climbs out of the repo', { owner: 'acme', repo: 'x', path: '../etc', added: '2026-12-18' }],
    ['an owner with a slash', { owner: 'acme/evil', repo: 'x', added: '2026-12-18' }],
    ['a shell metacharacter in the repo', { owner: 'acme', repo: 'x;rm', added: '2026-12-18' }],
    ['a date that is not a date', { owner: 'acme', repo: 'x', added: 'yesterday' }],
    ['an unknown key', { owner: 'acme', repo: 'x', added: '2026-12-18', token: 'x' }],
  ])('reject a source with %s', (_, source) => {
    expect(check('sources', { version: 1, sources: [source] }).ok).toBe(false);
  });

  it('reject a record whose excerpt is longer than a few lines', () => {
    const r = record();
    const bad = { ...r, findings: [{ rule: 'x', severity: 'info', message: 'm', location: { file: 'f' }, excerpt: 'x'.repeat(401) }] };
    const result = check('skill', bad);
    expect(result.ok).toBe(false);
    expect(!result.ok && result.errors[0]).toContain('/findings/0/excerpt');
  });
});

describe('buildRecord', () => {
  it('stores metadata, gates, findings and fixes, and no copy of the skill', () => {
    const r = record('# Spec\n\nRun `rm -rf ~/old` then `npm run tset`.\n');
    expect(r).toMatchObject({
      name: 'write-spec',
      license: 'MIT',
      g0: { status: 'review' },
      verdict: 'Validated',
      locations: [{ owner: 'acme', repo: 'skills', sha: SHA, first_seen: '2026-12-18', last_seen: '2026-12-18' }],
    });
    expect(r.findings.map((f) => f.rule)).toContain('safety/destructive-command');
    expect(JSON.stringify(r)).not.toContain('Ask for the goal');
  });

  it('keeps earlier locations and moves last_seen forward', () => {
    const first = record();
    const skill = createSkill('.claude/skills/write-spec', [{ path: 'SKILL.md', content: 'x' }]);
    const next = buildRecord({
      skill: { ...skill, hash: first.hash },
      g0: { status: 'pass', findings: [] },
      lint: [],
      fixes: [],
      patch: '',
      seen: { owner: 'acme', repo: 'skills', sha: 'b'.repeat(40), path: '.claude/skills/write-spec' },
      today: '2027-01-02',
      now: '2027-01-02T00:00:00.000Z',
      previous: first,
    });
    expect(next.locations).toEqual([
      expect.objectContaining({ sha: 'b'.repeat(40), first_seen: '2026-12-18', last_seen: '2027-01-02' }),
    ]);
  });
});

describe('l0Verdict', () => {
  it.each([
    ['unsafe', true, [], 'Unsafe'],
    ['pass', false, [], 'Invalid'],
    ['pass', true, [], 'Validated'],
    ['review', true, [], 'Validated'],
    ['review', true, [{ kind: 'safety', decision: 'upheld' }], 'Unsafe'],
  ] as const)('G0 %s, G1 passed %s → %s', (g0, passed, reviews, verdict) => {
    expect(l0Verdict(g0, passed, reviews as never)).toBe(verdict);
  });
});

describe('files', () => {
  it('round-trips sources and skills, and refuses to write an invalid file', async () => {
    const root = await mkdtemp(join(tmpdir(), 'skill-lab-registry-'));
    await cp(REPO_REGISTRY, root, { recursive: true });
    await writeSources(root, { version: 1, sources: [{ owner: 'acme', repo: 'skills', added: '2026-12-18', issue: 3 }] });
    expect((await readSources(root)).sources).toHaveLength(1);
    const r = record();
    await writeSkill(root, r);
    expect(await readAllSkills(root)).toEqual([r]);
    await expect(writeSkill(root, { ...r, hash: 'nope' })).rejects.toThrow('does not match its schema');
    expect(await checkRegistry(root)).toEqual([]);
  });

  it('reports a skill file not named after its hash', async () => {
    const root = await mkdtemp(join(tmpdir(), 'skill-lab-registry-'));
    await cp(REPO_REGISTRY, root, { recursive: true });
    const r = record();
    await writeFile(join(root, 'skills', `${'0'.repeat(64)}.json`), JSON.stringify(r));
    expect(await checkRegistry(root)).toEqual([`skills/${'0'.repeat(64)}.json: hash inside is ${r.hash}`]);
    expect(await readFile(join(root, 'sources.yaml'), 'utf8')).toContain('sources: []');
  });
});
