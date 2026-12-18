import { execFile } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { estimateTokens, g1, lintSkill, loadRepoContext, loadSkill, type Skill } from '@skill-lab/lint-core';
import type { Fix } from '@skill-lab/fixes';
import {
  BudgetTracker,
  plan,
  type BaselineInfo,
  type Config,
  type Operator,
  type Plan,
  type Step,
} from '@skill-lab/planner';
import { readBaselines, type BaselineFile } from '@skill-lab/registry';
import { runReview } from '@skill-lab/review';
import {
  dockerSandbox,
  prepareWorkspace,
  runScheduled,
  runTrigger,
  startEgress,
  type Egress,
  type SpawnFn,
  type Usage,
} from '@skill-lab/runner';
import { screen, type G0Status } from '@skill-lab/safety';
import { currentTestSets, loadTestSet, type TestSet } from '@skill-lab/test-sets';
import { runBenchStep, type BenchStepResult } from './bench.js';

export interface TriggerRunResult {
  prompt: string;
  /** `infra`: the run failed (timeout, exit, error result) and is left out of the score (spec §9.3). */
  status: 'ok' | 'infra';
  choice?: { kind: 'skill'; skill: string } | { kind: 'action'; tool: string } | { kind: 'none' };
  error?: string;
  model_served?: string;
  usage: Usage;
  cost_usd: number | null;
  stopped_early: boolean;
  duration_ms: number;
}

export interface TriggerStepResult {
  test_set: string;
  model: string;
  /** Competition skills installed next to the skill; one with the skill's own name is left out. */
  competition: string[];
  planned_runs: number;
  runs: TriggerRunResult[];
}

export interface SkillResult {
  path: string;
  hash: string;
  category?: string;
  g0: G0Status;
  g1: { passed: boolean; errors: number; warnings: number };
  refused: { level: number; reason: string }[];
  review?: {
    model: string;
    status: 'done' | 'failed';
    error?: string;
    dropped?: number;
    fixes?: Fix[];
    usage: Usage;
    cost_usd: number | null;
  };
  quick_trigger?: TriggerStepResult;
  trigger?: TriggerStepResult;
  benchmark?: BenchStepResult;
}

/** The signed file (spec §10.2 step 8): raw results only; ingest computes scores and verdicts. */
export interface Results {
  version: 1;
  workflow: { repo: string; sha: string | null };
  source: { repo: string | null; commit: string | null; run_id: string | null; run_attempt: string | null };
  created_at: string;
  level: number;
  budget: Config['budget'];
  spend: { runs: number; cost_usd: number };
  budget_reached: boolean;
  skills: SkillResult[];
}

export interface QualifyInput {
  /** The author's repo checkout. */
  root: string;
  config: Config;
  operator: Operator;
  testSetsDir: string;
  dryRun: boolean;
  /** YYYY-MM-DD. */
  today: string;
  now?: Date;
  workflow: Results['workflow'];
  source: Results['source'];
  /** Credentials and PATH for Claude; nothing else from it reaches a run. */
  env: NodeJS.ProcessEnv;
  concurrency?: number;
  command?: string;
  spawn?: SpawnFn;
  /** Clones a sample repo at a commit into a folder; replaced in tests. */
  fetchRepo?: (url: string, ref: string, into: string) => Promise<void>;
  /** Skill Lab's registry at the pinned commit, for shared baselines (spec §10.2 step 2); none when absent. */
  registryDir?: string | undefined;
  /** L4 runs in a fresh container per run from this image, behind the egress proxy; on this machine when absent. */
  benchImage?: string | undefined;
  /** Builds benchImage; called once, only when an L4 step is about to run. */
  buildBenchImage?: (() => Promise<void>) | undefined;
}

export interface QualifyOutput {
  plan: Plan;
  /** Absent on a dry run. */
  results?: Results;
  /** Test sets used, for the summary's scores. */
  sets: Record<string, TestSet>;
  /** The loaded skills, by config path. */
  skills: Record<string, Skill>;
}

const run = promisify(execFile);

/** Shallow clone at one commit; no hooks or scripts from the repo run. */
export async function gitFetchRepo(url: string, ref: string, into: string): Promise<void> {
  await run('git', ['init', '-q', into]);
  await run('git', ['-C', into, 'fetch', '-q', '--depth', '1', url, ref]);
  await run('git', ['-C', into, '-c', 'advice.detachedHead=false', 'checkout', '-q', 'FETCH_HEAD']);
}

type Task =
  | { kind: 'review'; skill: number; step: Step }
  | { kind: 'quick-trigger' | 'trigger'; skill: number; step: Step; prompt: string };

