/** Shapes of the files in registry/ (spec §12), with readers, writers and schema checks. */
export * from './files.js';
export * from './record.js';
export * from './submit.js';
export * from './urls.js';
export * from './validate.js';
export { check, schemas } from './schema.js';
export type { CheckResult, SchemaName } from './schema.js';
export type * from './types.js';
export * from './verdict.js';
