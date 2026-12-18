import { describe, expect, it } from 'vitest';
import {
  BudgetTracker,
  ConfigError,
  formatPlan,
  loadOperator,
  parseOperator,
  parseConfig,
  plan,
  PlanError,
  type Operator,
  type PlanInput,
  type SkillInput,
} from '@skill-lab/planner';

const operator: Operator = {
  reference_model: 'model-ref',
  advice_models: ['model-cheap'],
  workflow_version: 1,
  pricing: { 'model-ref': { input: 3, output: 15 }, 'model-cheap': { input: 1, output: 5 } },
  estimates: {
    review: { input: 4000, output: 1500 },
    trigger_run: { input: 12000, output: 300 },
    benchmark_run: { input: 120000, output: 6000 },
  },
  baseline: { min_runs: 10, max_age_days: 30 },
};

const skill = (over: Partial<SkillInput> = {}): SkillInput => ({
  path: '.claude/skills/write-spec',
  tokens: 2000,
  g0: 'pass',
  g1_passed: true,
  category: 'write-spec',
  ...over,
});

const testSets = {
  'write-spec': { id: 'write-spec@1', trigger_prompts: 30, cases: ['add-endpoint', 'rename-field', 'split-epic'] },
};

const input = (yaml: string, over: Partial<PlanInput> = {}): PlanInput => ({
  config: parseConfig(yaml),
  skills: [skill()],
  testSets,
  operator,
  today: '2026-12-18',
  ...over,
});

const SKILLS = 'skills:\n  - path: .claude/skills/write-spec\n    category: write-spec\n';

describe('parseConfig', () => {
  it('fills in defaults', () => {
    expect(parseConfig('skills: [{ path: .claude/skills/x }]')).toEqual({
      skills: [{ path: '.claude/skills/x' }],
      goals: ['trigger', 'quality'],
      level: 0,
      models: {},
      budget: { max_runs: 120, max_cost_usd: 5 },
      runs_per_case: 5,
    });
  });

  it('keeps a partial budget’s other default', () => {
    expect(parseConfig(`${SKILLS}budget: { max_runs: 40 }`).budget).toEqual({ max_runs: 40, max_cost_usd: 5 });
  });

  it.each([
    ['level: 3', "the file: must have required property 'skills'"],
    [`${SKILLS}level: 5`, 'level: must be <= 4'],
    [`${SKILLS}goals: [speed]`, 'goals.0: must be one of trigger, quality, cost'],
    [`${SKILLS}model: x`, 'unknown key `model`'],
    ['skills: [{ path: ../outside }]', 'skills.0.path: must be a path inside the repo, without ..'],
    ['skills: [{ path: /etc }]', 'skills.0.path: must be a path inside the repo, without ..'],
    [`${SKILLS}runs_per_case: 2`, 'runs_per_case: must be >= 3'],
    [`${SKILLS}budget: { max_cost_usd: 0 }`, 'budget.max_cost_usd: must be > 0'],
    ['skills: [', 'YAML does not parse'],
  ])('rejects %j', (yaml, message) => {
    expect(() => parseConfig(yaml)).toThrow(ConfigError);
    expect(() => parseConfig(yaml)).toThrow(message);
  });

  it('refuses YAML aliases', () => {
    expect(() => parseConfig('a: &x [1]\nskills: *x')).toThrow(ConfigError);
  });
});

