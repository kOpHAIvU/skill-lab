import { cp, mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  checkPrompts,
  checkTestSets,
  currentTestSets,
  listTestSets,
  loadTestSet,
  TEST_SETS_DIR,
  TestSetError,
} from '@skill-lab/test-sets';

const REAL = fileURLToPath(TEST_SETS_DIR);

/** A copy of the published sets to break on purpose. */
async function copy(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'skill-lab-sets-'));
  await cp(REAL, root, { recursive: true });
  return root;
}

describe('the published v1 sets', () => {
  it('pass every check', async () => {
    const { problems, checked } = await checkTestSets(REAL);
    expect(problems).toEqual([]);
    expect(checked).toEqual(['git-commit@1', 'spring-boot@1', 'write-spec@1']);
  });

  it.each(['git-commit', 'spring-boot', 'write-spec'])(
    '%s has 30 prompts, half near misses, 5 + 5 first',
    async (c) => {
      const set = await loadTestSet(REAL, c, 1);
      expect(set.prompts).toHaveLength(30);
      expect(set.prompts.filter((p) => p.should)).toHaveLength(15);
      expect(set.prompts.slice(0, 10).filter((p) => p.should)).toHaveLength(5);
      expect(set.thresholds).toEqual({ g2: { recall: 0.8, precision: 0.9 } });
      expect(set.competition.length).toBeGreaterThanOrEqual(3);
    },
  );

  it('gives the planner the current version of each category', async () => {
    expect(await currentTestSets(REAL)).toEqual({
      'git-commit': { id: 'git-commit@1', trigger_prompts: 30, cases: [] },
      'spring-boot': { id: 'spring-boot@1', trigger_prompts: 30, cases: [] },
      'write-spec': { id: 'write-spec@1', trigger_prompts: 30, cases: [] },
    });
  });
});

describe('checks', () => {
  it('lists every schema problem in a file', async () => {
    const root = await copy();
    await writeFile(join(root, 'git-commit/v1/thresholds.yaml'), 'g2: { recall: 2 }\n');
    await expect(loadTestSet(root, 'git-commit', 1)).rejects.toThrow(TestSetError);
    const { problems } = await checkTestSets(root);
    expect(problems).toEqual([
      "git-commit/v1/thresholds.yaml/g2: must have required property 'precision'",
      'git-commit/v1/thresholds.yaml/g2/recall: must be <= 1',
    ]);
  });

  it('finds unbalanced sets, repeats, a lopsided quick check and unknown competitors', async () => {
    const set = await loadTestSet(REAL, 'write-spec', 1);
    const first = set.prompts[0]!;
    const broken = {
      ...set,
      prompts: [
        { ...first, belongs: 'spec-review' },
        { ...first },
        ...set.prompts.slice(1).map((p) => (p.belongs === 'meeting-notes' ? { ...p, belongs: 'notes' } : p)),
      ],
    };
    broken.prompts.sort((a, b) => Number(b.should) - Number(a.should));
    expect(checkPrompts(broken)).toEqual([
      'write-spec/v1: prompt ws-01 should fire, so it cannot belong elsewhere',
      'write-spec/v1: prompt id ws-01 is used twice',
      "write-spec/v1: prompt ws-01 repeats another prompt's text",
      'write-spec/v1: prompt ws-06 belongs to notes, which is not in competition.yaml',
      'write-spec/v1: prompt ws-23 belongs to notes, which is not in competition.yaml',
      'write-spec/v1: 16 should-fire and 15 near-miss prompts; they must be equal',
      'write-spec/v1: the first 10 prompts (the L2 quick check) need at least 4 of each kind',
    ]);
  });

  it('runs G0 and G1 on competition skills and finds unlisted folders', async () => {
    const root = await copy();
    const md = join(root, 'spring-boot/v1/competition/react-ui/SKILL.md');
    await writeFile(md, (await readFile(md, 'utf8')).replace(/description: .*/, 'description: React: forms'));
    await mkdir(join(root, 'spring-boot/v1/competition/extra'));
    const { problems } = await checkTestSets(root);
    expect(problems).toEqual([
      'spring-boot/v1: competition/extra is not listed in competition.yaml',
      'spring-boot/v1: competition/react-ui fails G1 (1 errors)',
    ]);
  });

  it('reports folders outside the <category>/v<n> layout and picks the newest version', async () => {
    const root = await copy();
    await mkdir(join(root, 'Bad Name'));
    await mkdir(join(root, 'git-commit/draft'));
    await cp(join(root, 'git-commit/v1'), join(root, 'git-commit/v2'), { recursive: true });
    expect((await listTestSets(root)).stray).toEqual(['Bad Name', 'git-commit/draft']);
    expect((await currentTestSets(root))['git-commit']?.id).toBe('git-commit@2');
  });
});
