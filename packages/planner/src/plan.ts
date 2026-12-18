import type { Config, Level } from './config.js';
import type { Operator, TokenEstimate } from './operator.js';

/** What the planner needs to know about one skill: its gates and size come from L0, its category from config or inference. */
export interface SkillInput {
  path: string;
  /** Estimated tokens of the skill's files. */
  tokens: number;
  g0: 'pass' | 'review' | 'unsafe';
  g1_passed: boolean;
  category?: string | undefined;
}

export interface TestSetInfo {
  /** `<category>@<version>`, e.g. `write-spec@1`. */
  id: string;
  trigger_prompts: number;
  cases: string[];
}

export interface BaselineInfo {
  runs: number;
  /** Date of the newest run in the pool, YYYY-MM-DD. */
  newest: string;
  model: string;
  workflow_version: number;
}

export interface PlanInput {
  config: Config;
  skills: SkillInput[];
  /** Current test set per category. */
  testSets: Record<string, TestSetInfo>;
  /** Shared baselines per test set id, then case name. */
  baselines?: Record<string, Record<string, BaselineInfo>>;
  operator: Operator;
  /** YYYY-MM-DD, for baseline age. */
  today: string;
}

export type SkipReason = 'unsafe' | 'invalid' | 'goals' | 'no-category' | 'no-test-set' | 'no-model' | 'covered';

export interface Cost {
  tokens: TokenEstimate;
  /** Null when a model has no price: unknown, never zero. */
  cost_usd: number | null;
}

interface StepBase extends Cost {
  level: Exclude<Level, 0>;
  model: string;
  runs: number;
}

export type Step =
  | (StepBase & { kind: 'review' })
  | (StepBase & { kind: 'quick-trigger'; prompts: number; runs_per_prompt: 1 })
  | (StepBase & { kind: 'trigger'; test_set: string; prompts: number; runs_per_prompt: 3 })
  | (StepBase & {
      kind: 'benchmark';
      test_set: string;
      cases: { name: string; with_runs: number; without_runs: number; baseline_reused: boolean }[];
      /** True when the author limited `cases`: results are reported but G3 cannot pass. */
      partial: boolean;
    });

export interface SkillPlan {
  path: string;
  category?: string | undefined;
  steps: Step[];
  skipped: { level: Exclude<Level, 0>; reason: SkipReason; detail: string }[];
  notes: string[];
}

export interface Plan {
  level: Level;
  goals: Config['goals'];
  skills: SkillPlan[];
  totals: Cost & { runs: number };
  budget: Config['budget'];
  /** Caps the plan would hit; the runner then stops early and the results are marked budget_reached. */
  over_budget: ('max_runs' | 'max_cost_usd')[];
}

export class PlanError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PlanError';
  }
}

/** L2 runs this many of the set's trigger prompts, once each (spec §6, §9.1). */
export const QUICK_PROMPTS = 10;
/** L3 runs each prompt this many times; a skill fired when it was invoked in 2 of 3 (spec §9.1). */
export const TRIGGER_RUNS = 3;

function cost(op: Operator, model: string, per: TokenEstimate, runs: number): Cost {
  const tokens = { input: per.input * runs, output: per.output * runs };
  const price = op.pricing[model];
  return {
    tokens,
    cost_usd: price ? round((tokens.input * price.input + tokens.output * price.output) / 1_000_000) : null,
  };
}

const round = (n: number) => Math.round(n * 10000) / 10000;
const plus = (a: TokenEstimate, extra: number): TokenEstimate => ({ input: a.input + extra, output: a.output });

function baselineReusable(b: BaselineInfo | undefined, op: Operator, model: string, today: string): boolean {
  if (!b || b.runs < op.baseline.min_runs || b.model !== model || b.workflow_version !== op.workflow_version) {
    return false;
  }
  const age = (Date.parse(today) - Date.parse(b.newest)) / 86_400_000;
  return age >= 0 && age <= op.baseline.max_age_days;
}

