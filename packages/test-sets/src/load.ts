import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Ajv2020 } from 'ajv/dist/2020.js';
import type { ErrorObject, ValidateFunction } from 'ajv';
import { parse } from 'yaml';
import type { TestSetInfo } from '@skill-lab/planner';
import { CASE_DEFAULTS, caseProblems, type BenchCase } from '@skill-lab/runner';
import caseSchema from './schemas/case.schema.json' with { type: 'json' };
import competitionSchema from './schemas/competition.schema.json' with { type: 'json' };
import promptsSchema from './schemas/prompts.schema.json' with { type: 'json' };
import thresholdsSchema from './schemas/thresholds.schema.json' with { type: 'json' };

export interface SetPrompt {
  id: string;
  should: boolean;
  /** For a near miss: the competition skill it belongs to. */
  belongs?: string;
  text: string;
}

export interface CompetitionSkill {
  name: string;
  why: string;
}

export interface TestSet {
  category: string;
  version: number;
  /** `<category>@<version>`, as plans and results name it. */
  id: string;
  /** Folder of this version, absolute. */
  dir: string;
  sample_repo: { url: string; ref: string } | null;
  prompts: SetPrompt[];
  competition: CompetitionSkill[];
  thresholds: { g2: { recall: number; precision: number } };
  /** L4 benchmark cases from cases/*.yaml, by name; empty until the category has some. */
  cases: BenchCase[];
}

/** A file that does not parse or does not match its schema; every problem is listed. */
export class TestSetError extends Error {
  constructor(readonly problems: string[]) {
    super(problems.join('\n'));
    this.name = 'TestSetError';
  }
}

const ajv = new Ajv2020({ allErrors: true, strict: true });
const validators = {
  'prompts.yaml': ajv.compile(promptsSchema),
  'competition.yaml': ajv.compile(competitionSchema),
  'thresholds.yaml': ajv.compile(thresholdsSchema),
} satisfies Record<string, ValidateFunction>;

const describe = (file: string, e: ErrorObject) => `${file}${e.instancePath || ''}: ${e.message ?? 'is invalid'}`;

export const CATEGORY = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const VERSION_DIR = /^v([1-9][0-9]*)$/;

async function readYaml(dir: string, file: keyof typeof validators, label: string, problems: string[]) {
  let text: string;
  try {
    text = await readFile(join(dir, file), 'utf8');
  } catch {
    problems.push(`${label}/${file}: missing`);
    return undefined;
  }
  let value: unknown;
  try {
    value = parse(text);
  } catch (e) {
    problems.push(`${label}/${file}: not valid YAML: ${(e as Error).message.split('\n')[0]}`);
    return undefined;
  }
  const validate = validators[file];
  if (!validate(value)) {
    problems.push(...(validate.errors ?? []).map((e) => describe(`${label}/${file}`, e)));
    return undefined;
  }
  return value;
}

/** Reads one version folder, `test-sets/<category>/v<n>/`, and checks each file against its schema. */
export async function loadTestSet(root: string, category: string, version: number): Promise<TestSet> {
  const label = `${category}/v${version}`;
  const dir = join(root, category, `v${version}`);
  const problems: string[] = [];
  const prompts = (await readYaml(dir, 'prompts.yaml', label, problems)) as
    Pick<TestSet, 'sample_repo' | 'prompts'> | undefined;
  const competition = (await readYaml(dir, 'competition.yaml', label, problems)) as
    { skills: CompetitionSkill[] } | undefined;
  const thresholds = (await readYaml(dir, 'thresholds.yaml', label, problems)) as TestSet['thresholds'] | undefined;
  const cases = await loadCases(dir, label, problems);
  if (!prompts || !competition || !thresholds || problems.length) throw new TestSetError(problems);
  return {
    category,
    version,
    id: `${category}@${version}`,
    dir,
    sample_repo: prompts.sample_repo,
    prompts: prompts.prompts,
    competition: competition.skills,
    thresholds,
    cases,
  };
}

