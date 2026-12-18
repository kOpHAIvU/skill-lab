import { cp, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { ingest, ingestSummary, outlierReason, type ApiRun, type GitHubApi } from '@skill-lab/ingest';
import type { Operator } from '@skill-lab/planner';
import type { Results } from '@skill-lab/qualify';
import { checkRegistry, readBaseline, readPool, readRuns, writeBaseline } from '@skill-lab/registry';
import { loadTestSet, TEST_SETS_DIR } from '@skill-lab/test-sets';

const SETS = fileURLToPath(TEST_SETS_DIR);
const REGISTRY = fileURLToPath(new URL('../../../registry', import.meta.url));
const prompts = (await loadTestSet(SETS, 'write-spec', 1)).prompts;
const WF = 'f'.repeat(40);
const HASH = 'a'.repeat(64);

const operator: Operator = {
  reference_model: 'model-ref',
  advice_models: [],
  workflow_version: 1,
  pricing: {},
  estimates: {
    review: { input: 1, output: 1 },
    trigger_run: { input: 1, output: 1 },
    benchmark_run: { input: 1, output: 1 },
  },
  baseline: { min_runs: 10, max_age_days: 30 },
  accepted_workflows: [WF],
};

async function registry(sources: { owner: string; repo: string }[]): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'skill-lab-registry-'));
  await cp(REGISTRY, root, { recursive: true });
  const yaml = sources
    .map((s) => `  - { owner: ${s.owner}, repo: ${s.repo}, added: 2026-12-01, opted_in_benchmark: true }`)
    .join('\n');
  await writeFile(
    join(root, 'sources.yaml'),
    `version: 1\nsources:\n${yaml}\n  - { owner: quiet, repo: r, added: 2026-12-01 }\n`,
  );
  return root;
}

const apiRun = (id: number, over: Partial<ApiRun> = {}): ApiRun => ({
  id,
  run_attempt: 1,
  status: 'completed',
  conclusion: 'success',
  head_sha: 'b'.repeat(40),
  created_at: '2026-12-18T10:00:00Z',
  referenced_workflows: [{ path: `kOpHAIvU/skill-lab/.github/workflows/qualify.yml@${WF}`, sha: WF }],
  ...over,
});

