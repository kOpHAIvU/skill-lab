import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { parse, stringify } from 'yaml';
import { check } from './schema.js';
import type { SchemaName } from './schema.js';
import type { BaselineFile, IndexFile, PoolFile, ReviewsFile, RunsFile, SkillRecord, SourcesFile } from './types.js';

/** Model ids can hold characters that are awkward in paths; `/`, `:` and backslashes become `_`. */
const modelDir = (model: string) => model.replace(/[/:\\]/g, '_');

/** Paths inside the registry folder (spec §12). */
export const paths = {
  sources: 'sources.yaml',
  reviews: 'reviews.yaml',
  index: 'index.json',
  skill: (hash: string) => `skills/${hash}.json`,
  runs: (owner: string, repo: string) => `runs/${owner}/${repo}.json`,
  pool: (hash: string, model: string, testSet: string) =>
    `results/${hash}/${modelDir(model)}/${testSet}.json`,
  baseline: (model: string, testSet: string, benchCase: string) =>
    `baselines/${modelDir(model)}/${testSet}/${benchCase}.json`,
} as const;

export class RegistryError extends Error {
  constructor(
    readonly file: string,
    readonly problems: string[],
  ) {
    super(`${file} does not match its schema:\n  ${problems.join('\n  ')}`);
  }
}

async function load<K extends SchemaName>(file: string, name: K, yaml: boolean) {
  const text = await readFile(file, 'utf8');
  const result = check(name, yaml ? parse(text) : JSON.parse(text));
  if (!result.ok) throw new RegistryError(file, result.errors);
  return result.value;
}

async function save(file: string, name: SchemaName, value: unknown, yaml: boolean): Promise<void> {
  const result = check(name, value);
  if (!result.ok) throw new RegistryError(file, result.errors);
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, yaml ? stringify(value, { lineWidth: 0 }) : `${JSON.stringify(value, null, 2)}\n`);
}

export const readSources = (root: string): Promise<SourcesFile> => load(join(root, paths.sources), 'sources', true);
export const readReviews = (root: string): Promise<ReviewsFile> => load(join(root, paths.reviews), 'reviews', true);
export const readIndex = (root: string): Promise<IndexFile> => load(join(root, paths.index), 'index', false);
export const readSkill = (root: string, hash: string): Promise<SkillRecord> =>
  load(join(root, paths.skill(hash)), 'skill', false);

export const writeSources = (root: string, v: SourcesFile) => save(join(root, paths.sources), 'sources', v, true);
export const writeIndex = (root: string, v: IndexFile) => save(join(root, paths.index), 'index', v, false);
export const writeSkill = (root: string, v: SkillRecord) => save(join(root, paths.skill(v.hash)), 'skill', v, false);

export async function readRuns(root: string, owner: string, repo: string): Promise<RunsFile> {
  try {
    return await load(join(root, paths.runs(owner, repo)), 'runs', false);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return { version: 1, owner, repo, runs: [] };
    throw e;
  }
}
export const writeRuns = (root: string, v: RunsFile) => save(join(root, paths.runs(v.owner, v.repo)), 'runs', v, false);

export async function readPool(root: string, hash: string, model: string, testSet: string): Promise<PoolFile | null> {
  try {
    return await load(join(root, paths.pool(hash, model, testSet)), 'pool', false);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw e;
  }
}
export const writePool = (root: string, v: PoolFile) =>
  save(join(root, paths.pool(v.hash, v.model, v.test_set)), 'pool', v, false);

export async function readBaseline(
  root: string,
  model: string,
  testSet: string,
  benchCase: string,
): Promise<BaselineFile | null> {
  try {
    return await load(join(root, paths.baseline(model, testSet, benchCase)), 'baseline', false);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw e;
  }
}
export const writeBaseline = (root: string, v: BaselineFile) =>
  save(join(root, paths.baseline(v.model, v.test_set, v.case)), 'baseline', v, false);

/** Every baseline file for one model, by test set and case. */
export async function readBaselines(root: string, model: string): Promise<BaselineFile[]> {
  const dir = join(root, 'baselines', modelDir(model));
  let files: string[];
  try {
    files = (await readdir(dir, { recursive: true })).filter((f) => f.endsWith('.json'));
  } catch {
    return [];
  }
  return Promise.all(files.sort().map((f) => load(join(dir, f), 'baseline', false)));
}

/** Every stored skill record. */
export async function readAllSkills(root: string): Promise<SkillRecord[]> {
  let names: string[];
  try {
    names = await readdir(join(root, 'skills'));
  } catch {
    return [];
  }
  const hashes = names.filter((n) => /^[0-9a-f]{64}\.json$/.test(n)).map((n) => n.slice(0, -5));
  return Promise.all(hashes.sort().map((h) => readSkill(root, h)));
}

/**
 * Checks every file in the registry against its schema, and that each skill file is named after its hash.
 * Returns one line per problem; empty when all is well.
 */
export async function checkRegistry(root: string): Promise<string[]> {
  const problems: string[] = [];
  const attempt = async (fn: () => Promise<unknown>) => {
    try {
      await fn();
    } catch (e) {
      problems.push(e instanceof RegistryError ? e.message : `${(e as Error).message}`);
    }
  };
  await attempt(() => readSources(root));
  await attempt(() => readReviews(root));
  await attempt(() => readIndex(root));
  for (const [dir, name] of [
    ['runs', 'runs'],
    ['results', 'pool'],
    ['baselines', 'baseline'],
  ] as const) {
    let files: string[] = [];
    try {
      files = (await readdir(join(root, dir), { recursive: true })).filter((f) => f.endsWith('.json'));
    } catch {
      // Nothing ingested yet.
    }
    for (const f of files.sort()) await attempt(() => load(join(root, dir, f), name, false));
  }
  let names: string[] = [];
  try {
    names = await readdir(join(root, 'skills'));
  } catch {
    // No skills yet.
  }
  for (const n of names.sort()) {
    if (n === '.gitkeep') continue;
    if (!/^[0-9a-f]{64}\.json$/.test(n)) {
      problems.push(`skills/${n}: not named <sha256>.json`);
      continue;
    }
    await attempt(async () => {
      const r = await readSkill(root, n.slice(0, -5));
      if (`${r.hash}.json` !== n) problems.push(`skills/${n}: hash inside is ${r.hash}`);
    });
  }
  return problems;
}
