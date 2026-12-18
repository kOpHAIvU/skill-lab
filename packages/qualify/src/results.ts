import { Ajv2020 } from 'ajv/dist/2020.js';
import type { ErrorObject } from 'ajv';
import schema from './schemas/results.schema.json' with { type: 'json' };
import type { Results } from './qualify.js';

const ajv = new Ajv2020({ allErrors: true, strict: true });
// `format` is documentation here; created_at is written by toISOString.
ajv.addFormat('date-time', true);
const validate = ajv.compile<Results>(schema);

/** Problems with a results.json, empty when it matches the schema. ingest uses the same check. */
export function checkResults(value: unknown): string[] {
  if (validate(value)) return [];
  return (validate.errors ?? []).map(
    (e: ErrorObject) => `${e.instancePath || '(results)'} ${e.message ?? 'is invalid'}`,
  );
}
