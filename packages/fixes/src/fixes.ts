import type { Finding, Skill } from '@skill-lab/lint-core';
import { suggest } from './suggest.js';
import type { Fix } from './types.js';

const where = (f: Finding) => (f.location.line ? `${f.location.file}:${f.location.line}` : f.location.file);

function impact(f: Finding): { text: string; rank: number } {
  if (f.rule.startsWith('safety/')) {
    if (f.severity === 'error') return { text: 'Blocks G0: the skill is Unsafe', rank: 0 };
    if (f.severity === 'warning') return { text: 'Needs a maintainer review before G0 clears', rank: 1 };
    return { text: 'Shown only', rank: 4 };
  }
  if (f.severity === 'error') return { text: 'Blocks G1', rank: 2 };
  if (f.severity === 'warning') return { text: 'Costs 1 of the 5 warnings G1 allows', rank: 3 };
  return { text: 'Shown only', rank: 4 };
}

/**
 * Turns L0 findings into fixes, most important first: anything blocking a gate, then warnings, then the rest.
 * Mechanical fixes carry exact line edits; the others are text for the author.
 */
export function fixesFor(skill: Skill, findings: readonly Finding[]): Fix[] {
  return findings
    .map((f, i) => {
      const draft = suggest(skill, f);
      const { text, rank } = impact(f);
      const fix: Fix = {
        rule: f.rule,
        problem: f.message,
        where: f.location,
        evidence: draft.evidence ?? `Lint: ${where(f)}`,
        impact: text,
        suggestion: draft.suggestion,
        confidence: draft.confidence,
        source: 'L0',
        ...(draft.edits ? { edits: draft.edits } : {}),
      };
      return { fix, rank, i };
    })
    .sort((a, b) => a.rank - b.rank || a.i - b.i)
    .map((x) => x.fix);
}
