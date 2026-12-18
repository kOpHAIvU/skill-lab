import type { Finding, Skill } from '@skill-lab/lint-core';

/** What a safety finding does to the verdict (spec §8.2). */
export type Effect = 'blocks' | 'review' | 'info';

export interface SafetyFinding extends Finding {
  effect: Effect;
}

/** A match inside one file; the rule adds its id and effect. */
export interface Hit {
  file: string;
  line: number;
  message: string;
  /** The matched text, cut to 120 characters, for the report. */
  excerpt: string;
}

export interface SafetyRule {
  id: string;
  effect: Effect;
  check(skill: Skill): Hit[];
}

/** G0 result: `unsafe` stops the pipeline, `review` passes with a flag a maintainer clears. */
export type G0Status = 'pass' | 'review' | 'unsafe';

export interface G0Result {
  status: G0Status;
  findings: SafetyFinding[];
}