describe('plan', () => {
  it('level 0 plans no Claude calls', () => {
    const p = plan(input(SKILLS));
    expect(p.totals).toEqual({ runs: 0, tokens: { input: 0, output: 0 }, cost_usd: 0 });
    expect(formatPlan(p)).toContain('Level 0 only: no Claude calls.');
  });

  it('level 3 runs L1 and L3, and L3 covers L2', () => {
    const p = plan(input(`${SKILLS}level: 3`));
    expect(p.skills[0]?.steps.map((s) => s.kind)).toEqual(['review', 'trigger']);
    expect(p.skills[0]?.skipped).toEqual([{ level: 2, reason: 'covered', detail: expect.any(String) }]);
    expect(p.totals.runs).toBe(1 + 90);
    expect(formatPlan(p)).toMatchSnapshot();
  });

  it('level 2 uses an allowed cheaper model', () => {
    const p = plan(input(`${SKILLS}level: 2\nmodels: { trigger: model-cheap }`));
    expect(p.skills[0]?.steps.find((s) => s.kind === 'quick-trigger')).toMatchObject({
      model: 'model-cheap',
      prompts: 10,
      runs: 10,
    });
  });

  it('level 2 ignores a model that is not allowed, and says so', () => {
    const p = plan(input(`${SKILLS}level: 2\nmodels: { trigger: model-other }`));
    expect(p.skills[0]?.steps.find((s) => s.kind === 'quick-trigger')?.model).toBe('model-ref');
    expect(p.skills[0]?.notes[0]).toContain('not one of the allowed advice models');
  });

  it('goals [trigger] never runs L4', () => {
    const p = plan(input(`${SKILLS}level: 4\ngoals: [trigger]`));
    expect(p.skills[0]?.steps.map((s) => s.kind)).toEqual(['review', 'trigger']);
    expect(p.skills[0]?.skipped).toContainEqual(expect.objectContaining({ level: 4, reason: 'goals' }));
  });

  it('goals [quality] skips trigger checks', () => {
    const p = plan(input(`${SKILLS}level: 4\ngoals: [quality]`));
    expect(p.skills[0]?.steps.map((s) => s.kind)).toEqual(['review', 'benchmark']);
  });

  it('level 4 reuses a fresh shared baseline and runs both arms otherwise', () => {
    const fresh = { runs: 12, newest: '2026-12-01', model: 'model-ref', workflow_version: 1 };
    const p = plan(
      input(`${SKILLS}level: 4`, {
        baselines: {
          'write-spec@1': {
            'add-endpoint': fresh,
            'rename-field': { ...fresh, newest: '2026-10-01' },
            'split-epic': { ...fresh, model: 'model-old' },
          },
        },
      }),
    );
    const bench = p.skills[0]?.steps.find((s) => s.kind === 'benchmark');
    expect(bench).toMatchObject({
      cases: [
        { name: 'add-endpoint', with_runs: 5, without_runs: 0, baseline_reused: true },
        { name: 'rename-field', with_runs: 5, without_runs: 5, baseline_reused: false },
        { name: 'split-epic', with_runs: 5, without_runs: 5, baseline_reused: false },
      ],
      partial: false,
      runs: 25,
    });
    expect(formatPlan(p)).toMatchSnapshot();
  });

  it('a subset of cases is planned but marked partial', () => {
    const p = plan(input(`${SKILLS}level: 4\ncases: [rename-field]`));
    expect(p.skills[0]?.steps.find((s) => s.kind === 'benchmark')).toMatchObject({ partial: true, runs: 10 });
    expect(p.skills[0]?.notes[0]).toContain('missing: add-endpoint, split-epic');
  });

  it('refuses a case the test set does not have', () => {
    expect(() => plan(input(`${SKILLS}level: 4\ncases: [nope]`))).toThrow(PlanError);
  });

  it('refuses every Claude check for an Unsafe skill', () => {
    const p = plan(input(`${SKILLS}level: 4`, { skills: [skill({ g0: 'unsafe' })] }));
    expect(p.skills[0]?.steps).toEqual([]);
    expect(p.skills[0]?.skipped.map((s) => [s.level, s.reason])).toEqual([
      [1, 'unsafe'],
      [2, 'unsafe'],
      [3, 'unsafe'],
      [4, 'unsafe'],
    ]);
  });

  it('gives an Invalid skill advice only, up to level 2', () => {
    const p = plan(input(`${SKILLS}level: 4`, { skills: [skill({ g1_passed: false })] }));
    expect(p.skills[0]?.steps.map((s) => s.kind)).toEqual(['review', 'quick-trigger']);
    expect(p.skills[0]?.skipped.map((s) => [s.level, s.reason])).toEqual([
      [3, 'invalid'],
      [4, 'invalid'],
    ]);
  });

  it('skips trigger and benchmark checks when the category has no test set', () => {
    const p = plan(input(`${SKILLS}level: 4`, { testSets: {} }));
    expect(p.skills[0]?.steps.map((s) => s.kind)).toEqual(['review']);
    expect(p.skills[0]?.skipped.map((s) => s.reason)).toEqual(['no-test-set', 'no-test-set', 'no-test-set']);
  });

  it('reports cost as unknown, never zero, without a reference model or price', () => {
    const p = plan(input(`${SKILLS}level: 3`, { operator: { ...operator, pricing: {} } }));
    expect(p.totals.cost_usd).toBeNull();
    expect(formatPlan(p)).toContain('estimated cost unknown');
    const none = plan(input(`${SKILLS}level: 3`, { operator: { ...operator, reference_model: null } }));
    expect(none.totals.runs).toBe(0);
    expect(none.skills[0]?.skipped.map((s) => s.reason)).toEqual(['no-model', 'no-model', 'no-model']);
  });

  it('flags a plan over either cap', () => {
    const p = plan(input(`${SKILLS}level: 4\nbudget: { max_runs: 50, max_cost_usd: 1 }`));
    expect(p.over_budget).toEqual(['max_runs', 'max_cost_usd']);
    expect(formatPlan(p)).toContain('results are marked budget_reached');
  });

  it('sums several skills against one budget', () => {
    const two = `skills:\n  - { path: a, category: write-spec }\n  - { path: b, category: write-spec }\nlevel: 3`;
    const p = plan(input(two, { skills: [skill({ path: 'a' }), skill({ path: 'b' })] }));
    expect(p.totals.runs).toBe(2 * 91);
    expect(p.over_budget).toEqual(['max_runs', 'max_cost_usd']);
  });
});

