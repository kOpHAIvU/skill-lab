import { readdir, readFile, stat } from 'node:fs/promises';
import { basename, join, relative } from 'node:path';
import { parse, stringify } from 'yaml';
import { CASE_DEFAULTS, caseProblems, safeRelative, type BenchCase, type Check } from '@skill-lab/runner';

/**
 * Imports `claude plugin eval` cases (evals/<case>/prompt.md + graders/*.md, or case.yaml) as Skill Lab L4 cases
 * (spec §10.5). Reads files as text only; never runs a scaffold script.
 *
 * What maps: the prompt, runs, timeout; regex graders on the final message (→ output) or one workspace file (→ file),
 * with `not_contains` (→ absent); file_exists graders that expect a file; llm graders (→ llm, rubric kept).
 * What does not: tool_used, tool_order and baseline graders, regex on the trace, file list or mock calls, `count:N`,
 * file_exists with `exists: false`, graders marked `arm: with-only`, weights (a Skill Lab run passes only when every
 * check passes), scaffold scripts, resumed transcripts (`history_file`), and per-case tools, model, env or system
 * prompt. Each is listed as a note; a case left with no check that can pass a run is not imported.
 */

export interface ImportedCase {
  /** Folder of the eval case, relative to the eval dir. */
  source: string;
  case: BenchCase;
  notes: string[];
}

export interface RejectedCase {
  source: string;
  reason: string;
  notes: string[];
}

export interface ImportResult {
  imported: ImportedCase[];
  rejected: RejectedCase[];
}

type Raw = Record<string, unknown>;

const FRONTMATTER = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/;

function splitFrontmatter(text: string): { meta: Raw; body: string } {
  const m = FRONTMATTER.exec(text);
  if (!m) return { meta: {}, body: text.trim() };
  const meta = parse(m[1]!) as unknown;
  if (meta !== null && (typeof meta !== 'object' || Array.isArray(meta))) throw new Error('frontmatter is not a map');
  return { meta: (meta ?? {}) as Raw, body: m[2]!.trim() };
}

const exists = (p: string) =>
  stat(p).then(
    () => true,
    () => false,
  );

/** Folders under `dir` that hold prompt.md or case.yaml, like `claude plugin eval` finds them; results/ and mocks/ skipped. */
export async function findEvalCases(dir: string): Promise<string[]> {
  const out: string[] = [];
  const walk = async (d: string): Promise<void> => {
    if ((await exists(join(d, 'prompt.md'))) || (await exists(join(d, 'case.yaml')))) {
      out.push(d);
      return;
    }
    const entries = await readdir(d, { withFileTypes: true }).catch(() => []);
    for (const e of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      if (!e.isDirectory() || e.name.startsWith('.') || e.name === 'results' || e.name === 'mocks') continue;
      await walk(join(d, e.name));
    }
  };
  await walk(dir);
  return out;
}