/** What the planner needs from each shared baseline: usable runs for this workflow version, and the newest date. */
export function baselineInfo(
  files: BaselineFile[],
  workflowVersion: number,
): Record<string, Record<string, BaselineInfo>> {
  const out: Record<string, Record<string, BaselineInfo>> = {};
  for (const f of files) {
    const runs = f.runs.filter((r) => r.status === 'ok' && !r.held && r.workflow_version === workflowVersion);
    if (!runs.length) continue;
    (out[f.test_set] ??= {})[f.case] = {
      runs: runs.length,
      newest: runs.reduce((m, r) => (r.created_at > m ? r.created_at : m), '').slice(0, 10),
      model: f.model,
      workflow_version: workflowVersion,
    };
  }
  return out;
}

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** Spec §10.2 steps 1–8: L0 for every skill, then the planned L1–L4 calls under one budget. */
export async function qualify(input: QualifyInput): Promise<QualifyOutput> {
  const { config, root } = input;
  const repo = await loadRepoContext(root);
  const names = config.skills.map((s) => s.path.replace(/\/+$/, '').split('/').pop() ?? s.path);
  repo.skills = [...new Set([...(repo.skills ?? []), ...names])];

  // Step 1–2: hash, L0, and what is refused.
  const loaded: Skill[] = [];
  const base: SkillResult[] = [];
  for (const entry of config.skills) {
    const skill = await loadSkill(root, entry.path.replace(/\/+$/, ''));
    const g0 = screen(skill);
    const lint = g1(lintSkill(skill, repo));
    loaded.push(skill);
    const refused: SkillResult['refused'] = [];
    if (g0.status === 'unsafe') {
      for (const level of [1, 2, 3, 4]) refused.push({ level, reason: 'Unsafe: G0 failed, nothing from it runs.' });
    } else if (!lint.passed) {
      for (const level of [3, 4]) refused.push({ level, reason: 'Invalid: G1 failed; fix it to run L3 and L4.' });
    }
    base.push({
      path: skill.dir,
      hash: skill.hash,
      ...(entry.category ? { category: entry.category } : {}),
      g0: g0.status,
      g1: { passed: lint.passed, errors: lint.errors, warnings: lint.warnings },
      refused: refused.filter((r) => r.level <= config.level),
    });
  }

  // Step 3: plan from the current test sets and the shared baselines for the reference model.
  const testSets = await currentTestSets(input.testSetsDir);
  const ref = input.operator.reference_model;
  const baselineFiles = ref && input.registryDir ? await readBaselines(input.registryDir, ref) : [];
  const thePlan = plan({
    baselines: baselineInfo(baselineFiles, input.operator.workflow_version),
    config,
    skills: loaded.map((s, i) => ({
      path: s.dir,
      tokens: estimateTokens(s.skillMd),
      g0: base[i]?.g0 ?? 'pass',
      g1_passed: base[i]?.g1.passed ?? false,
      category: config.skills[i]?.category,
    })),
    testSets,
    operator: input.operator,
    today: input.today,
  });
  const sets: Record<string, TestSet> = {};
  for (const [category, info] of Object.entries(testSets)) {
    if (thePlan.skills.some((s) => s.category === category)) {
      sets[category] = await loadTestSet(input.testSetsDir, category, Number(info.id.split('@')[1]));
    }
  }
  const skillsByPath = Object.fromEntries(loaded.map((s) => [s.dir, s]));
  if (input.dryRun) return { plan: thePlan, sets, skills: skillsByPath };

  // Steps 4–5 and 7: every planned call, in order, under one budget.
  const tasks: Task[] = [];
  thePlan.skills.forEach((sp, i) => {
    for (const step of sp.steps) {
      if (step.kind === 'review') tasks.push({ kind: 'review', skill: i, step });
      if (step.kind === 'quick-trigger' || step.kind === 'trigger') {
        const set = sp.category ? sets[sp.category] : undefined;
        const prompts =
          step.kind === 'quick-trigger' ? (set?.prompts.slice(0, step.prompts) ?? []) : (set?.prompts ?? []);
        for (let r = 0; r < step.runs_per_prompt; r++) {
          for (const p of prompts) tasks.push({ kind: step.kind, skill: i, step, prompt: p.id });
        }
      }
    }
  });

  // One checkout per sample repo, shared by every run; the promise is cached so parallel runs wait for the same clone.
  const repos = new Map<string, Promise<string>>();
  const scratch = await mkdtemp(join(tmpdir(), 'skill-lab-repos-'));
  const fetchSample = (repo: { url: string; ref: string } | null | undefined): Promise<string | undefined> => {
    if (!repo) return Promise.resolve(undefined);
    const { url, ref } = repo;
    const key = `${url}@${ref}`;
    let dir = repos.get(key);
    if (!dir) {
      const into = join(scratch, String(repos.size));
      dir = (input.fetchRepo ?? gitFetchRepo)(url, ref, into).then(() => into);
      repos.set(key, dir);
    }
    return dir;
  };
  const sampleRepo = (set: TestSet | undefined) => fetchSample(set?.sample_repo);

  let egress: Egress | undefined;
  const steps = new Map<string, TriggerStepResult>();
  const results = base.map((r) => ({ ...r }));
  const budget = new BudgetTracker(config.budget);
  const command = input.command ? { command: input.command } : {};
  const spawn = input.spawn ? { spawn: input.spawn } : {};
  try {
    const done = await runScheduled<Task, number | null>(tasks, {
      budget,
      concurrency: input.concurrency ?? 4,
      estimate: (t) => (t.step.cost_usd === null ? null : t.step.cost_usd / Math.max(1, t.step.runs)),
      actual: (cost) => cost,
      run: async (t) => {
        const skill = loaded[t.skill];
        const result = results[t.skill];
        if (!skill || !result) return null;
        if (t.kind === 'review') {
          const ws = await prepareWorkspace({ skills: [], from: input.env });
          try {
            const findings = [...screen(skill).findings, ...lintSkill(skill, repo)];
            const r = await runReview({ skill, findings, model: t.step.model, workspace: ws, ...command, ...spawn });
            result.review = {
              model: t.step.model,
              status: r.review ? 'done' : 'failed',
              ...(r.error ? { error: clip(r.error, 2000) } : {}),
              ...(r.review ? { dropped: r.review.dropped, fixes: r.fixes } : {}),
              usage: r.usage,
              cost_usd: r.cost_usd,
            };
            return r.cost_usd;
          } finally {
            await ws.cleanup();
          }
        }
        const sp = thePlan.skills[t.skill];
        const set = sp?.category ? sets[sp.category] : undefined;
        const prompt = set?.prompts.find((p) => p.id === t.prompt);
        if (!set || !prompt) return null;
        const key = `${t.skill}:${t.kind}`;
        let stepResult = steps.get(key);
        const competition = set.competition.map((c) => c.name).filter((n) => n !== skill.folder);
        if (!stepResult) {
          stepResult = { test_set: set.id, model: t.step.model, competition, planned_runs: t.step.runs, runs: [] };
          steps.set(key, stepResult);
          result[t.kind === 'trigger' ? 'trigger' : 'quick_trigger'] = stepResult;
        }
        const ws = await prepareWorkspace({
          sampleRepo: await sampleRepo(set),
          skills: [
            { name: skill.folder, dir: resolve(root, skill.dir) },
            ...competition.map((name) => ({ name, dir: join(set.dir, 'competition', name) })),
          ],
          from: input.env,
        });
        const started = Date.now();
        try {
          const r = await runTrigger({ prompt: prompt.text, model: t.step.model, workspace: ws, ...command, ...spawn });
          stepResult.runs.push({
            prompt: prompt.id,
            status: r.error || r.timed_out ? 'infra' : 'ok',
            ...(r.choice ? { choice: r.choice } : {}),
            ...(r.error ? { error: clip(r.error, 400) } : {}),
            ...(r.model_served ? { model_served: r.model_served } : {}),
            usage: r.usage,
            cost_usd: r.cost_usd,
            stopped_early: r.stopped_early,
            duration_ms: Math.max(0, Date.now() - started),
          });
          return r.cost_usd;
        } finally {
          await ws.cleanup();
        }
      },
    });

    // Step 6: L4, after the cheaper levels, in rounds with early stopping (spec §10.3).
    let budgetReached = done.budget_reached;
    for (const [i, sp] of thePlan.skills.entries()) {
      const step = sp.steps.find((s): s is Extract<Step, { kind: 'benchmark' }> => s.kind === 'benchmark');
      const skill = loaded[i];
      const set = sp.category ? sets[sp.category] : undefined;
      const result = results[i];
      if (!step || !skill || !set || !result || budgetReached) continue;
      if (input.benchImage && !egress) {
        await input.buildBenchImage?.();
        egress = await startEgress();
      }
      const e = egress;
      const bench = await runBenchStep({
        root,
        skill,
        step,
        set,
        baselines: Object.fromEntries(
          baselineFiles.filter((f) => f.test_set === set.id).map((f) => [f.case, f] as const),
        ),
        workflowVersion: input.operator.workflow_version,
        budget,
        concurrency: input.concurrency ?? 4,
        env: input.env,
        sampleRepo: fetchSample,
        sandbox:
          e && input.benchImage
            ? (ws) =>
                dockerSandbox({
                  image: input.benchImage!,
                  network: e.network,
                  proxy: e.proxy,
                  root: ws.root,
                  cwd: ws.cwd,
                })
            : undefined,
        command: input.command,
        spawn: input.spawn,
      });
      result.benchmark = bench.result;
      budgetReached ||= bench.budget_reached;
    }

    const state = budget.state;
    return {
      plan: thePlan,
      sets,
      skills: skillsByPath,
      results: {
        version: 1,
        workflow: input.workflow,
        source: input.source,
        created_at: (input.now ?? new Date()).toISOString(),
        level: config.level,
        budget: config.budget,
        spend: { runs: state.runs, cost_usd: state.spent_usd },
        budget_reached: budgetReached,
        skills: results,
      },
    };
  } finally {
    await egress?.stop().catch(() => undefined);
    await rm(scratch, { recursive: true, force: true });
  }
}