describe('BudgetTracker', () => {
  it('stops at max_runs and stays stopped', () => {
    const b = new BudgetTracker({ max_runs: 2, max_cost_usd: 100 });
    expect([b.tryStart(1), b.tryStart(1), b.tryStart(1), b.tryStart(0)]).toEqual([true, true, false, false]);
    expect(b.state).toEqual({ runs: 2, spent_usd: 0, budget_reached: true });
  });

  it('counts runs in flight against the cost cap, then what they actually cost', () => {
    const b = new BudgetTracker({ max_runs: 100, max_cost_usd: 1 });
    expect(b.tryStart(0.4)).toBe(true);
    expect(b.tryStart(0.4)).toBe(true);
    expect(b.tryStart(0.4)).toBe(false);
    expect(b.budgetReached).toBe(true);
    const c = new BudgetTracker({ max_runs: 100, max_cost_usd: 1 });
    c.tryStart(0.4);
    c.finish(0.4, 0.1);
    expect(c.tryStart(0.8)).toBe(true);
    expect(c.state.spent_usd).toBe(0.1);
  });

  it('counts a run of unknown cost only against max_runs', () => {
    const b = new BudgetTracker({ max_runs: 1, max_cost_usd: 0.01 });
    expect(b.tryStart(null)).toBe(true);
    expect(b.tryStart(null)).toBe(false);
  });
});

describe('operator.yaml', () => {
  it('parses the repo’s own file', async () => {
    const op = await loadOperator();
    expect(op.workflow_version).toBe(1);
    expect(op.baseline).toEqual({ min_runs: 10, max_age_days: 30 });
  });

  it.each([
    ['version: 2', 'expected version: 1'],
    ['version: 1\nreference_model: ""\nadvice_models: []\npricing: {}', 'reference_model must be a model id or null'],
    ['version: 1\nreference_model: null\nadvice_models: [1]\npricing: {}', 'advice_models must be a list'],
  ])('rejects %j', (text, message) => {
    expect(() => parseOperator(text)).toThrow(message);
  });
});
