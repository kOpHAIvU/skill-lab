import { resolve } from 'node:path';
import type { Skill } from '@skill-lab/lint-core';
import type { BudgetTracker, Step } from '@skill-lab/planner';
import type { BaselineFile } from '@skill-lab/registry';
import { runBench, runScheduled, type BenchRun, type Sandbox, type SpawnFn, type Workspace } from '@skill-lab/runner';
import { canStopEarly, stopPoints, type ArmTally } from '@skill-lab/scoring';
import type { TestSet } from '@skill-lab/test-sets';

export type BenchRunResult = Omit<BenchRun, 'case'>;

export interface BenchCaseResult {
  name: string;
  /** The "without" arm came from the shared baseline; only the "with" arm ran here (spec §10.3). */
  baseline_reused: boolean;
  /** Runs per arm the plan allowed. */
  planned_runs: number;
  /** Runs per arm at which the case stopped early, or null when it ran to the end (or the budget stopped it). */
  stopped_at: number | null;
  runs: BenchRunResult[];
}

export interface BenchStepResult {
  test_set: string;
  model: string;
  /** qualify.yml's logic version; baselines are only shared within one. */
  workflow_version: number;
  /** The author limited the cases: reported, but G3 cannot pass. */
  partial: boolean;
  cases: BenchCaseResult[];
}

type BenchStep = Extract<Step, { kind: 'benchmark' }>;

export interface BenchStepInput {
  root: string;
  skill: Skill;
  step: BenchStep;
  set: TestSet;
  /** Shared baselines of this test set and model, by case. */
  baselines: Record<string, BaselineFile | undefined>;
  workflowVersion: number;
  budget: BudgetTracker;
  concurrency: number;
  env: NodeJS.ProcessEnv;
  sampleRepo: (repo: { url: string; ref: string } | null) => Promise<string | undefined>;
  sandbox?: ((ws: Workspace) => Promise<Sandbox>) | undefined;
  command?: string | undefined;
  spawn?: SpawnFn | undefined;
}

/** The pooled pass rate of a shared baseline: scored, not held, same workflow version. */
export function pooledRate(b: BaselineFile | undefined, workflowVersion: number): number | null {
  const runs = (b?.runs ?? []).filter((r) => r.status === 'ok' && !r.held && r.workflow_version === workflowVersion);
  return runs.length ? runs.filter((r) => r.passed).length / runs.length : null;
}

const tally = (runs: BenchRunResult[], arm: 'with' | 'without'): ArmTally => {
  const scored = runs.filter((r) => r.arm === arm && r.status === 'ok');
  return { passed: scored.filter((r) => r.passed).length, runs: scored.length };
};

interface Task {
  case: number;
  arm: 'with' | 'without';
}

/**
 * L4 for one skill (spec §9.2, §10.3, §10.5): every case, both arms (or only "with" when the shared baseline is
 * reused), in rounds up to the fixed stopping points 3, 5 and the planned maximum. After each point a case whose
 * outcome is already one-sided stops. All runs share the qualify budget.
 */
export async function runBenchStep(o: BenchStepInput): Promise<{ result: BenchStepResult; budget_reached: boolean }> {
  const cases = o.step.cases.map((planned) => {
    const def = o.set.cases.find((c) => c.name === planned.name);
    if (!def) throw new Error(`${o.set.id} has no case ${planned.name}`);
    return {
      planned,
      def,
      result: {
        name: planned.name,
        baseline_reused: planned.baseline_reused,
        planned_runs: planned.with_runs,
        stopped_at: null,
        runs: [],
      } as BenchCaseResult,
    };
  });
  const result: BenchStepResult = {
    test_set: o.set.id,
    model: o.step.model,
    workflow_version: o.workflowVersion,
    partial: o.step.partial,
    cases: cases.map((c) => c.result),
  };
  const perRun = o.step.cost_usd === null ? null : o.step.cost_usd / Math.max(1, o.step.runs);
  const max = Math.max(0, ...o.step.cases.map((c) => c.with_runs));
  const active = new Set(cases.map((_, i) => i));
  const done = cases.map(() => ({ with: 0, without: 0 }));

  for (const point of stopPoints(max)) {
    const tasks: Task[] = [];
    for (const i of active) {
      const c = cases[i]!;
      const target = { with: Math.min(point, c.planned.with_runs), without: Math.min(point, c.planned.without_runs) };
      // Interleave arms so a budget stop leaves both arms with about as many runs.
      while (done[i]!.with < target.with || done[i]!.without < target.without) {
        if (done[i]!.with < target.with) {
          tasks.push({ case: i, arm: 'with' });
          done[i]!.with += 1;
        }
        if (done[i]!.without < target.without) {
          tasks.push({ case: i, arm: 'without' });
          done[i]!.without += 1;
        }
      }
    }
    const scheduled = await runScheduled<Task, BenchRun>(tasks, {
      budget: o.budget,
      concurrency: o.concurrency,
      estimate: () => perRun,
      actual: (r) => r.cost_usd,
      run: async (t) => {
        const c = cases[t.case]!;
        const run = await runBench({
          case: c.def,
          arm: t.arm,
          skill: { name: o.skill.folder, dir: resolve(o.root, o.skill.dir) },
          model: o.step.model,
          sampleRepo: await o.sampleRepo(c.def.repo ?? o.set.sample_repo),
          from: o.env,
          ...(o.sandbox ? { sandbox: o.sandbox } : {}),
          ...(o.command ? { command: o.command } : {}),
          ...(o.spawn ? { spawn: o.spawn } : {}),
        });
        const { case: _case, ...rest } = run;
        c.result.runs.push(rest);
        return run;
      },
    });
    if (scheduled.budget_reached) return { result, budget_reached: true };
    for (const i of [...active]) {
      const c = cases[i]!;
      if (point >= c.planned.with_runs) {
        active.delete(i);
        continue;
      }
      const rate = pooledRate(o.baselines[c.planned.name], o.workflowVersion);
      const without =
        c.planned.baseline_reused && rate !== null ? { pooled_rate: rate } : tally(c.result.runs, 'without');
      if (canStopEarly(tally(c.result.runs, 'with'), without)) {
        c.result.stopped_at = point;
        active.delete(i);
      }
    }
    if (!active.size) break;
  }
  return { result, budget_reached: false };
}
