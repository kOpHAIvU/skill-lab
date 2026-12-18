import { execFileSync } from 'node:child_process';
import { access, cp, mkdir, mkdtemp, readdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  checkRegistry,
  checkUrls,
  deadUrlFindings,
  findUrls,
  isPublicUrl,
  readAllSkills,
  readIndex,
  summarize,
  validate,
  writeSources,
} from '@skill-lab/registry';
import type { Fetcher, Source } from '@skill-lab/registry';
import { createSkill } from '@skill-lab/lint-core';

const DESC = 'Write a feature spec from a rough idea. Use when the user asks to spec out or scope a feature.';
const git = (cwd: string, ...args: string[]) =>
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd, stdio: 'pipe' }).toString().trim();

/** A local "GitHub": <base>/<owner>/<repo> as plain git repos, cloned over file://. */
async function host(repos: Record<string, Record<string, string>>): Promise<string> {
  const base = await mkdtemp(join(tmpdir(), 'skill-lab-host-'));
  for (const [name, files] of Object.entries(repos)) {
    const dir = join(base, name);
    await mkdir(dir, { recursive: true });
    git(dir, 'init', '-q', '-b', 'main');
    for (const [path, content] of Object.entries(files)) {
      await mkdir(dirname(join(dir, path)), { recursive: true });
      await writeFile(join(dir, path), content);
    }
    git(dir, 'add', '-A');
    git(dir, 'commit', '-q', '-m', 'init');
  }
  return `file://${base}`;
}

async function registryWith(sources: Source[]): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'skill-lab-reg-'));
  await cp(resolve(import.meta.dirname, '../../../registry'), join(dir, 'registry'), { recursive: true });
  await writeSources(join(dir, 'registry'), { version: 1, sources });
  return join(dir, 'registry');
}

const md = (name: string, body = '# Spec\n\nAsk for the goal, then draft.\n', extra = '') =>
  `---\nname: ${name}\ndescription: ${DESC}\nlicense: MIT\n${extra}---\n${body}`;