/** A Skill Lab case name from an eval case name: lowercase words joined by hyphens. */
export function caseName(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function mapGrader(g: Raw, label: string, notes: string[]): Check | null {
  const skip = (why: string) => {
    notes.push(`grader ${label}: ${why}; left out`);
    return null;
  };
  if (g['arm'] === 'with-only') return skip('marked with-only (an indicator, not scored)');
  if (g['weight'] !== undefined && g['weight'] !== 1)
    notes.push(`grader ${label}: weight ${String(g['weight'])} ignored (every check must pass)`);
  const name = label;
  switch (g['type']) {
    case 'regex': {
      const pattern = g['pattern'];
      if (typeof pattern !== 'string') return skip('regex without a pattern');
      const match = g['match'] ?? 'contains';
      if (match !== 'contains' && match !== 'not_contains') return skip(`match "${String(match)}" is not supported`);
      const flags = typeof g['flags'] === 'string' && g['flags'] ? { flags: g['flags'] } : {};
      const absent = match === 'not_contains' ? { absent: true } : {};
      const target = g['target'] ?? 'last_message';
      if (target === 'last_message') return { type: 'regex', name, target: 'output', pattern, ...flags, ...absent };
      if (typeof target === 'object' && target !== null && (target as Raw)['source'] === 'file') {
        const path = (target as Raw)['path'];
        if (typeof path !== 'string' || !safeRelative(path)) return skip('file target needs a relative path');
        return { type: 'regex', name, target: 'file', path, pattern, ...flags, ...absent };
      }
      return skip(`regex on ${typeof target === 'string' ? target : 'this target'} is not supported`);
    }
    case 'file_exists': {
      const path = g['path'];
      if (typeof path !== 'string' || !safeRelative(path)) return skip('needs a relative path');
      if (g['exists'] === false) return skip('exists: false is not supported');
      notes.push(`grader ${label}: Skill Lab counts any matching file, not only files created during the run`);
      return { type: 'file_exists', name, path };
    }
    case 'llm': {
      const criteria = g['criteria'];
      if (typeof criteria !== 'string' || !criteria.trim()) return skip('llm grader without criteria');
      if (g['focus'] !== undefined && g['focus'] !== 'last_message')
        notes.push(
          `grader ${label}: focus ${JSON.stringify(g['focus'])} dropped; the Skill Lab judge sees the diff and output`,
        );
      return { type: 'llm', name, criteria: criteria.trim() };
    }
    case 'tool_used':
    case 'tool_order':
    case 'baseline':
      return skip(`type ${g['type']} has no Skill Lab equivalent`);
    default:
      return skip(`unknown type ${JSON.stringify(g['type'])}`);
  }
}

const DROPPED = ['max_turns', 'allowed_tools', 'disallowed_tools', 'model', 'env', 'append_system_prompt', 'plugins'];

/** Reads one eval case folder. */
export async function importEvalCase(dir: string, evalDir: string): Promise<ImportedCase | RejectedCase> {
  const source = relative(evalDir, dir) || basename(dir);
  const notes: string[] = [];
  const reject = (reason: string): RejectedCase => ({ source, reason, notes });
  let yaml: Raw = {};
  let prompt: { meta: Raw; body: string } | null = null;
  try {
    const caseYaml = await readFile(join(dir, 'case.yaml'), 'utf8').catch(() => null);
    if (caseYaml !== null) yaml = (parse(caseYaml) ?? {}) as Raw;
    const promptMd = await readFile(join(dir, 'prompt.md'), 'utf8').catch(() => null);
    if (promptMd !== null) prompt = splitFrontmatter(promptMd);
  } catch (e) {
    return reject(`does not parse: ${(e as Error).message}`);
  }
  const execution = (yaml['execution'] ?? {}) as Raw;
  const context = (yaml['context'] ?? {}) as Raw;
  // prompt.md frontmatter wins over case.yaml, as in claude plugin eval.
  const field = (k: string) => prompt?.meta[k] ?? execution[k] ?? yaml[k];

  if (context['history_file']) return reject('resumes a transcript (history_file), which Skill Lab cases cannot');
  const text = prompt?.body || (typeof execution['prompt'] === 'string' ? execution['prompt'].trim() : '');
  if (!text) return reject('has no prompt');
  if (context['scaffold_script'])
    notes.push(
      `scaffold_script ${String(context['scaffold_script'])} not imported: turn it into setup commands by hand`,
    );
  if (context['add_dirs']) notes.push('add_dirs not imported');
  for (const k of DROPPED) if (field(k) !== undefined) notes.push(`${k} dropped`);

  const graders: { label: string; raw: Raw }[] = [];
  const listed = Array.isArray(yaml['graders']) ? (yaml['graders'] as Raw[]) : [];
  listed.forEach((g, i) => graders.push({ label: typeof g['name'] === 'string' ? g['name'] : `graders/${i}`, raw: g }));
  const files = await readdir(join(dir, 'graders')).catch(() => [] as string[]);
  for (const f of files.filter((n) => n.endsWith('.md')).sort()) {
    try {
      const { meta, body } = splitFrontmatter(await readFile(join(dir, 'graders', f), 'utf8'));
      graders.push({
        label: f.slice(0, -3),
        raw: { ...meta, ...(body && meta['criteria'] === undefined ? { criteria: body } : {}) },
      });
    } catch (e) {
      notes.push(`grader ${f}: does not parse (${(e as Error).message}); left out`);
    }
  }
  const checks = graders.flatMap((g) => mapGrader(g.raw, g.label, notes) ?? []);

  const nameField = field('name');
  const name = caseName(typeof nameField === 'string' ? nameField : basename(dir));
  if (!name) return reject('has no usable name');
  const runs = field('runs');
  const timeout = field('timeout_seconds');
  const out: BenchCase = {
    name,
    setup: [],
    prompt: text,
    checks,
    runs: typeof runs === 'number' && Number.isInteger(runs) && runs > 0 ? runs : CASE_DEFAULTS.runs,
    timeout_seconds:
      typeof timeout === 'number' && timeout > 0 ? Math.min(timeout, 3600) : CASE_DEFAULTS.timeout_seconds,
  };
  const problems = caseProblems(out);
  if (problems.length) return reject(problems.join('; '));
  return { source, case: out, notes };
}

/** Imports every case under an eval dir. Names that clash get a numeric suffix. */
export async function importEvalDir(evalDir: string): Promise<ImportResult> {
  const result: ImportResult = { imported: [], rejected: [] };
  const seen = new Set<string>();
  for (const dir of await findEvalCases(evalDir)) {
    const r = await importEvalCase(dir, evalDir);
    if ('reason' in r) {
      result.rejected.push(r);
      continue;
    }
    let name = r.case.name;
    for (let i = 2; seen.has(name); i++) name = `${r.case.name}-${i}`;
    seen.add(name);
    result.imported.push({ ...r, case: { ...r.case, name } });
  }
  return result;
}

/** The case file text: a header saying where it came from and what was left out, then the case. */
export function caseFileText(c: ImportedCase): string {
  const header = [
    `# Imported from claude plugin eval case ${c.source}. Review before adding it to a test set.`,
    ...c.notes.map((n) => `# - ${n}`),
  ];
  const { setup, ...rest } = c.case;
  return `${header.join('\n')}\n${stringify(setup.length ? c.case : rest, { lineWidth: 120 })}`;
}