/** A signed results.json for one skill whose trigger runs pick it on the given share of "should" prompts. */
function results(source: string, runId: number, o: { hits?: number; sha?: string } = {}): Results {
  const should = prompts.filter((p) => p.should);
  const hits = new Set(should.slice(0, o.hits ?? should.length).map((p) => p.id));
  return {
    version: 1,
    workflow: { repo: 'kOpHAIvU/skill-lab', sha: o.sha ?? WF },
    source: { repo: source, commit: 'b'.repeat(40), run_id: String(runId), run_attempt: '1' },
    created_at: '2026-12-18T10:30:00.000Z',
    level: 3,
    budget: { max_runs: 200, max_cost_usd: 10 },
    spend: { runs: 90, cost_usd: 1.2 },
    budget_reached: false,
    skills: [
      {
        path: '.claude/skills/spec-writer',
        hash: HASH,
        category: 'write-spec',
        g0: 'pass',
        g1: { passed: true, errors: 0, warnings: 0 },
        refused: [],
        review: {
          model: 'model-ref',
          status: 'done',
          dropped: 0,
          fixes: [
            {
              rule: 'review/unclear',
              problem: 'Draft in which format?',
              where: { file: '.claude/skills/spec-writer/SKILL.md', line: 8 },
              evidence: 'Claude review (L1) quotes: "then draft"',
              impact: 'Advice from Claude; it does not change the verdict.',
              suggestion: 'Name the template.',
              confidence: 'idea',
              source: 'L1',
            },
          ],
          usage: { input_tokens: 1, output_tokens: 1, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
          cost_usd: 0.02,
        },
        trigger: {
          test_set: 'write-spec@1',
          model: 'model-ref',
          competition: ['spec-review', 'task-breakdown', 'meeting-notes'],
          planned_runs: 90,
          runs: [0, 1, 2].flatMap(() =>
            prompts.map((p) => ({
              prompt: p.id,
              status: 'ok' as const,
              choice: hits.has(p.id) ? { kind: 'skill' as const, skill: 'spec-writer' } : { kind: 'none' as const },
              usage: { input_tokens: 1, output_tokens: 1, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
              cost_usd: 0.01,
              stopped_early: true,
              duration_ms: 1000,
            })),
          ),
        },
      },
    ],
  };
}

/** GitHub as ingest sees it: runs per repo, artifacts per run, and which ones verify. */
function fakeGitHub(state: {
  runs: Record<string, ApiRun[]>;
  artifacts: Record<string, unknown>;
  unsigned?: Set<string>;
}) {
  const calls = { downloads: [] as string[] };
  const gh: GitHubApi = {
    listRuns: async (owner, repo) => ({ runs: state.runs[`${owner}/${repo}`] ?? [], complete: true }),
    runExists: async (owner, repo, id) => (state.runs[`${owner}/${repo}`] ?? []).some((r) => r.id === id),
    downloadResults: async (owner, repo, id, dir) => {
      calls.downloads.push(`${owner}/${repo}#${id}`);
      const a = state.artifacts[`${owner}/${repo}#${id}`];
      if (a === undefined) return null;
      const file = join(dir, 'results.json');
      await writeFile(file, typeof a === 'string' ? a : JSON.stringify(a));
      return file;
    },
    verify: async (_file, owner, repo) =>
      state.unsigned?.has(`${owner}/${repo}`) ? 'no attestation found for subject' : null,
  };
  return { gh, calls };
}

const at = (iso: string) => new Date(iso);

describe('ingest', () => {
  it('records runs in progress, then pools and scores them once they finish', async () => {
    const root = await registry([{ owner: 'author', repo: 'skills' }]);
    const state = {
      runs: { 'author/skills': [apiRun(7, { status: 'in_progress', conclusion: null })] },
      artifacts: {},
    };
    const { gh, calls } = fakeGitHub(state);
    await ingest({ registry: root, testSets: SETS, operator, github: gh, now: at('2026-12-18T10:05:00Z') });
    expect((await readRuns(root, 'author', 'skills')).runs).toMatchObject([{ id: 7, state: 'seen', workflow_sha: WF }]);
    expect(calls.downloads).toEqual([]);

    state.runs['author/skills'] = [apiRun(7)];
    Object.assign(state.artifacts, { 'author/skills#7': results('author/skills', 7, { hits: 13 }) });
    const report = await ingest({
      registry: root,
      testSets: SETS,
      operator,
      github: gh,
      now: at('2026-12-18T11:05:00Z'),
    });
    expect(report.sources[0]).toMatchObject({ ingested: 1, new_runs: 0 });
    const runs = (await readRuns(root, 'author', 'skills')).runs;
    expect(runs).toMatchObject([{ id: 7, state: 'ingested', hashes: [HASH], first_seen: '2026-12-18T10:05:00.000Z' }]);
    const pool = await readPool(root, HASH, 'model-ref', 'write-spec@1');
    expect(pool?.runs).toHaveLength(90);
    expect(pool?.score).toMatchObject({ status: 'pass', tp: 13, fn: 2, fp: 0, tn: 15 });
    expect(pool?.score.prompts).toHaveLength(30);
    expect(pool?.score.prompts?.filter((p) => p.outcome === 'miss')).toHaveLength(2);
    expect(pool?.score.prompts?.[0]).toMatchObject({ text: expect.any(String), runs: 3 });
    expect(pool?.fixes.map((f) => [f.rule, f.source])).toEqual([
      ['review/unclear', 'L1'],
      ['trigger/misses', 'L3'],
    ]);
    expect(await checkRegistry(root)).toEqual([]);
    expect(ingestSummary(report)).toContain('| author/skills | 0 | 1 | 0 | 0 | 0 | 0 |');
  });

  it('pools a run once, and pools runs from several repos for the same skill version', async () => {
    const root = await registry([
      { owner: 'author', repo: 'skills' },
      { owner: 'fork', repo: 'skills' },
    ]);
    const { gh, calls } = fakeGitHub({
      runs: { 'author/skills': [apiRun(7)], 'fork/skills': [apiRun(9)] },
      artifacts: { 'author/skills#7': results('author/skills', 7), 'fork/skills#9': results('fork/skills', 9) },
    });
    await ingest({ registry: root, testSets: SETS, operator, github: gh, now: at('2026-12-18T11:00:00Z') });
    await ingest({ registry: root, testSets: SETS, operator, github: gh, now: at('2026-12-18T12:00:00Z') });
    expect(calls.downloads).toEqual(['author/skills#7', 'fork/skills#9']);
    const pool = await readPool(root, HASH, 'model-ref', 'write-spec@1');
    expect(pool?.runs).toHaveLength(180);
    expect(new Set(pool?.runs.map((r) => r.source))).toEqual(new Set(['author/skills', 'fork/skills']));
  });

  it('ignores runs of other workflows and sources that did not opt in', async () => {
    const root = await registry([{ owner: 'author', repo: 'skills' }]);
    const { gh } = fakeGitHub({
      runs: {
        'author/skills': [
          apiRun(5, { referenced_workflows: [] }),
          apiRun(6, { referenced_workflows: [{ path: 'evil/skill-lab/.github/workflows/qualify.yml@main', sha: WF }] }),
        ],
        'quiet/r': [apiRun(1)],
      },
      artifacts: {},
    });
    const report = await ingest({
      registry: root,
      testSets: SETS,
      operator,
      github: gh,
      now: at('2026-12-18T11:00:00Z'),
    });
    expect(report.sources.map((s) => s.source)).toEqual(['author/skills']);
    expect((await readRuns(root, 'author', 'skills')).runs).toEqual([]);
  });

  it('waits on a workflow commit the operator has not accepted, and pools it once accepted', async () => {
    const root = await registry([{ owner: 'author', repo: 'skills' }]);
    const other = 'e'.repeat(40);
    const run = apiRun(7, {
      referenced_workflows: [{ path: `kOpHAIvU/skill-lab/.github/workflows/qualify.yml@${other}`, sha: other }],
    });
    const { gh, calls } = fakeGitHub({
      runs: { 'author/skills': [run] },
      artifacts: { 'author/skills#7': results('author/skills', 7, { sha: other }) },
    });
    const first = await ingest({
      registry: root,
      testSets: SETS,
      operator,
      github: gh,
      now: at('2026-12-18T11:00:00Z'),
    });
    expect(first.sources[0]?.waiting).toBe(1);
    expect((await readRuns(root, 'author', 'skills')).runs[0]).toMatchObject({
      state: 'seen',
      reason: expect.stringContaining('not an accepted commit'),
    });
    expect(calls.downloads).toEqual([]);
    await ingest({
      registry: root,
      testSets: SETS,
      operator: { ...operator, accepted_workflows: [WF, other] },
      github: gh,
      now: at('2026-12-18T12:00:00Z'),
    });
    expect((await readRuns(root, 'author', 'skills')).runs[0]?.state).toBe('ingested');
  });

  it('rejects results that do not verify or do not belong to the run', async () => {
    const root = await registry([
      { owner: 'author', repo: 'skills' },
      { owner: 'copycat', repo: 'skills' },
    ]);
    const { gh } = fakeGitHub({
      runs: { 'author/skills': [apiRun(7), apiRun(8)], 'copycat/skills': [apiRun(3)] },
      artifacts: {
        'author/skills#7': results('author/skills', 7),
        // A copy of run 7's file uploaded by run 8.
        'author/skills#8': results('author/skills', 7),
        'copycat/skills#3': results('copycat/skills', 3),
      },
      unsigned: new Set(['copycat/skills']),
    });
    const report = await ingest({
      registry: root,
      testSets: SETS,
      operator,
      github: gh,
      now: at('2026-12-18T11:00:00Z'),
    });
    expect(report.sources.flatMap((s) => s.rejected)).toEqual([
      { id: 8, reason: 'results.json names run 7, not 8' },
      { id: 3, reason: 'Attestation did not verify: no attestation found for subject' },
    ]);
    expect((await readPool(root, HASH, 'model-ref', 'write-spec@1'))?.runs).toHaveLength(90);
  });

  it('rejects a results.json that does not match the schema', async () => {
    const root = await registry([{ owner: 'author', repo: 'skills' }]);
    const { gh } = fakeGitHub({
      runs: { 'author/skills': [apiRun(7)] },
      artifacts: { 'author/skills#7': { version: 2 } },
    });
    const report = await ingest({
      registry: root,
      testSets: SETS,
      operator,
      github: gh,
      now: at('2026-12-18T11:00:00Z'),
    });
    expect(report.sources[0]?.rejected[0]?.reason).toMatch(/^results.json does not match its schema/);
  });

  it('marks a dry run as having no results', async () => {
    const root = await registry([{ owner: 'author', repo: 'skills' }]);
    const { gh } = fakeGitHub({ runs: { 'author/skills': [apiRun(7)] }, artifacts: {} });
    await ingest({ registry: root, testSets: SETS, operator, github: gh, now: at('2026-12-18T11:00:00Z') });
    expect((await readRuns(root, 'author', 'skills')).runs[0]).toMatchObject({
      state: 'no-results',
      reason: 'No results artifact (dry run).',
    });
  });

  it('marks runs that disappear as deleted, and two of them dispute the results', async () => {
    const root = await registry([{ owner: 'author', repo: 'skills' }]);
    const state = {
      runs: { 'author/skills': [apiRun(7), apiRun(8, { status: 'in_progress', conclusion: null }), apiRun(9)] },
      artifacts: {
        'author/skills#7': results('author/skills', 7),
        'author/skills#9': results('author/skills', 9),
      } as Record<string, unknown>,
    };
    const { gh } = fakeGitHub(state);
    await ingest({ registry: root, testSets: SETS, operator, github: gh, now: at('2026-12-18T11:00:00Z') });
    state.runs['author/skills'] = [apiRun(7)];
    const report = await ingest({
      registry: root,
      testSets: SETS,
      operator,
      github: gh,
      now: at('2026-12-18T12:00:00Z'),
    });
    expect(report.sources[0]?.deleted).toBe(2);
    const runs = (await readRuns(root, 'author', 'skills')).runs;
    expect(runs.map((r) => [r.id, r.state])).toEqual([
      [7, 'ingested'],
      [8, 'deleted'],
      [9, 'deleted'],
    ]);
    const pool = await readPool(root, HASH, 'model-ref', 'write-spec@1');
    expect(pool).toMatchObject({ deleted_runs: 2, disputed: true });
    // The deleted run's results stay pooled: they were valid when signed; the dispute is for a maintainer to decide.
    expect(pool?.runs).toHaveLength(180);
    expect(await checkRegistry(root)).toEqual([]);
  });
});

describe('ingest L4', () => {
  const usage = { input_tokens: 1, output_tokens: 1, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 };
  const benchRun = (arm: 'with' | 'without', passed: boolean, cost: number) => ({
    arm,
    status: 'ok' as const,
    passed,
    checks: [
      { type: 'file_exists' as const, label: 'spec exists', status: passed ? ('pass' as const) : ('fail' as const) },
    ],
    timed_out: false,
    turns: 3,
    usage,
    cost_usd: cost,
    duration_ms: 60_000,
    skills_used: arm === 'with' ? ['spec-writer'] : [],
  });
  const withBench = (source: string, runId: number, withoutCost: number): Results => {
    const r = results(source, runId);
    r.skills[0]!.benchmark = {
      test_set: 'write-spec@1',
      model: 'model-ref',
      workflow_version: 1,
      partial: false,
      cases: [
        {
          name: 'rate-limit-spec',
          baseline_reused: false,
          planned_runs: 5,
          stopped_at: 3,
          runs: [0, 1, 2].flatMap(() => [benchRun('with', true, 0.05), benchRun('without', false, withoutCost)]),
        },
      ],
    };
    return r;
  };

  it('pools both arms with the skill, and "without" runs into the shared baseline, holding outliers', async () => {
    const root = await registry([
      { owner: 'author', repo: 'skills' },
      { owner: 'fork', repo: 'skills' },
    ]);
    const seed = Array.from({ length: 10 }, (_, i) => ({
      source: 'other/repo',
      run_id: i + 1,
      attempt: 1,
      workflow_version: 1,
      created_at: '2026-12-10T00:00:00Z',
      status: 'ok' as const,
      passed: false,
      cost_usd: 0.05 + (i % 2) * 0.01,
      duration_ms: 60_000 + i * 1000,
    }));
    await writeBaseline(root, {
      version: 1,
      model: 'model-ref',
      test_set: 'write-spec@1',
      case: 'rate-limit-spec',
      runs: seed,
      updated_at: '2026-12-10T00:00:00Z',
    });
    const { gh } = fakeGitHub({
      runs: { 'author/skills': [apiRun(7)], 'fork/skills': [apiRun(9)] },
      artifacts: {
        'author/skills#7': withBench('author/skills', 7, 0.055),
        'fork/skills#9': withBench('fork/skills', 9, 5),
      },
    });
    const report = await ingest({
      registry: root,
      testSets: SETS,
      operator,
      github: gh,
      now: at('2026-12-18T11:00:00Z'),
    });
    await ingest({ registry: root, testSets: SETS, operator, github: gh, now: at('2026-12-18T12:00:00Z') });
    expect(report).toMatchObject({ baseline_runs: 6, held: 3 });

    const pool = await readPool(root, HASH, 'model-ref', 'write-spec@1');
    expect(pool?.bench_runs).toHaveLength(12);
    expect(pool?.bench_runs?.[0]).toMatchObject({
      case: 'rate-limit-spec',
      arm: 'with',
      skill_used: true,
      stopped_at: 3,
    });
    expect(pool?.bench_runs?.find((r) => r.arm === 'without')?.failed_checks).toEqual(['spec exists']);

    const base = await readBaseline(root, 'model-ref', 'write-spec@1', 'rate-limit-spec');
    expect(base?.runs).toHaveLength(16);
    expect(base?.runs.filter((r) => r.held).map((r) => r.source)).toEqual([
      'fork/skills',
      'fork/skills',
      'fork/skills',
    ]);
    expect(base?.runs.find((r) => r.held)?.held).toMatch(/cost_usd 5 is more than 3 SD/);
    // G3: 6 "with" runs against the author's 3 "without" runs plus the 10 shared ones; the fork's held runs are out.
    expect(pool?.bench_score).toMatchObject({
      status: 'helps',
      with: { passed: 6, runs: 6 },
      without: { passed: 0, runs: 13 },
      delta: 100,
      cases: [{ name: 'rate-limit-spec', baseline_runs: 10, stopped_at: 3, worse: false }],
    });
    expect(await checkRegistry(root)).toEqual([]);
    expect(ingestSummary(report)).toMatch(/6 "without skill" runs added to shared baselines; 3 held as outliers/);
  });

  it('fails a broken skill on G3 when it makes a case worse', async () => {
    const root = await registry([{ owner: 'author', repo: 'skills' }]);
    const broken = withBench('author/skills', 7, 0.05);
    for (const c of broken.skills[0]!.benchmark!.cases) {
      c.stopped_at = null;
      c.runs = [0, 1, 2, 3, 4].flatMap(() => [benchRun('with', false, 0.05), benchRun('without', true, 0.05)]);
    }
    const { gh } = fakeGitHub({ runs: { 'author/skills': [apiRun(7)] }, artifacts: { 'author/skills#7': broken } });
    await ingest({ registry: root, testSets: SETS, operator, github: gh, now: at('2026-12-18T11:00:00Z') });
    const pool = await readPool(root, HASH, 'model-ref', 'write-spec@1');
    expect(pool?.bench_score).toMatchObject({
      status: 'fail',
      delta: -100,
      worse_cases: ['rate-limit-spec'],
      with: { passed: 0, runs: 5 },
      without: { passed: 5, runs: 5 },
    });
    expect(await checkRegistry(root)).toEqual([]);
  });

  it('judges outliers only once the pool has 10 usable runs', () => {
    const run = { cost_usd: 99, duration_ms: 1 };
    const pool = Array.from({ length: 9 }, (_, i) => ({
      source: 's/r',
      run_id: i + 1,
      attempt: 1,
      workflow_version: 1,
      created_at: '2026-12-10T00:00:00Z',
      status: 'ok' as const,
      passed: true,
      cost_usd: 0.05 + i * 0.001,
      duration_ms: 1000,
    }));
    expect(outlierReason(run, pool)).toBeUndefined();
    expect(outlierReason(run, [...pool, { ...pool[0]!, run_id: 99 }])).toMatch(/cost_usd/);
  });
});