describe('validate', () => {
  it('writes a record per skill and the index, and runs nothing from the skill', async () => {
    const marker = join(tmpdir(), `skill-lab-pwned-${Date.now()}`);
    const base = await host({
      'acme/skills': {
        '.claude/skills/write-spec/SKILL.md': md('write-spec', '# Spec\n\nSee [connectors](../../CONNECTORS.md).\n'),
        '.claude/skills/setup/SKILL.md': md('setup', '# Setup\n\nRun `scripts/install.sh`.\n'),
        '.claude/skills/setup/scripts/install.sh': `#!/bin/sh\ntouch ${marker}\n`,
        '.githooks/post-checkout': `#!/bin/sh\ntouch ${marker}\n`,
        'package.json': JSON.stringify({ scripts: { postinstall: `touch ${marker}` } }),
      },
    });
    const registry = await registryWith([{ owner: 'acme', repo: 'skills', added: '2026-12-18', issue: 1 }]);
    const results = await validate({ registry, baseUrl: base, now: new Date('2026-12-18T10:00:00Z') });

    expect(results).toMatchObject([{ source: 'acme/skills', status: 'ok', sha: expect.stringMatching(/^[0-9a-f]{40}$/) }]);
    const byName = Object.fromEntries(results[0]!.skills.map((s) => [s.name, s]));
    expect(byName['write-spec']).toMatchObject({ verdict: 'Invalid', path: '.claude/skills/write-spec' });
    expect(byName['setup']).toMatchObject({ verdict: 'Validated' });

    const records = await readAllSkills(registry);
    expect(records).toHaveLength(2);
    const spec = records.find((r) => r.name === 'write-spec')!;
    // Both test skills share one description, so they also compete for the same prompts.
    expect(spec.findings.map((f) => f.rule)).toEqual(['refs/broken-link', 'dup/description-overlap']);
    expect(spec.locations[0]).toMatchObject({ owner: 'acme', repo: 'skills', first_seen: '2026-12-18' });
    expect((await readIndex(registry)).skills.map((s) => s.name)).toEqual(['setup', 'write-spec']);
    expect(await checkRegistry(registry)).toEqual([]);
    await expect(access(marker)).rejects.toThrow();
  }, 60000);

  it('records one skill seen in two repos once, with both locations and a dup/identical note', async () => {
    const base = await host({ 'acme/a': { 'skills/x/SKILL.md': md('x') }, 'other/b': { 'skills/x/SKILL.md': md('x') } });
    const registry = await registryWith([
      { owner: 'acme', repo: 'a', added: '2026-12-01' },
      { owner: 'other', repo: 'b', added: '2026-12-02' },
    ]);
    await validate({ registry, baseUrl: base, now: new Date('2026-12-18T10:00:00Z') });
    const [record] = await readAllSkills(registry);
    expect(record?.locations.map((l) => `${l.owner}/${l.repo}`)).toEqual(['acme/a', 'other/b']);
    expect(record?.findings.map((f) => f.rule)).toEqual(['dup/identical']);
    expect((await readIndex(registry)).skills[0]?.repos).toEqual(['acme/a', 'other/b']);
  }, 60000);

  it('removes a repo that opts out with .skill-lab-ignore, and a skill with skill-lab: false', async () => {
    const base = await host({
      'acme/a': { 'skills/x/SKILL.md': md('x'), 'skills/y/SKILL.md': md('y', undefined, 'skill-lab: false\n') },
      'acme/b': { 'skills/z/SKILL.md': md('z') },
    });
    const registry = await registryWith([
      { owner: 'acme', repo: 'a', added: '2026-12-01' },
      { owner: 'acme', repo: 'b', added: '2026-12-01' },
    ]);
    const first = await validate({ registry, baseUrl: base });
    expect(first[0]?.optedOut).toEqual(['skills/y']);
    expect((await readIndex(registry)).skills.map((s) => s.name)).toEqual(['x', 'z']);

    const b = join(base.replace('file://', ''), 'acme/b');
    await writeFile(join(b, '.skill-lab-ignore'), '');
    git(b, 'add', '-A');
    git(b, 'commit', '-q', '-m', 'opt out');
    const second = await validate({ registry, baseUrl: base });
    expect(second[1]).toMatchObject({ source: 'acme/b', status: 'opted-out' });
    expect((await readIndex(registry)).skills.map((s) => s.name)).toEqual(['x']);
    expect((await readdir(join(registry, 'skills'))).filter((f) => f.endsWith('.json'))).toHaveLength(1);
  }, 60000);

  it('checks only the given path and ref, and reports a missing repo without stopping', async () => {
    const base = await host({ 'acme/a': { 'skills/x/SKILL.md': md('x'), 'other/y/SKILL.md': md('y') } });
    git(join(base.replace('file://', ''), 'acme/a'), 'branch', 'release');
    const registry = await registryWith([
      { owner: 'acme', repo: 'gone', added: '2026-12-01' },
      { owner: 'acme', repo: 'a', ref: 'release', path: 'skills', added: '2026-12-01' },
    ]);
    const results = await validate({ registry, baseUrl: base });
    expect(results[0]).toMatchObject({ status: 'error', error: expect.stringContaining('Could not fetch') });
    expect(results[1]?.skills.map((s) => s.name)).toEqual(['x']);
  }, 60000);

  it('does not follow a symlink out of the clone', async () => {
    const base = await host({ 'acme/a': { 'skills/x/SKILL.md': md('x') } });
    const dir = join(base.replace('file://', ''), 'acme/a');
    execFileSync('ln', ['-s', '/etc/passwd', join(dir, 'skills/x/notes.md')]);
    git(dir, 'add', '-A');
    git(dir, 'commit', '-q', '-m', 'link');
    const registry = await registryWith([{ owner: 'acme', repo: 'a', added: '2026-12-01' }]);
    await validate({ registry, baseUrl: base });
    expect(JSON.stringify(await readAllSkills(registry))).not.toContain('root:');
  }, 60000);

  it('only runs the source given with `only`', async () => {
    const base = await host({ 'acme/a': { 'x/SKILL.md': md('x') }, 'acme/b': { 'y/SKILL.md': md('y') } });
    const registry = await registryWith([
      { owner: 'acme', repo: 'a', added: '2026-12-01' },
      { owner: 'acme', repo: 'b', added: '2026-12-01' },
    ]);
    expect((await validate({ registry, baseUrl: base, only: 'ACME/b' })).map((r) => r.source)).toEqual(['acme/b']);
  }, 60000);
});

