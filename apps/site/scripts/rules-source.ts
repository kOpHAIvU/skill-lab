import { MAX_WARNINGS, rules } from '@skill-lab/lint-core';
import { safetyRules } from '@skill-lab/safety';

export function rulesData() {
  return {
    maxWarnings: MAX_WARNINGS,
    safety: safetyRules.map((r) => ({ id: r.id, effect: r.effect })),
    lint: [
      ...rules.map((r) => ({ id: r.id, severity: r.severity, daily: false })),
      // Added by the daily registry run, which has network access (packages/registry/src/urls.ts).
      { id: 'refs/dead-url', severity: 'warning' as const, daily: true },
    ],
  };
}
