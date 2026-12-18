import { QUICK_PROMPTS, TRIGGER_RUNS } from '@skill-lab/planner';
import type { Choice } from '@skill-lab/runner';

export { QUICK_PROMPTS, TRIGGER_RUNS };

/** Proposed G2 thresholds (spec §7.2, §9.1); a test set's `thresholds.yaml` overrides them. */
export const G2_THRESHOLDS = { recall: 0.8, precision: 0.9 } as const;

/** Of TRIGGER_RUNS runs per prompt, how many must invoke the skill for it to count as fired (spec §9.1). */
export const FIRE_MIN = 2;

export interface TriggerPrompt {
  id: string;
  text: string;
  /** True when a skill of this category should fire; false for near misses that belong elsewhere. */
  should: boolean;
}

/**
 * One trigger run. Only `ok` runs are scored; runs that failed for infrastructure reasons or stopped at the budget cap
 * are shown and left out (spec §9.3).
 */
export interface TriggerRunRecord {
  prompt: string;
  status: 'ok' | 'infra' | 'budget';
  choice?: Choice | undefined;
}

export type PromptOutcome = 'hit' | 'miss' | 'stolen' | 'correct' | 'incomplete';

/** What the first choice was, for the confusion matrix: the skill itself, a competitor by name, a tool, or nothing. */
export type ChoiceKey = 'self' | `skill:${string}` | 'action' | 'none';

export interface PromptResult {
  id: string;
  text: string;
  should: boolean;
  /** Scored runs. */
  runs: number;
  /** Runs where the skill under test was invoked. */
  fired: number;
  /** Runs left out of the score (infra or budget). */
  excluded: number;
  outcome: PromptOutcome;
  /** Fired in some runs but not all. */
  flaky: boolean;
  /** Counts of what was chosen across the scored runs. */
  choices: Partial<Record<ChoiceKey, number>>;
  /** On a miss: the competing skill chosen most often, if any. */
  instead?: string;
}

export interface TriggerScore {
  skill: string;
  /** `quick` is L2: single runs, shown as advice, never decides G2. */
  kind: 'full' | 'quick';
  prompts: PromptResult[];
  tp: number;
  fn: number;
  fp: number;
  tn: number;
  /** Null when there are no prompts on that side to divide by. */
  recall: number | null;
  precision: number | null;
  thresholds: { recall: number; precision: number };
  /** `incomplete` when a prompt has fewer scored runs than required; `advice` for the quick check. */
  status: 'pass' | 'fail' | 'incomplete' | 'advice';
  /** Run counts per row (should / should not) and choice. */
  confusion: { should: Partial<Record<ChoiceKey, number>>; should_not: Partial<Record<ChoiceKey, number>> };
}

export interface ScoreOptions {
  thresholds?: { recall: number; precision: number };
  /** Full L3 (default) or the L2 quick check. */
  kind?: 'full' | 'quick';
}

function keyOf(choice: Choice | undefined, skill: string): ChoiceKey {
  if (!choice || choice.kind === 'none') return 'none';
  if (choice.kind === 'action') return 'action';
  return choice.skill === skill ? 'self' : `skill:${choice.skill}`;
}

const add = (m: Partial<Record<ChoiceKey, number>>, k: ChoiceKey, n = 1) => {
  m[k] = (m[k] ?? 0) + n;
};

/**
 * Pools every scored run per prompt (spec §9.3) and decides whether the skill fired: in at least 2 of 3 runs, or the
 * same share of a larger pool. Full scores need 3 runs per prompt; the quick check needs one.
 */
export function scoreTrigger(
  skill: string,
  prompts: readonly TriggerPrompt[],
  runs: readonly TriggerRunRecord[],
  o: ScoreOptions = {},
): TriggerScore {
  const kind = o.kind ?? 'full';
  const thresholds = o.thresholds ?? { ...G2_THRESHOLDS };
  const needed = kind === 'full' ? TRIGGER_RUNS : 1;
  const used = kind === 'quick' ? prompts.slice(0, QUICK_PROMPTS) : prompts;
  const ids = new Set(used.map((p) => p.id));
  const byPrompt = new Map<string, TriggerRunRecord[]>();
  for (const r of runs) {
    if (!ids.has(r.prompt)) continue;
    byPrompt.set(r.prompt, [...(byPrompt.get(r.prompt) ?? []), r]);
  }

  const confusion: TriggerScore['confusion'] = { should: {}, should_not: {} };
  let tp = 0;
  let fn = 0;
  let fp = 0;
  let tn = 0;
  let incomplete = false;
  const results = used.map((p): PromptResult => {
    const all = byPrompt.get(p.id) ?? [];
    const scored = all.filter((r) => r.status === 'ok');
    const choices: PromptResult['choices'] = {};
    for (const r of scored) {
      const k = keyOf(r.choice, skill);
      add(choices, k);
      add(p.should ? confusion.should : confusion.should_not, k);
    }
    const fired = choices.self ?? 0;
    const base = {
      id: p.id,
      text: p.text,
      should: p.should,
      runs: scored.length,
      fired,
      excluded: all.length - scored.length,
      flaky: fired > 0 && fired < scored.length,
      choices,
    };
    if (scored.length < needed) {
      incomplete = true;
      return { ...base, outcome: 'incomplete' };
    }
    // At least FIRE_MIN of TRIGGER_RUNS, as a share, so pooled runs keep the same rule.
    const didFire = kind === 'quick' ? fired >= 1 : fired * TRIGGER_RUNS >= FIRE_MIN * scored.length;
    if (p.should && didFire) tp += 1;
    else if (p.should) fn += 1;
    else if (didFire) fp += 1;
    else tn += 1;
    const outcome: PromptOutcome = p.should ? (didFire ? 'hit' : 'miss') : didFire ? 'stolen' : 'correct';
    const instead =
      outcome === 'miss'
        ? Object.entries(choices)
            .filter(([k]) => k.startsWith('skill:'))
            .sort((a, b) => (b[1] ?? 0) - (a[1] ?? 0) || a[0].localeCompare(b[0]))[0]?.[0]
            .slice('skill:'.length)
        : undefined;
    return { ...base, outcome, ...(instead ? { instead } : {}) };
  });

  const recall = tp + fn ? tp / (tp + fn) : null;
  const precision = tp + fp ? tp / (tp + fp) : null;
  const passes =
    recall !== null && recall >= thresholds.recall && precision !== null && precision >= thresholds.precision;
  const status = kind === 'quick' ? 'advice' : incomplete ? 'incomplete' : passes ? 'pass' : 'fail';
  return { skill, kind, prompts: results, tp, fn, fp, tn, recall, precision, thresholds, status, confusion };
}

/** Two decimals, as the report shows them (0.8667 → "0.87"); "–" when undefined. */
export const formatRate = (r: number | null) => (r === null ? '–' : r.toFixed(2));
