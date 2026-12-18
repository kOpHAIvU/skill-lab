import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { loadAllRecords, loadIndex, loadRecord, versionsOf } from '../src/lib/registry';
import { badgePath, githubBlob, reportPath, verdictVariant } from '../src/lib/site';

const fixtures = fileURLToPath(new URL('../fixtures/registry', import.meta.url));

describe('registry loader', () => {
  const before = process.env['REGISTRY_DIR'];
  beforeEach(() => {
    process.env['REGISTRY_DIR'] = fixtures;
  });
  afterEach(() => {
    if (before === undefined) delete process.env['REGISTRY_DIR'];
    else process.env['REGISTRY_DIR'] = before;
  });

  it('loads every record the index lists', () => {
    const index = loadIndex();
    const records = loadAllRecords();
    expect(records).toHaveLength(index.skills.length);
    expect(new Set(records.map((r) => r.hash))).toEqual(new Set(index.skills.map((s) => s.hash)));
  });

  it('refuses anything that is not a content hash', () => {
    expect(loadRecord('../index')).toBeUndefined();
    expect(loadRecord('0'.repeat(64))).toBeUndefined();
  });

  it('lists versions seen at the same place, newest first', () => {
    const [record] = loadAllRecords();
    if (!record) throw new Error('fixture is empty');
    const loc = record.locations[0]!;
    const older = {
      ...record,
      hash: 'f'.repeat(64),
      locations: [{ ...loc, path: loc.path.toUpperCase(), first_seen: '2026-01-01', last_seen: '2026-01-02' }],
    };
    const elsewhere = { ...record, hash: 'e'.repeat(64), locations: [{ ...loc, repo: 'other' }] };
    const versions = versionsOf(record, [older, record, elsewhere]);
    expect(versions.map((v) => v.hash)).toEqual([record.hash, older.hash]);
  });
});

describe('site paths', () => {
  const where = {
    owner: 'acme',
    repo: 'demo',
    sha: 'abc',
    path: '.claude/skills/x',
    first_seen: '2026-12-18',
    last_seen: '2026-12-18',
  };

  it('builds badge, report and GitHub links', () => {
    expect(badgePath(where, 'x')).toBe('/badges/acme/demo/x.svg');
    expect(reportPath('en', 'a'.repeat(64))).toBe(`/en/skills/${'a'.repeat(64)}/`);
    expect(githubBlob(where, '.claude/skills/x/SKILL.md', 9)).toBe(
      'https://github.com/acme/demo/blob/abc/.claude/skills/x/SKILL.md#L9',
    );
  });

  it('maps each verdict to a badge variant', () => {
    expect(verdictVariant.Validated).not.toBe(verdictVariant.Unsafe);
    expect(verdictVariant.Invalid).toBe('warning');
  });
});
