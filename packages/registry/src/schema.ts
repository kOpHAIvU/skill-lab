import { Ajv2020 } from 'ajv/dist/2020.js';
import type { ErrorObject, ValidateFunction } from 'ajv';
import addFormatsModule from 'ajv-formats';
import baselineSchema from './schemas/baseline.schema.json' with { type: 'json' };
import indexSchema from './schemas/index.schema.json' with { type: 'json' };
import poolSchema from './schemas/pool.schema.json' with { type: 'json' };
import runsSchema from './schemas/runs.schema.json' with { type: 'json' };
import reviewsSchema from './schemas/reviews.schema.json' with { type: 'json' };
import skillSchema from './schemas/skill.schema.json' with { type: 'json' };
import sourcesSchema from './schemas/source.schema.json' with { type: 'json' };
import type { BaselineFile, IndexFile, PoolFile, ReviewsFile, RunsFile, SkillRecord, SourcesFile } from './types.js';

// ajv-formats is CommonJS; its default export arrives wrapped under some loaders.
const addFormats = ((addFormatsModule as unknown as { default?: unknown }).default ?? addFormatsModule) as (
  ajv: Ajv2020,
) => Ajv2020;

const ajv = new Ajv2020({ allErrors: true, strict: true, allowUnionTypes: true });
addFormats(ajv);

export const schemas = {
  sources: sourcesSchema,
  reviews: reviewsSchema,
  skill: skillSchema,
  index: indexSchema,
  runs: runsSchema,
  pool: poolSchema,
  baseline: baselineSchema,
} as const;

export type SchemaName = keyof typeof schemas;

const compiled: { [K in SchemaName]: ValidateFunction } = {
  sources: ajv.compile(sourcesSchema),
  reviews: ajv.compile(reviewsSchema),
  skill: ajv.compile(skillSchema),
  index: ajv.compile(indexSchema),
  runs: ajv.compile(runsSchema),
  pool: ajv.compile(poolSchema),
  baseline: ajv.compile(baselineSchema),
};

interface Shapes {
  sources: SourcesFile;
  reviews: ReviewsFile;
  skill: SkillRecord;
  index: IndexFile;
  runs: RunsFile;
  pool: PoolFile;
  baseline: BaselineFile;
}

export type CheckResult<T> = { ok: true; value: T } | { ok: false; errors: string[] };

function describe(errors: ErrorObject[] | null | undefined): string[] {
  return (errors ?? []).map((e) => `${e.instancePath || '/'} ${e.message ?? 'is invalid'}`.trim());
}

/** Checks a parsed file against its schema. */
export function check<K extends SchemaName>(name: K, value: unknown): CheckResult<Shapes[K]> {
  const validate = compiled[name];
  return validate(value) ? { ok: true, value: value as Shapes[K] } : { ok: false, errors: describe(validate.errors) };
}