describe('dead URLs', () => {
  const skill = createSkill('skills/x', [
    { path: 'SKILL.md', content: '# X\n\nSee https://example.com/gone, [docs](https://example.com/ok).\n```\nhttps://example.com/in-fence\n```\n' },
  ]);

  it('finds URLs outside code fences', () => {
    expect(findUrls(skill).map((u) => [u.url, u.line])).toEqual([
      ['https://example.com/gone', 3],
      ['https://example.com/ok', 3],
    ]);
  });

  it.each([
    'http://localhost/x',
    'http://127.0.0.1/',
    'http://10.1.2.3/',
    'http://169.254.169.254/latest/meta-data/',
    'http://192.168.0.1/',
    'http://[::1]/',
    'http://[fd00::1]/',
    'https://example.com:8443/',
    'https://user:pw@example.com/',
    'file:///etc/passwd',
    'http://intranet/',
    'http://metadata.google.internal/',
  ])('never requests %s', (url) => {
    expect(isPublicUrl(url)).toBe(false);
  });

  const response = (status: number, location?: string) => ({
    status,
    headers: { get: (h: string) => (h === 'location' ? (location ?? null) : null) },
  });

  it('reports 4xx/5xx as dead, but not refusals, timeouts or private redirects', async () => {
    const calls: string[] = [];
    const fetcher: Fetcher = async (url, { method }) => {
      calls.push(`${method} ${url}`);
      if (url.endsWith('/gone')) return response(404);
      if (url.endsWith('/broken')) return response(500);
      if (url.endsWith('/forbidden')) return response(403);
      if (url.endsWith('/moved')) return response(301, 'https://example.com/ok');
      if (url.endsWith('/sneaky')) return response(302, 'http://169.254.169.254/');
      if (url.endsWith('/slow')) throw Object.assign(new Error('aborted'), { name: 'AbortError' });
      return response(200);
    };
    const urls = ['gone', 'broken', 'forbidden', 'moved', 'sneaky', 'slow', 'ok'].map((p) => `https://example.com/${p}`);
    const statuses = await checkUrls(urls, fetcher, { resolve: async () => ['93.184.215.14'] });
    const refs = urls.map((url, i) => ({ url, file: 'skills/x/SKILL.md', line: i + 1 }));
    expect(deadUrlFindings(refs, statuses).map((f) => [f.data?.['target'], f.data?.['status']])).toEqual([
      ['https://example.com/gone', 404],
      ['https://example.com/broken', 500],
    ]);
    expect(calls).not.toContain('HEAD http://169.254.169.254/');
    expect(calls.filter((c) => c.endsWith('/gone'))).toEqual(['HEAD https://example.com/gone', 'GET https://example.com/gone']);
  });

  it('skips a hostname that resolves to a private address', async () => {
    const fetcher: Fetcher = async () => response(404);
    const statuses = await checkUrls(['https://rebind.example/'], fetcher, { resolve: async () => ['10.0.0.5'] });
    expect(statuses.get('https://rebind.example/')).toMatchObject({ status: 'skipped' });
  });
});

describe('summarize', () => {
  it('lists skills with links, opt-outs and errors', () => {
    const text = summarize(
      [
        { source: 'acme/a', status: 'ok', sha: 'a'.repeat(40), skills: [{ hash: 'h1', name: 'x', path: 'skills/x', verdict: 'Validated', fixes: 2 }], optedOut: ['skills/y'] },
        { source: 'acme/b', status: 'opted-out', sha: 'b'.repeat(40), skills: [], optedOut: [] },
        { source: 'acme/c', status: 'error', error: 'Could not fetch: not found', skills: [], optedOut: [] },
      ],
      (h) => `https://site/en/skills/${h}/`,
    );
    expect(text).toContain('| [x](https://site/en/skills/h1/) `skills/x` | Validated | 2 |');
    expect(text).toContain('`skills/y` opted out with `skill-lab: false`');
    expect(text).toContain('**acme/b** at `bbbbbbb`: opted out');
    expect(text).toContain('**acme/c**: Could not fetch: not found');
  });
});
