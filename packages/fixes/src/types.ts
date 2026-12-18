import type { Location } from '@skill-lab/lint-core';

/** `mechanical` fixes are safe to apply as a patch; the others are text for the author (spec §11.1). */
export type Confidence = 'mechanical' | 'likely' | 'idea';

/** Which level produced the fix. */
export type Level = 'L0' | 'L1' | 'L2' | 'L3' | 'L4';

/** Replace one whole line. Line counts never change, so patches stay simple and exact. */
export interface LineEdit {
  /** Repo-relative path. */
  file: string;
  /** 1-based. */
  line: number;
  before: string;
  after: string;
}

export interface Fix {
  rule: string;
  problem: string;
  where: Location;
  evidence: string;
  impact: string;
  suggestion: string;
  confidence: Confidence;
  source: Level;
  /** Present only on mechanical fixes. */
  edits?: LineEdit[];
}
