import type { Finding, GateResult } from '@skill-lab/lint-core';
import type { Fix } from '@skill-lab/fixes';
import type { G0Status } from '@skill-lab/safety';

export interface SkillReport {
  dir: string;
  hash: string;
  /** Present for `check`; `lint` runs G1 only. */
  g0?: G0Status;
  g1: GateResult;
  findings: Finding[];
  fixes: Fix[];
}

export interface Report {
  command: 'lint' | 'check';
  level: number;
  skills: SkillReport[];
}

/** A gate failed for any skill: G0 Unsafe or G1 failed. `review` does not fail the run. */
export function failed(report: Report): boolean {
  return report.skills.some((s) => s.g0 === 'unsafe' || !s.g1.passed);
}

const plural = (n: number, word: string, many = `${word}s`) => `${n} ${n === 1 ? word : many}`;

function where(f: Finding, dir: string): string {
  const file = f.location.file.startsWith(`${dir}/`) ? f.location.file.slice(dir.length + 1) : f.location.file;
  return f.location.line ? `${file}:${f.location.line}` : file;
}

export function toText(report: Report): string {
  const out: string[] = [];
  for (const s of report.skills) {
    const g1 = `G1 ${s.g1.passed ? 'pass' : 'fail'} (${plural(s.g1.errors, 'error')}, ${plural(s.g1.warnings, 'warning')})`;
    const g0 = s.g0 ? `G0 ${s.g0} · ` : '';
    out.push(s.dir, `  ${g0}${g1}`);
    const width = Math.max(0, ...s.findings.map((f) => where(f, s.dir).length));
    for (const fix of s.fixes) {
      const f = s.findings.find((x) => x.rule === fix.rule && x.message === fix.problem && x.location === fix.where);
      const severity = f?.severity ?? 'info';
      const loc = f ? where(f, s.dir) : fix.where.file;
      out.push(`  ${severity.padEnd(7)} ${loc.padEnd(width)}  ${fix.rule}  ${fix.problem}`);
      out.push(
        `  ${' '.repeat(7)} ${' '.repeat(width)}  fix (${fix.confidence}): ${fix.suggestion.split('\n').join(' ')}`,
      );
    }
    out.push('');
  }
  const failing = report.skills.filter((s) => s.g0 === 'unsafe' || !s.g1.passed).length;
  const review = report.skills.filter((s) => s.g0 === 'review').length;
  const mechanical = report.skills.reduce((n, s) => n + s.fixes.filter((f) => f.confidence === 'mechanical').length, 0);
  out.push(
    `${plural(report.skills.length, 'skill')} checked: ${failing} failing${review ? `, ${review} need review` : ''}.` +
      (mechanical ? ` ${plural(mechanical, 'fix', 'fixes')} can be applied with --fix-patch.` : ''),
  );
  return `${out.join('\n')}\n`;
}

export function toJson(report: Report): string {
  return `${JSON.stringify({ version: 1, ...report }, null, 2)}\n`;
}

const SARIF_LEVEL = { error: 'error', warning: 'warning', info: 'note' } as const;

/** SARIF 2.1.0, for code-scanning annotations on pull requests. */
export function toSarif(report: Report): string {
  const findings = report.skills.flatMap((s) =>
    s.findings.map((f) => ({ f, fix: s.fixes.find((x) => x.where === f.location) })),
  );
  const ruleIds = [...new Set(findings.map(({ f }) => f.rule))].sort();
  const sarif = {
    $schema: 'https://json.schemastore.org/sarif-2.1.0.json',
    version: '2.1.0',
    runs: [
      {
        tool: {
          driver: {
            name: 'skill-lab',
            informationUri: 'https://github.com/kOpHAIvU/skill-lab',
            rules: ruleIds.map((id) => ({ id, shortDescription: { text: id } })),
          },
        },
        results: findings.map(({ f, fix }) => ({
          ruleId: f.rule,
          ruleIndex: ruleIds.indexOf(f.rule),
          level: SARIF_LEVEL[f.severity],
          message: { text: fix ? `${f.message}\nFix (${fix.confidence}): ${fix.suggestion}` : f.message },
          locations: [
            {
              physicalLocation: {
                artifactLocation: { uri: f.location.file },
                ...(f.location.line ? { region: { startLine: f.location.line } } : {}),
              },
            },
          ],
        })),
      },
    ],
  };
  return `${JSON.stringify(sarif, null, 2)}\n`;
}

/** Workflow-command escaping: https://docs.github.com/actions/reference/workflow-commands-for-github-actions */
const escData = (s: string) => s.replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
const escProp = (s: string) => escData(s).replace(/:/g, '%3A').replace(/,/g, '%2C');
const COMMAND = { error: 'error', warning: 'warning', info: 'notice' } as const;

/**
 * GitHub Actions workflow commands: one annotation per finding, on the file and line, with the suggested fix.
 * Works on any repo without code scanning or extra permissions; the last line is the plain-text summary.
 */
export function toGithub(report: Report): string {
  const out: string[] = [];
  for (const s of report.skills) {
    for (const f of s.findings) {
      const fix = s.fixes.find((x) => x.where === f.location);
      const props = [`file=${escProp(f.location.file)}`];
      if (f.location.line) props.push(`line=${f.location.line}`);
      props.push(`title=${escProp(`skill-lab ${f.rule}`)}`);
      const message = fix ? `${f.message}\nFix (${fix.confidence}): ${fix.suggestion}` : f.message;
      out.push(`::${COMMAND[f.severity]} ${props.join(',')}::${escData(message)}`);
    }
  }
  const summary = toText(report).trimEnd().split('\n').at(-1) ?? '';
  out.push(summary);
  return `${out.join('\n')}\n`;
}
