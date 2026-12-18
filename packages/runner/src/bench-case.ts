/** One L4 benchmark case (spec §10.5), as test-sets/<category>/v<n>/cases/<name>.yaml holds it after defaults. */
export interface BenchCase {
  name: string;
  /** Sample repo for this case; the test set's when absent. */
  repo?: { url: string; ref: string } | undefined;
  setup: string[];
  prompt: string;
  checks: Check[];
  runs: number;
  timeout_seconds: number;
}

export type Check =
  | { type: 'command'; name?: string; run: string; expect_exit?: number; timeout_seconds?: number }
  | { type: 'file_exists'; name?: string; path: string }
  | {
      type: 'regex';
      name?: string;
      target: 'diff' | 'output' | 'file';
      path?: string;
      pattern: string;
      flags?: string;
      absent?: boolean;
    }
  | { type: 'llm'; name?: string; criteria: string };

export const CASE_DEFAULTS = { runs: 5, timeout_seconds: 900, command_timeout_seconds: 600 } as const;

/** A label for a check in results and summaries. */
export function checkLabel(c: Check): string {
  if (c.name) return c.name;
  switch (c.type) {
    case 'command':
      return `\`${c.run}\` exits ${c.expect_exit ?? 0}`;
    case 'file_exists':
      return `${c.path} exists`;
    case 'regex':
      return `${c.target === 'file' ? c.path : c.target} ${c.absent ? 'does not match' : 'matches'} /${c.pattern}/`;
    case 'llm':
      return c.criteria;
  }
}

/**
 * Problems a schema cannot see: a case needs at least one check that can pass a run (an `llm` check never does on its
 * own), regexes must compile, `file` regexes need a path, and paths stay inside the repo.
 */
export function caseProblems(c: BenchCase): string[] {
  const out: string[] = [];
  if (!c.checks.some((k) => k.type !== 'llm'))
    out.push('needs a command, file_exists or regex check: an llm check alone never passes a run');
  c.checks.forEach((k, i) => {
    const at = `checks/${i}`;
    if (k.type === 'regex') {
      try {
        new RegExp(k.pattern, k.flags ?? '');
      } catch (e) {
        out.push(`${at}: pattern does not compile: ${(e as Error).message}`);
      }
      if (k.target === 'file' && !k.path) out.push(`${at}: target file needs a path`);
      if (k.target !== 'file' && k.path) out.push(`${at}: path is only for target file`);
    }
    const path = k.type === 'file_exists' || k.type === 'regex' ? k.path : undefined;
    if (path !== undefined && !safeRelative(path)) out.push(`${at}: path must be relative and stay inside the repo`);
  });
  return out;
}

export const safeRelative = (p: string) =>
  !p.startsWith('/') && !p.includes('\\') && !p.split('/').some((s) => s === '..' || s === '');

/** Glob to RegExp over `/`-separated relative paths: `**` spans folders, `*` and `?` stay within one. */
export function globToRegExp(glob: string): RegExp {
  let re = '';
  for (let i = 0; i < glob.length; i++) {
    const ch = glob[i]!;
    if (ch === '*' && glob[i + 1] === '*') {
      i += 1;
      if (glob[i + 1] === '/') {
        i += 1;
        re += '(?:.*/)?';
      } else re += '.*';
    } else if (ch === '*') re += '[^/]*';
    else if (ch === '?') re += '[^/]';
    else re += ch.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp(`^${re}$`);
}
