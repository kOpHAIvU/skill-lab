import { Ajv2020 } from 'ajv/dist/2020.js';
import type { ErrorObject } from 'ajv';
import { parse } from 'yaml';
import schema from './schemas/config.schema.json' with { type: 'json' };

export type Goal = 'trigger' | 'quality' | 'cost';
export type Level = 0 | 1 | 2 | 3 | 4;

/** `.skill-lab.yml` with defaults filled in (spec §6.1). */
export interface Config {
  skills: { path: string; category?: string }[];
  goals: Goal[];
  level: Level;
  models: { trigger?: string };
  budget: { max_runs: number; max_cost_usd: number };
  /** L4: a subset of the category's cases; undefined means all of them. */
  cases?: string[];
  runs_per_case: number;
}

/** Defaults are the spec's example: enough for L3 on one skill, a hard stop well before a surprise bill. */
export const DEFAULTS = {
  goals: ['trigger', 'quality'] as Goal[],
  level: 0 as Level,
  budget: { max_runs: 120, max_cost_usd: 5 },
  runs_per_case: 5,
};

export class ConfigError extends Error {
  constructor(readonly problems: string[]) {
    super(`.skill-lab.yml is not valid:\n${problems.map((p) => `  - ${p}`).join('\n')}`);
    this.name = 'ConfigError';
  }
}

const validate = new Ajv2020({ allErrors: true, strict: true }).compile(schema);

function describe(e: ErrorObject): string {
  const at = e.instancePath ? e.instancePath.slice(1).replace(/\//g, '.') : 'the file';
  if (e.keyword === 'additionalProperties') {
    return `${at}: unknown key \`${(e.params as { additionalProperty: string }).additionalProperty}\``;
  }
  if (e.keyword === 'enum')
    return `${at}: must be one of ${(e.params as { allowedValues: unknown[] }).allowedValues.join(', ')}`;
  if (e.keyword === 'pattern' && at.endsWith('.path')) return `${at}: must be a path inside the repo, without ..`;
  return `${at}: ${e.message ?? 'is not valid'}`;
}

/** Parses and checks `.skill-lab.yml`; throws ConfigError with every problem found. */
export function parseConfig(text: string): Config {
  let data: unknown;
  try {
    data = parse(text, { maxAliasCount: 0 });
  } catch (e) {
    throw new ConfigError([`YAML does not parse: ${(e as Error).message.split('\n')[0]}`]);
  }
  if (!validate(data)) throw new ConfigError((validate.errors ?? []).map(describe));
  const raw = data as Partial<Config> & Pick<Config, 'skills'>;
  return {
    skills: raw.skills,
    goals: raw.goals ?? DEFAULTS.goals,
    level: (raw.level ?? DEFAULTS.level) as Level,
    models: raw.models ?? {},
    budget: { ...DEFAULTS.budget, ...raw.budget },
    ...(raw.cases ? { cases: raw.cases } : {}),
    runs_per_case: raw.runs_per_case ?? DEFAULTS.runs_per_case,
  };
}
