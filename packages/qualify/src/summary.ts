import { fixesFor, type Fix } from '@skill-lab/fixes';
import { lintSkill, type RepoContext } from '@skill-lab/lint-core';
import { formatPlan } from '@skill-lab/planner';
import { screen } from '@skill-lab/safety';
import { formatRate, scoreTrigger, triggerFixes, type TriggerScore } from '@skill-lab/scoring';
import type { BenchStepResult } from './bench.js';
import type { QualifyOutput, TriggerStepResult } from './qualify.js';

/** Fixes shown per skill in the job summary; results.json and the report keep them all. */
export const SUMMARY_FIXES = 15;

const CONFIDENCE_ORDER = { mechanical: 0, likely: 1, idea: 2 } as const;

const cell = (s: string) => s.replace(/\|/g, '\\|').replace(/\s+/g, ' ').trim();
const usd = (n: number | null) => (n === null ? 'unknown' : `$${n.toFixed(2)}`);

/** Scores a trigger step as ingest will, with the test set's thresholds. Runs stopped by the budget leave it incomplete. */
export function previewScore(out: QualifyOutput, skillPath: string, step: TriggerStepResult, kind: 'full' | 'quick') {
  const set = Object.values(out.sets).find((s) => s.id === step.test_set);
  const skill = out.skills[skillPath];
  if (!set || !skill) return undefined;
  return scoreTrigger(
    skill.folder,
    set.prompts,
    step.runs.map((r) => ({ prompt: r.prompt, status: r.status, choice: r.choice })),
    { thresholds: set.thresholds.g2, kind },
  );
}

function scoreLine(label: string, s: TriggerScore | undefined, step: TriggerStepResult): string {
  const done = `${step.runs.length} of ${step.planned_runs} runs`;
  if (!s) return `- **${label}:** ${done}.`;
  const infra = step.runs.filter((r) => r.status === 'infra').length;
  const rates = `recall ${formatRate(s.recall)}, precision ${formatRate(s.precision)}`;
  const verdict =
    s.status === 'advice'
      ? 'advice only'
      : s.status === 'incomplete'
        ? 'incomplete: some prompts have fewer than 3 scored runs'
        : `${s.status} (needs recall ≥ ${s.thresholds.recall}, precision ≥ ${s.thresholds.precision})`;
  return `- **${label}:** ${rates}, ${verdict}. ${done}${infra ? `, ${infra} failed and left out` : ''}.`;
}

/** The job summary (spec §10.2 step 10): plan, spend, and the fix list, as Markdown. */
/** L4 per case: passing runs per arm; G3 itself is scored by ingest over every pooled run (spec §9.3). */
export function benchLines(b: BenchStepResult): string[] {
  const rate = (runs: BenchStepResult['cases'][number]['runs'], arm: 'with' | 'without') => {
    const scored = runs.filter((r) => r.arm === arm && r.status === 'ok');
    return `${scored.filter((r) => r.passed).length}/${scored.length}`;
  };
  const out = [
    `- **L4 benchmark (${b.test_set}, ${b.model})${b.partial ? ', some cases only: G3 cannot pass' : ''}:** passing runs with and without the skill. G3 is scored when the results are published.`,
    '',
    '| Case | With skill | Without | Note |',
    '|---|---|---|---|',
  ];
  for (const c of b.cases) {
    const infra = c.runs.filter((r) => r.status === 'infra').length;
    const notes = [
      c.baseline_reused ? 'shared baseline' : '',
      c.stopped_at !== null ? `stopped early at ${c.stopped_at}` : '',
      infra ? `${infra} infra ${infra === 1 ? 'failure' : 'failures'} left out` : '',
    ].filter(Boolean);
    row(out, c.name, rate(c.runs, 'with'), c.baseline_reused ? '(pool)' : rate(c.runs, 'without'), notes.join('; '));
  }
  out.push('');
  return out;
}

const row = (out: string[], ...cells: string[]) => out.push(`| ${cells.map(cell).join(' | ')} |`);

