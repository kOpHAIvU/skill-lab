import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  lintSkill,
  loadRepoContext,
  makeTargets,
  resolveRefs,
  stripFences,
  submodulePaths,
} from '@skill-lab/lint-core';
import type { RepoContext } from '@skill-lab/lint-core';
import { GOOD_DESCRIPTION, skill } from './helpers.js';

const DIR = '.claude/skills';

/** A repo with these files, plus a package.json with scripts and dependencies. */
function repo(files: string[], extra: Partial<RepoContext> = {}): RepoContext {
  return {
    files: new Set(files),
    npmScripts: new Set(['dev', 'test', 'lint', 'build']),
    dependencies: new Set(['react', '@vulh/dsys']),
    skills: ['write-spec', 'spring-boot', 'frontend-design'],
    ...extra,
  };
}

const fields = { name: 'write-spec', description: GOOD_DESCRIPTION, license: 'MIT' };
const refRules = (body: string, ctx: RepoContext, extra: Record<string, string> = {}) =>
  lintSkill(skill('write-spec', fields, body, extra), ctx)
    .filter((f) => f.rule.startsWith('refs/'))
    .map((f) => [f.rule, f.data?.['target'], f.data?.['suggestion']]);

describe('refs/broken-link', () => {
  it('flags a link to a missing file, like ../../CONNECTORS.md in the Notiq pilot', () => {
    expect(
      refRules(
        '\nSee [connectors](../../CONNECTORS.md).\n',
        repo([`${DIR}/write-spec/SKILL.md`, 'docs/CONNECTORS.md']),
      ),
    ).toEqual([['refs/broken-link', '../../CONNECTORS.md', '../../../docs/CONNECTORS.md']]);
  });

  it('passes links that resolve, anchors, URLs and mailto', () => {
    const ctx = repo([`${DIR}/write-spec/SKILL.md`, `${DIR}/write-spec/references/template.md`, 'README.md']);
    const body =
      '\n[t](references/template.md#top) [r](../../../README.md) [s](#steps) [w](https://example.com) [m](mailto:a@b.c)\n';
    expect(refRules(body, ctx)).toEqual([]);
  });

  it('flags a link that leaves the repo', () => {
    expect(refRules('\n[x](../../../../outside.md)\n', repo([`${DIR}/write-spec/SKILL.md`]))[0]?.[0]).toBe(
      'refs/broken-link',
    );
  });
});

describe('refs/missing-path', () => {
  const ctx = repo([`${DIR}/write-spec/SKILL.md`, 'src/constants/theme.ts', `${DIR}/write-spec/references/a.md`]);

  it('suggests the real file, like src/theme.ts → src/constants/theme.ts', () => {
    expect(refRules('\nEdit `src/theme.ts` first.\n', ctx)).toEqual([
      ['refs/missing-path', 'src/theme.ts', 'src/constants/theme.ts'],
    ]);
  });

  it('flags a missing reference file inside the skill, like references/topology.md', () => {
    expect(refRules('\nRead `references/topology.md`.\n', ctx)[0]?.slice(0, 2)).toEqual([
      'refs/missing-path',
      'references/topology.md',
    ]);
  });

  it('flags a scoped package that is not a dependency, like @mantine/core', () => {
    expect(refRules('\nUse `@mantine/core` and `@vulh/dsys`.\n', ctx)).toEqual([
      ['refs/missing-path', '@mantine/core', undefined],
    ]);
  });

  it("treats paths in the reader's own project as unverifiable", () => {
    expect(refRules('\nOpen your `src/theme.ts`.\n', ctx)).toEqual([['refs/unverifiable', 'src/theme.ts', undefined]]);
  });

  it('skips globs, placeholders, plain words, code fences and absolute paths', () => {
    const body = [
      '',
      '`src/**/*.ts` `<name>.md` `{file}.json` `origin/main` `useState` `/etc/hosts` `~/notes.md`',
      '```',
      'cat src/missing.ts',
      '`src/also-missing.ts`',
      '```',
      '',
    ].join('\n');
    expect(refRules(body, ctx)).toEqual([]);
  });

  it('skips files the skill tells Claude to create', () => {
    const body = '\nBuild `unslop-story/story.html`. Save the plan as `docs/plan.md`; write a new file `out/a.md`.\n';
    expect(refRules(body, ctx)).toEqual([]);
  });

  it('marks paths inside a submodule as unverifiable', () => {
    expect(refRules('\nSee `vendor/lib/x.md`.\n', { ...ctx, submodules: ['vendor/lib'] })).toEqual([
      ['refs/unverifiable', 'vendor/lib/x.md', undefined],
    ]);
  });
});

