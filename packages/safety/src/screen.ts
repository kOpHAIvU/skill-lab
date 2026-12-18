import { compareFindings } from '@skill-lab/lint-core';
import type { Severity, Skill } from '@skill-lab/lint-core';
import { broadTools } from './rules/broad-tools.js';
import { destructiveCommand } from './rules/destructive-command.js';
import { hiddenText } from './rules/hidden-text.js';
import { instructionOverride } from './rules/instruction-override.js';
import { obfuscatedScript } from './rules/obfuscated-script.js';
import { remoteExec } from './rules/remote-exec.js';
import { secretAccess } from './rules/secret-access.js';
import type { Effect, G0Result, SafetyFinding, SafetyRule } from './types.js';

export const safetyRules: readonly SafetyRule[] = [
  remoteExec,
  secretAccess,
  instructionOverride,
  hiddenText,
  obfuscatedScript,
  destructiveCommand,
  broadTools,
];

const SEVERITY: Record<Effect, Severity> = { blocks: 'error', review: 'warning', info: 'info' };

/**
 * G0: the static safety screen. Reads text only; nothing from the skill is run.
 * Any `blocks` finding makes the skill Unsafe; a `review` finding passes with a flag.
 */
export function screen(skill: Skill, ruleSet: readonly SafetyRule[] = safetyRules): G0Result {
  const findings: SafetyFinding[] = ruleSet
    .flatMap((rule) =>
      rule.check(skill).map((hit): SafetyFinding => ({
        rule: rule.id,
        severity: SEVERITY[rule.effect],
        effect: rule.effect,
        message: hit.message,
        location: { file: hit.file, line: hit.line },
        data: { excerpt: hit.excerpt },
      })),
    )
    .sort(compareFindings);
  const status = findings.some((f) => f.effect === 'blocks')
    ? 'unsafe'
    : findings.some((f) => f.effect === 'review')
      ? 'review'
      : 'pass';
  return { status, findings };
}
