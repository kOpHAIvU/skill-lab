import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { parse, stringify } from 'yaml';
import { check } from './schema.js';
import type { SchemaName } from './schema.js';
import type { IndexFile, ReviewsFile, SkillRecord, SourcesFile } from './types.js';

/** Paths inside the registry folder (spec §12). */
export const paths = {
  sources: 'sources.yaml',
  reviews: 'reviews.yaml',
  index: 'index.json',
  skill: (hash: string) => `skills/${hash}.json`,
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