describe('refs/missing-script', () => {
  const ctx = repo([`${DIR}/write-spec/SKILL.md`, 'scripts/release.sh'], { makeTargets: new Set(['build', 'test']) });

  it('flags npm scripts, Make targets and script files that do not exist', () => {
    expect(refRules('\nRun `npm run tset`, `make deploy` and `scripts/relase.sh`.\n', ctx)).toEqual([
      ['refs/missing-script', 'npm run tset', 'test'],
      ['refs/missing-script', 'make deploy', undefined],
      ['refs/missing-script', 'scripts/relase.sh', 'scripts/release.sh'],
    ]);
  });

  it('passes ones that exist and package-manager built-ins', () => {
    expect(
      refRules('\n`npm run test`, `pnpm lint`, `make build`, `bash scripts/release.sh`, `pnpm install`\n', ctx),
    ).toEqual([]);
  });

  it('is unverifiable without a package.json or Makefile', () => {
    const bare: RepoContext = { files: new Set([`${DIR}/write-spec/SKILL.md`]), skills: [] };
    expect(refRules('\n`npm run test` and `make build`\n', bare).map((r) => r[0])).toEqual([
      'refs/unverifiable',
      'refs/unverifiable',
    ]);
  });
});

describe('refs/missing-skill', () => {
  const ctx = repo([`${DIR}/write-spec/SKILL.md`]);

  it('flags skills that are not in the repo, like event-driven and jpa-patterns', () => {
    expect(refRules('\nPair with the `event-driven` skill and `/jpa-patterns`; see `/spring-bot`.\n', ctx)).toEqual([
      ['refs/missing-skill', 'event-driven', undefined],
      ['refs/missing-skill', '/jpa-patterns', undefined],
      ['refs/missing-skill', '/spring-bot', 'spring-boot'],
    ]);
  });

  it('passes skills in the repo', () => {
    expect(refRules('\nThen run `/frontend-design` or the `spring-boot` skill.\n', ctx)).toEqual([]);
  });
});

describe('without a repo', () => {
  it('skips reference rules when no file list is given', () => {
    expect(resolveRefs(skill('write-spec', fields, '\n`src/x.ts`\n'), {})).toEqual([]);
  });
});

describe('helpers', () => {
  it('blanks fenced code but keeps line numbers', () => {
    expect(stripFences('a\n```\nb\n```\nc')).toBe('a\n\n\n\nc');
  });

  it('reads Make targets and submodule paths', () => {
    expect([...makeTargets('.PHONY: build\nbuild test:\n\techo\nVAR := 1\nlint::\n')]).toEqual([
      'build',
      'test',
      'lint',
    ]);
    expect(submodulePaths('[submodule "x"]\n\tpath = vendor/x\n\turl = https://e/x\n')).toEqual(['vendor/x']);
  });
});

describe('loadRepoContext', () => {
  it('collects files, skills, scripts, dependencies and Make targets', async () => {
    const root = await mkdtemp(join(tmpdir(), 'skill-lab-repo-'));
    const write = async (path: string, content: string) => {
      await mkdir(dirname(join(root, path)), { recursive: true });
      await writeFile(join(root, path), content);
    };
    await write('package.json', JSON.stringify({ scripts: { test: 'vitest' }, devDependencies: { vitest: '3' } }));
    await write('apps/web/package.json', JSON.stringify({ scripts: { dev: 'next' }, dependencies: { next: '16' } }));
    await write('Makefile', 'build:\n\techo\n');
    await write('LICENSE', 'MIT');
    await write('.claude/skills/demo/SKILL.md', '---\nname: demo\n---\n');
    await write('node_modules/x/package.json', JSON.stringify({ scripts: { hidden: 'x' } }));

    const ctx = await loadRepoContext(root);
    expect(ctx.hasLicense).toBe(true);
    expect(ctx.skills).toEqual(['demo']);
    expect([...(ctx.npmScripts ?? [])].sort()).toEqual(['dev', 'test']);
    expect([...(ctx.dependencies ?? [])].sort()).toEqual(['next', 'vitest']);
    expect([...(ctx.makeTargets ?? [])]).toEqual(['build']);
    expect(ctx.files?.has('node_modules/x/package.json')).toBe(false);
  });
});