function planSkill(input: PlanInput, skill: SkillInput): SkillPlan {
  const { config, operator: op } = input;
  const out: SkillPlan = { path: skill.path, category: skill.category, steps: [], skipped: [], notes: [] };
  const skip = (level: Exclude<Level, 0>, reason: SkipReason, detail: string) =>
    out.skipped.push({ level, reason, detail });
  const wants = (lvl: number) => config.level >= lvl;
  const goal = (g: Config['goals'][number]) => config.goals.includes(g);

  if (skill.g0 === 'unsafe') {
    for (const l of [1, 2, 3, 4] as const) if (wants(l)) skip(l, 'unsafe', 'Unsafe skills get no Claude checks.');
    return out;
  }
  const ref = op.reference_model;
  const set = skill.category ? input.testSets[skill.category] : undefined;

  // L1: advice on description, structure and length.
  if (wants(1)) {
    if (!ref) skip(1, 'no-model', 'No reference model is configured yet.');
    else
      out.steps.push({
        kind: 'review',
        level: 1,
        model: ref,
        runs: 1,
        ...cost(op, ref, plus(op.estimates.review, skill.tokens), 1),
      });
  }

  // L2 and L3: trigger checks.
  const triggerBlocked = (level: 2 | 3): boolean => {
    if (!goal('trigger')) return (skip(level, 'goals', 'Goals do not include trigger.'), true);
    if (!skill.category)
      return (skip(level, 'no-category', 'The skill has no category, so there are no trigger prompts.'), true);
    if (!set) return (skip(level, 'no-test-set', `Category ${skill.category} has no test set yet.`), true);
    return false;
  };
  const runL3 = wants(3) && skill.g1_passed;
  if (wants(3) && !skill.g1_passed) skip(3, 'invalid', 'Invalid skills (failed G1) get advice only, up to level 2.');
  if (wants(2) && !triggerBlocked(2) && set) {
    if (runL3 && ref) {
      skip(2, 'covered', 'Level 3 runs every trigger prompt, including the quick check’s.');
    } else {
      let model = ref;
      const asked = config.models.trigger;
      if (asked && op.advice_models.includes(asked)) model = asked;
      else if (asked)
        out.notes.push(
          `models.trigger ${asked} is not one of the allowed advice models; level 2 uses the reference model.`,
        );
      if (!model) skip(2, 'no-model', 'No model is configured for level 2.');
      else {
        const prompts = Math.min(QUICK_PROMPTS, set.trigger_prompts);
        out.steps.push({
          kind: 'quick-trigger',
          level: 2,
          model,
          prompts,
          runs_per_prompt: 1,
          runs: prompts,
          ...cost(op, model, op.estimates.trigger_run, prompts),
        });
      }
    }
  }
  if (runL3 && !triggerBlocked(3) && set) {
    if (!ref) skip(3, 'no-model', 'No reference model is configured yet.');
    else {
      const runs = set.trigger_prompts * TRIGGER_RUNS;
      out.steps.push({
        kind: 'trigger',
        level: 3,
        model: ref,
        test_set: set.id,
        prompts: set.trigger_prompts,
        runs_per_prompt: TRIGGER_RUNS,
        runs,
        ...cost(op, ref, op.estimates.trigger_run, runs),
      });
    }
  }

  // L4: benchmark.
  if (wants(4)) {
    if (!skill.g1_passed) skip(4, 'invalid', 'Invalid skills (failed G1) get advice only, up to level 2.');
    else if (!goal('quality') && !goal('cost')) skip(4, 'goals', 'Goals include neither quality nor cost.');
    else if (!skill.category) skip(4, 'no-category', 'The skill has no category, so there are no benchmark cases.');
    else if (!set) skip(4, 'no-test-set', `Category ${skill.category} has no test set yet.`);
    else if (!ref) skip(4, 'no-model', 'No reference model is configured yet.');
    else {
      const unknown = (config.cases ?? []).filter((c) => !set.cases.includes(c));
      if (unknown.length)
        throw new PlanError(
          `${set.id} has no case ${unknown.map((c) => `\`${c}\``).join(', ')}. Its cases: ${set.cases.join(', ')}.`,
        );
      const chosen = config.cases ?? set.cases;
      const partial = chosen.length < set.cases.length;
      const cases = chosen.map((name) => {
        const reused = baselineReusable(input.baselines?.[set.id]?.[name], op, ref, input.today);
        return {
          name,
          with_runs: config.runs_per_case,
          without_runs: reused ? 0 : config.runs_per_case,
          baseline_reused: reused,
        };
      });
      const runs = cases.reduce((n, c) => n + c.with_runs + c.without_runs, 0);
      out.steps.push({
        kind: 'benchmark',
        level: 4,
        model: ref,
        test_set: set.id,
        cases,
        partial,
        runs,
        ...cost(op, ref, plus(op.estimates.benchmark_run, skill.tokens), runs),
      });
      if (partial) {
        const missing = set.cases.filter((c) => !chosen.includes(c));
        out.notes.push(
          `Only ${chosen.length} of ${set.cases.length} cases: results are shown, but G3 needs all of them (missing: ${missing.join(', ')}).`,
        );
      }
      if (!goal('quality'))
        out.notes.push('Goals are cost only: the benchmark reports the cost and time change, not a pass rate.');
      out.notes.push('Benchmark runs are upper bounds: cases stop early once the outcome is one-sided.');
    }
  }
  return out;
}

/** Plans one workflow run (spec §6.2). Pure: makes no model call and reads no files. */
export function plan(input: PlanInput): Plan {
  const skills = input.skills.map((s) => planSkill(input, s));
  const steps = skills.flatMap((s) => s.steps);
  const runs = steps.reduce((n, s) => n + s.runs, 0);
  const tokens = steps.reduce((t, s) => ({ input: t.input + s.tokens.input, output: t.output + s.tokens.output }), {
    input: 0,
    output: 0,
  });
  const known = steps.every((s) => s.cost_usd !== null);
  const cost_usd = known ? round(steps.reduce((n, s) => n + (s.cost_usd ?? 0), 0)) : null;
  const over_budget: Plan['over_budget'] = [];
  if (runs > input.config.budget.max_runs) over_budget.push('max_runs');
  if (cost_usd !== null && cost_usd > input.config.budget.max_cost_usd) over_budget.push('max_cost_usd');
  return {
    level: input.config.level,
    goals: input.config.goals,
    skills,
    totals: { runs, tokens, cost_usd },
    budget: input.config.budget,
    over_budget,
  };
}
