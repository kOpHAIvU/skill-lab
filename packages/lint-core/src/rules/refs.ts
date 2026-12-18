import { refsOf } from '../refs.js';
import type { RefStatus } from '../refs.js';
import type { Rule, Severity } from '../types.js';

function refsRule(
  status: Exclude<RefStatus, 'ok'>,
  severity: Severity,
  describe: (raw: string, note?: string) => string,
): Rule {
  return {
    id: `refs/${status}`,
    severity,
    check: (skill, repo) =>
      refsOf(skill, repo)
        .filter((r) => r.status === status)
        .map((r) => ({
          message: describe(r.raw, r.note) + (r.suggestion ? ` Did you mean \`${r.suggestion}\`?` : ''),
          location: { file: r.file, line: r.line },
          data: { kind: r.kind, target: r.raw, ...(r.suggestion ? { suggestion: r.suggestion } : {}) },
        })),
  };
}

export const brokenLink = refsRule('broken-link', 'error', (raw, note) =>
  note === 'Points outside the repo.'
    ? `Link \`${raw}\` points outside the repo.`
    : `Link \`${raw}\` goes to a file that does not exist.`,
);
export const missingPath = refsRule('missing-path', 'warning', (raw, note) => `\`${raw}\`: ${note ?? 'not found.'}`);
export const missingScript = refsRule('missing-script', 'error', (raw, note) => `\`${raw}\`: ${note ?? 'not found.'}`);
export const missingSkill = refsRule('missing-skill', 'warning', (raw, note) => `\`${raw}\`: ${note ?? 'not found.'}`);
export const unverifiable = refsRule('unverifiable', 'info', (raw, note) =>
  `\`${raw}\` cannot be checked: ${note ?? ''}`.trim(),
);
