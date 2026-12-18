import type { Plan, Step } from './plan.js';

const usd = (n: number | null) => (n === null ? 'unknown' : `$${n.toFixed(2)}`);
const k = (n: number) =>
  n >= 1_000_000
    ? `${(n / 1_000_000).toFixed(2)}M`
    : n >= 10_000
      ? `${Math.round(n / 1000)}k`
      : n.toLocaleString('en-US');

function describe(step: Step): string {
  switch (step.kind) {
    case 'review':
      return 'L1 review: 1 call';
    case 'quick-trigger':
      return `L2 quick trigger: ${step.prompts} prompts × 1 run`;
    case 'trigger':
      return `L3 trigger (${step.test_set}): ${step.prompts} prompts × ${step.runs_per_prompt} runs`;
    case 'benchmark': {
      const reused = step.cases.filter((c) => c.baseline_reused).length;
      return (
        `L4 benchmark (${step.test_set}): ${step.cases.length} cases, up to ${step.cases[0]?.with_runs ?? 0} runs per arm` +
        (reused ? `, shared baseline reused for ${reused}` : '')
      );
    }
  }
}

/** The plan as printed by `--dry-run` and at the top of the job summary (spec §6.2). */
export function formatPlan(plan: Plan): string {
  const out: string[] = [`Plan: level ${plan.level}, goals ${plan.goals.join(', ')}`, ''];
  for (const s of plan.skills) {
    out.push(`${s.path}${s.category ? ` (${s.category})` : ''}`);
    if (!s.steps.length && !s.skipped.length) out.push('  Level 0 only: no Claude calls.');
    for (const step of s.steps) {
      out.push(
        `  ${describe(step)} · ${step.model} · ${step.runs} ${step.runs === 1 ? 'run' : 'runs'} · ` +
          `~${k(step.tokens.input)} in / ${k(step.tokens.output)} out · ${usd(step.cost_usd)}`,
      );
    }
    for (const x of s.skipped) out.push(`  L${x.level} skipped: ${x.detail}`);
    for (const n of s.notes) out.push(`  Note: ${n}`);
    out.push('');
  }
  const t = plan.totals;
  out.push(
    `Total: ${t.runs} ${t.runs === 1 ? 'run' : 'runs'}, ~${k(t.tokens.input)} input and ${k(t.tokens.output)} output tokens, ` +
      `estimated cost ${usd(t.cost_usd)}.`,
    `Budget: at most ${plan.budget.max_runs} runs and $${plan.budget.max_cost_usd.toFixed(2)}.`,
  );
  if (t.cost_usd === null && t.runs) out.push('Cost is unknown because a model in the plan has no configured price.');
  if (plan.over_budget.length) {
    out.push(
      `Over budget (${plan.over_budget.join(', ')}): runs stop at the cap and the results are marked budget_reached, ` +
        'which never produces a verdict. Raise the budget, lower the level, or pick fewer cases.',
    );
  }
  return `${out.join('\n')}\n`;
}
