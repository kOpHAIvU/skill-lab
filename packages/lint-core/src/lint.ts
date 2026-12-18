import { descriptionMissing, noWhen, overListingCap, overUploadCap, tooShort } from './rules/description.js';
import { frontmatterMissing, nameInvalid, nameMismatch, unknownKey } from './rules/frontmatter.js';
import { descriptionOverlap, identical } from './rules/dup.js';
import { noLicense } from './rules/meta.js';
import { brokenLink, missingPath, missingScript, missingSkill, unverifiable } from './rules/refs.js';
import { overCompactionBudget, tooLong } from './rules/size.js';
import type { Finding, RepoContext, Rule, Severity, Skill } from './types.js';

export const rules: readonly Rule[] = [
  frontmatterMissing,
  unknownKey,
  nameMismatch,
  nameInvalid,
  descriptionMissing,
  overListingCap,
  overUploadCap,
  tooShort,
  noWhen,
  tooLong,
  overCompactionBudget,
  brokenLink,
  missingPath,
  missingScript,
  missingSkill,
  unverifiable,
  noLicense,
  identical,
  descriptionOverlap,
];

const rank: Record<Severity, number> = { error: 0, warning: 1, info: 2 };

export function compareFindings(a: Finding, b: Finding): number {
  return (
    rank[a.severity] - rank[b.severity] ||
    a.location.file.localeCompare(b.location.file) ||
    (a.location.line ?? 0) - (b.location.line ?? 0) ||
    a.rule.localeCompare(b.rule)
  );
}

/** Runs every G1 rule on one skill. Reads text only; never executes anything from the skill. */
export function lintSkill(skill: Skill, repo: RepoContext = {}, ruleSet: readonly Rule[] = rules): Finding[] {
  return ruleSet
    .flatMap((rule) =>
      rule
        .check(skill, repo)
        .map((f) => ({ rule: rule.id, severity: rule.severity, ...f, location: { ...f.location } })),
    )
    .map((f) => (f.location.line === undefined ? { ...f, location: { file: f.location.file } } : f))
    .sort(compareFindings);
}

export interface GateResult {
  passed: boolean;
  errors: number;
  warnings: number;
  infos: number;
}

/** G1 passes with 0 errors and at most 5 warnings (spec §7.2). */
export const MAX_WARNINGS = 5;

export function g1(findings: readonly Finding[]): GateResult {
  const count = (s: Severity) => findings.filter((f) => f.severity === s).length;
  const errors = count('error');
  const warnings = count('warning');
  return { passed: errors === 0 && warnings <= MAX_WARNINGS, errors, warnings, infos: count('info') };
}