export function summarize(out: QualifyOutput, repo: RepoContext = {}): string {
  const lines: string[] = ['# Skill Lab', ''];
  const r = out.results;
  if (!r) {
    lines.push('Dry run: this is the plan and its estimate. Nothing was sent to Claude.', '');
  } else {
    lines.push(
      `Spent ${r.spend.runs} of ${r.budget.max_runs} runs and ${usd(r.spend.cost_usd)} of ${usd(r.budget.max_cost_usd)}.` +
        (r.budget_reached ? ' **A budget cap was reached**: results are partial and give no verdict.' : ''),
      '',
      'Scores below are a preview. The report on the Skill Lab site is computed by `ingest` from every signed run.',
      '',
    );
  }
  lines.push(
    '<details><summary>Plan</summary>',
    '',
    '```text',
    formatPlan(out.plan).trimEnd(),
    '```',
    '',
    '</details>',
    '',
  );

  for (const sp of out.plan.skills) {
    const skill = out.skills[sp.path];
    const result = r?.skills.find((s) => s.path === sp.path);
    if (!skill) continue;
    lines.push(`## ${sp.path}${sp.category ? ` (${sp.category})` : ''}`, '');
    const g0 = screen(skill);
    const findings = [...g0.findings, ...lintSkill(skill, repo)];
    const fixes: Fix[] = [...fixesFor(skill, findings)];
    if (result) {
      lines.push(
        `- **G0** ${result.g0} · **G1** ${result.g1.passed ? 'pass' : 'fail'} (${result.g1.errors} errors, ${result.g1.warnings} warnings)`,
      );
      for (const x of result.refused) lines.push(`- **L${x.level} refused:** ${x.reason}`);
      if (result.review) {
        lines.push(
          result.review.status === 'done'
            ? `- **L1 review:** ${result.review.fixes?.length ?? 0} suggestions from Claude (advice only), ${usd(result.review.cost_usd)}.`
            : `- **L1 review failed:** ${cell(result.review.error ?? '')}`,
        );
        fixes.push(...(result.review.fixes ?? []));
      }
      const where = { file: `${skill.dir}/SKILL.md`, line: skill.frontmatter.keyLines['description'] ?? 1 };
      for (const [label, step, kind] of [
        ['L2 quick check', result.quick_trigger, 'quick'],
        ['L3 trigger (G2)', result.trigger, 'full'],
      ] as const) {
        if (!step) continue;
        const score = previewScore(out, sp.path, step, kind);
        lines.push(scoreLine(label, score, step));
        // Quick-check fixes only when L3 did not run: L3 covers the same prompts with more runs.
        if (score && (kind === 'full' || !result.trigger)) fixes.push(...triggerFixes(score, where));
      }
      if (result.benchmark) lines.push(...benchLines(result.benchmark));
    }
    for (const s of sp.skipped) lines.push(`- L${s.level} skipped: ${s.detail}`);
    lines.push('');
    if (fixes.length) {
      const sorted = fixes
        .map((f, i) => ({ f, i }))
        .sort((a, b) => CONFIDENCE_ORDER[a.f.confidence] - CONFIDENCE_ORDER[b.f.confidence] || a.i - b.i)
        .map(({ f }) => f);
      lines.push('| | Where | Problem | Fix | From |', '|---|---|---|---|---|');
      for (const f of sorted.slice(0, SUMMARY_FIXES)) {
        const at = `${f.where.file.startsWith(`${skill.dir}/`) ? f.where.file.slice(skill.dir.length + 1) : f.where.file}${f.where.line ? `:${f.where.line}` : ''}`;
        lines.push(`| ${f.confidence} | \`${at}\` | ${cell(f.problem)} | ${cell(f.suggestion)} | ${f.source} |`);
      }
      if (sorted.length > SUMMARY_FIXES) lines.push('', `And ${sorted.length - SUMMARY_FIXES} more in results.json.`);
      lines.push('');
    } else {
      lines.push('No fixes.', '');
    }
  }
  return `${lines.join('\n')}\n`;
}
