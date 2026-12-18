import { readFile } from 'node:fs/promises';
import { parse } from 'yaml';
import type { Operator, TokenEstimate } from './operator.js';

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const num = (v: unknown, at: string): number => {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < 0)
    throw new Error(`operator.yaml: ${at} must be a number ≥ 0`);
  return v;
};
const est = (v: unknown, at: string): TokenEstimate => {
  if (!isObj(v)) throw new Error(`operator.yaml: ${at} must have input and output`);
  return { input: num(v['input'], `${at}.input`), output: num(v['output'], `${at}.output`) };
};

/** Parses operator.yaml. Strict: a typo here would silently change every author's plan. */
export function parseOperator(text: string): Operator {
  const d: unknown = parse(text, { maxAliasCount: 0 });
  if (!isObj(d) || d['version'] !== 1) throw new Error('operator.yaml: expected version: 1');
  const ref = d['reference_model'];
  if (ref !== null && (typeof ref !== 'string' || !ref))
    throw new Error('operator.yaml: reference_model must be a model id or null');
  const advice = d['advice_models'];
  if (!Array.isArray(advice) || !advice.every((m) => typeof m === 'string')) {
    throw new Error('operator.yaml: advice_models must be a list of model ids');
  }
  const pricing = d['pricing'];
  if (!isObj(pricing)) throw new Error('operator.yaml: pricing must be a map of model id to prices');
  const e = d['estimates'];
  const b = d['baseline'];
  if (!isObj(e) || !isObj(b)) throw new Error('operator.yaml: estimates and baseline are required');
  const accepted = d['accepted_workflows'] ?? [];
  if (!Array.isArray(accepted) || !accepted.every((x) => typeof x === 'string' && /^[0-9a-f]{40}$/.test(x))) {
    throw new Error('operator.yaml: accepted_workflows must be a list of full commit hashes');
  }
  return {
    accepted_workflows: accepted as string[],
    reference_model: ref,
    advice_models: advice as string[],
    workflow_version: num(d['workflow_version'], 'workflow_version'),
    pricing: Object.fromEntries(Object.entries(pricing).map(([m, p]) => [m, est(p, `pricing.${m}`)])),
    estimates: {
      review: est(e['review'], 'estimates.review'),
      trigger_run: est(e['trigger_run'], 'estimates.trigger_run'),
      benchmark_run: est(e['benchmark_run'], 'estimates.benchmark_run'),
    },
    baseline: {
      min_runs: num(b['min_runs'], 'baseline.min_runs'),
      max_age_days: num(b['max_age_days'], 'baseline.max_age_days'),
    },
  };
}

/** The repo's own operator.yaml, next to this package's checkout. */
export const OPERATOR_FILE = new URL('../../../operator.yaml', import.meta.url);

export async function loadOperator(file: URL | string = OPERATOR_FILE): Promise<Operator> {
  return parseOperator(await readFile(file, 'utf8'));
}
