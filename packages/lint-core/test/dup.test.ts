import { describe, expect, it } from 'vitest';
import { cosine, lintSkill, tfidf } from '@skill-lab/lint-core';
import type { KnownSkill } from '@skill-lab/lint-core';
import { skill } from './helpers.js';

const SPEC =
  'Write a feature spec or PRD from a rough idea. Use when the user asks to spec out, scope or write up a feature.';
const fields = { name: 'write-spec', description: SPEC, license: 'MIT' };
const dup = (known: KnownSkill[], description = SPEC) =>
  lintSkill(skill('write-spec', { ...fields, description }), { known }).filter((f) => f.rule.startsWith('dup/'));

describe('dup/identical', () => {
  it('links the earliest byte-identical copy, like write-spec in the Notiq pilot', () => {
    const { hash } = skill('write-spec', fields);
    const [finding] = dup([
      { id: 'b/repo/skills/write-spec', hash, description: SPEC, firstSeen: '2026-06-01' },
      { id: 'a/repo/skills/write-spec', hash, description: SPEC, firstSeen: '2025-01-10' },
    ]);
    expect(finding).toMatchObject({
      rule: 'dup/identical',
      severity: 'info',
      data: { upstream: 'a/repo/skills/write-spec' },
    });
  });

  it('is quiet when no known skill has the same hash', () => {
    expect(dup([{ id: 'x/y/z', hash: 'other', description: 'Format dates in tables.' }])).toEqual([]);
  });
});

describe('dup/description-overlap', () => {
  it('reports a close description with the shared words', () => {
    const [finding] = dup([
      {
        id: 'x/pm/write-prd',
        hash: 'h1',
        description: 'Write a PRD or feature spec from an idea. Use when asked to scope or write up a feature.',
      },
    ]);
    expect(finding?.rule).toBe('dup/description-overlap');
    expect(finding?.data?.['score']).toBeGreaterThanOrEqual(0.6);
    expect(finding?.data?.['shared']).toEqual(expect.arrayContaining(['spec', 'prd', 'feature']));
  });

  it('ignores unrelated skills', () => {
    expect(
      dup([{ id: 'x/git/commit', hash: 'h2', description: 'Write conventional commit messages from a staged diff.' }]),
    ).toEqual([]);
  });

  it('scores identical text 1 and disjoint text 0', () => {
    const [a, b, c] = tfidf(['alpha beta gamma', 'alpha beta gamma', 'delta epsilon']);
    expect(cosine(a!, b!)).toBeCloseTo(1);
    expect(cosine(a!, c!)).toBe(0);
  });
});
