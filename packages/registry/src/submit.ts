import { check } from './schema.js';
import type { Source, SourcesFile } from './types.js';

/** At most this many open submission issues per GitHub user, this one included (spec §15). */
export const MAX_OPEN_PER_USER = 3;

/** The heading the issue form gives the URL field; must match `.github/ISSUE_TEMPLATE/submit-skill.yml`. */
export const URL_HEADING = 'Skill URL';
export const BENCHMARK_HEADING = 'Benchmark';

/**
 * `https://github.com/<owner>/<repo>[/tree/<ref>/<path>]` and nothing else (spec §15). Refs with a slash are not
 * accepted, since the URL cannot say where the ref ends and the path starts.
 */
const URL_PATTERN =
  /^https:\/\/github\.com\/([A-Za-z0-9](?:[A-Za-z0-9-]{0,38}))\/([A-Za-z0-9._-]{1,100}?)(?:\.git)?(?:\/tree\/([A-Za-z0-9._-]{1,100})((?:\/[A-Za-z0-9._@-]+(?: [A-Za-z0-9._@-]+)*)*))?\/?$/;

export type ParsedUrl = Pick<Source, 'owner' | 'repo' | 'ref' | 'path'>;

/** Text under a `### Heading` of a rendered issue form, or undefined. */
export function formField(body: string, heading: string): string | undefined {
  const lines = body.replace(/\r\n?/g, '\n').split('\n');
  const start = lines.findIndex((l) => l.trim() === `### ${heading}`);
  if (start < 0) return undefined;
  const value: string[] = [];
  for (const line of lines.slice(start + 1)) {
    if (/^###\s/.test(line)) break;
    value.push(line);
  }
  const text = value.join('\n').trim();
  return text && text !== '_No response_' ? text : undefined;
}

export function parseSourceUrl(text: string): ParsedUrl | undefined {
  if (text.length > 500 || /[\r\n]/.test(text.trim())) return undefined;
  const m = URL_PATTERN.exec(text.trim());
  if (!m) return undefined;
  const [, owner, repo, ref, rawPath] = m;
  if (!owner || !repo || repo === '.' || repo === '..') return undefined;
  const path = rawPath?.replace(/^\//, '');
  if (path && path.split('/').some((seg) => seg === '.' || seg === '..')) return undefined;
  return { owner, repo, ...(ref ? { ref } : {}), ...(path ? { path } : {}) };
}

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** An existing source that already covers this one: the same folder, or the whole repo. */
export function covering(sources: readonly Source[], s: ParsedUrl): Source | undefined {
  return sources.find(
    (x) =>
      same(x.owner, s.owner) &&
      same(x.repo, s.repo) &&
      (x.path === undefined || x.path === s.path || (s.path !== undefined && s.path.startsWith(`${x.path}/`))),
  );
}

export type Decision =
  | { action: 'add'; source: Source; sources: SourcesFile; comment: string }
  | { action: 'duplicate'; comment: string }
  | { action: 'reject'; comment: string };

export interface SubmissionInput {
  /** Issue body as GitHub sends it. Untrusted. */
  body: string;
  issue: number;
  /** Open submission issues by the same user, this one included. */
  openByAuthor: number;
  sources: SourcesFile;
  /** YYYY-MM-DD */
  today: string;
}

const display = (s: ParsedUrl) =>
  `${s.owner}/${s.repo}${s.ref ? `@${s.ref}` : ''}${s.path ? `:${s.path}` : ''}`;

/** Decides what to do with a submission issue. Pure: the workflow does the writing, commenting and closing. */
export function decide(input: SubmissionInput): Decision {
  if (input.openByAuthor > MAX_OPEN_PER_USER) {
    return {
      action: 'reject',
      comment: `You have ${input.openByAuthor} open submissions; the limit is ${MAX_OPEN_PER_USER}. Please wait until earlier ones are closed, then submit again.`,
    };
  }
  const raw = formField(input.body, URL_HEADING);
  const parsed = raw === undefined ? undefined : parseSourceUrl(raw);
  if (!parsed) {
    return {
      action: 'reject',
      comment:
        'This does not look like a GitHub URL of the form `https://github.com/<owner>/<repo>` or `https://github.com/<owner>/<repo>/tree/<branch>/<path>`. Please open a new submission with one URL.',
    };
  }
  const existing = covering(input.sources.sources, parsed);
  if (existing) {
    return {
      action: 'duplicate',
      comment: `${display(parsed)} is already in the registry as ${display(existing)}${existing.issue ? ` (#${existing.issue})` : ''}. Closing as a duplicate.`,
    };
  }
  const benchmark = /- \[x\]/i.test(formField(input.body, BENCHMARK_HEADING) ?? '');
  const source: Source = {
    ...parsed,
    added: input.today,
    issue: input.issue,
    ...(benchmark ? { opted_in_benchmark: true } : {}),
  };
  const sources: SourcesFile = { version: 1, sources: [...input.sources.sources, source] };
  const result = check('sources', sources);
  if (!result.ok) {
    return { action: 'reject', comment: 'The URL could not be stored. Please check it and submit again.' };
  }
  return {
    action: 'add',
    source,
    sources,
    comment: `Added ${display(parsed)}. The static checks run next; this issue gets a link to the report when they finish.`,
  };
}