const validateCase = ajv.compile(caseSchema);
const CASE_FILE = /^([a-z0-9]+(?:-[a-z0-9]+)*)\.ya?ml$/;

/** Reads and checks one case file; the file name must be `<name>.yaml`. Throws TestSetError with every problem. */
export async function loadCaseFile(path: string, label = path): Promise<BenchCase> {
  const problems: string[] = [];
  const file = path.split(/[\\/]/).pop() ?? path;
  const m = CASE_FILE.exec(file);
  if (!m) throw new TestSetError([`${label}: case files are named <name>.yaml in kebab-case`]);
  let value: unknown;
  try {
    value = parse(await readFile(path, 'utf8'));
  } catch (e) {
    throw new TestSetError([
      `${label}: ${(e as NodeJS.ErrnoException).code === 'ENOENT' ? 'missing' : `not valid YAML: ${(e as Error).message.split('\n')[0]}`}`,
    ]);
  }
  if (!validateCase(value)) throw new TestSetError((validateCase.errors ?? []).map((e) => describe(label, e)));
  const raw = value as Omit<BenchCase, 'setup' | 'runs' | 'timeout_seconds'> & Partial<BenchCase>;
  const c: BenchCase = {
    ...raw,
    setup: raw.setup ?? [],
    runs: raw.runs ?? CASE_DEFAULTS.runs,
    timeout_seconds: raw.timeout_seconds ?? CASE_DEFAULTS.timeout_seconds,
  };
  if (c.name !== m[1]) problems.push(`${label}: name is ${c.name}, file says ${m[1]}`);
  problems.push(...caseProblems(c).map((p) => `${label}: ${p}`));
  if (problems.length) throw new TestSetError(problems);
  return c;
}

/** cases/<name>.yaml of one test-set version; problems are collected, not thrown. */
async function loadCases(dir: string, label: string, problems: string[]): Promise<BenchCase[]> {
  let names: string[];
  try {
    names = (await readdir(join(dir, 'cases'))).filter((n) => !n.startsWith('.')).sort();
  } catch {
    return [];
  }
  const out: BenchCase[] = [];
  for (const file of names) {
    try {
      out.push(await loadCaseFile(join(dir, 'cases', file), `${label}/cases/${file}`));
    } catch (e) {
      if (!(e instanceof TestSetError)) throw e;
      problems.push(...e.problems);
    }
  }
  return out;
}

const subdirs = async (path: string) => {
  try {
    return (await readdir(path, { withFileTypes: true }))
      .filter((d) => d.isDirectory() && !d.name.startsWith('.'))
      .map((d) => d.name)
      .sort();
  } catch {
    return [];
  }
};

/** Every category with its version numbers, newest first. Folders that do not follow the layout are returned apart. */
export async function listTestSets(root: string): Promise<{ sets: Record<string, number[]>; stray: string[] }> {
  const sets: Record<string, number[]> = {};
  const stray: string[] = [];
  for (const category of await subdirs(root)) {
    if (!CATEGORY.test(category)) {
      stray.push(category);
      continue;
    }
    const versions: number[] = [];
    for (const v of await subdirs(join(root, category))) {
      const m = VERSION_DIR.exec(v);
      if (m?.[1]) versions.push(Number(m[1]));
      else stray.push(`${category}/${v}`);
    }
    sets[category] = versions.sort((a, b) => b - a);
  }
  return { sets, stray };
}

/** The current (newest) version of each category, as the planner needs it. */
export async function currentTestSets(root: string): Promise<Record<string, TestSetInfo>> {
  const { sets } = await listTestSets(root);
  const out: Record<string, TestSetInfo> = {};
  for (const [category, versions] of Object.entries(sets)) {
    const newest = versions[0];
    if (newest === undefined) continue;
    const set = await loadTestSet(root, category, newest);
    out[category] = { id: set.id, trigger_prompts: set.prompts.length, cases: set.cases.map((c) => c.name) };
  }
  return out;
}

/** test-sets/ next to packages/, for the CLI and checks run from a checkout. */
export const TEST_SETS_DIR = new URL('../../../test-sets', import.meta.url);
