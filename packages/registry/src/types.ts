/** Types for the files in registry/ (spec §12). The JSON Schemas in ./schemas are the source of truth. */

export type Verdict = 'Unsafe' | 'Invalid' | 'Validated' | 'Qualified' | 'Not qualified' | 'Inconclusive';

export interface Source {
  owner: string;
  repo: string;
  /** Branch or tag; the default branch when absent. */
  ref?: string;
  /** One skill folder or plugin; the whole repo when absent. */
  path?: string;
  /** YYYY-MM-DD */
  added: string;
  issue?: number;
  opted_in_benchmark?: boolean;
}

export interface SourcesFile {
  version: 1;
  sources: Source[];
}

export interface Review {
  hash: string;
  kind: 'safety' | 'disputed-verdict';
  rule?: string;
  decision: 'cleared' | 'upheld';
  reviewer: string;
  date: string;
  pr?: number;
  reason: string;
}

export interface ReviewsFile {
  version: 1;
  reviews: Review[];
}

export interface RecordLocation {
  file: string;
  line?: number;
}

export interface RecordFinding {
  rule: string;
  severity: 'error' | 'warning' | 'info';
  message: string;
  location: RecordLocation;
  excerpt?: string;
}

export interface RecordFix {
  rule: string;
  problem: string;
  where: RecordLocation;
  evidence: string;
  impact: string;
  suggestion: string;
  confidence: 'mechanical' | 'likely' | 'idea';
  source: 'L0' | 'L1' | 'L2' | 'L3' | 'L4';
}

export interface SeenAt {
  owner: string;
  repo: string;
  /** Full commit sha the skill was read at. */
  sha: string;
  /** Skill folder inside the repo. */
  path: string;
  first_seen: string;
  last_seen: string;
}

export interface SkillRecord {
  version: 1;
  hash: string;
  name: string;
  description: string;
  category?: string;
  license?: string;
  size: { lines: number; tokens: number; files: number };
  locations: SeenAt[];
  g0: { status: 'pass' | 'review' | 'unsafe'; cleared_by?: string };
  g1: { passed: boolean; errors: number; warnings: number; infos: number };
  findings: RecordFinding[];
  fixes: RecordFix[];
  patch?: string;
  verdict: Verdict;
  checked_at: string;
}

export interface IndexEntry {
  hash: string;
  name: string;
  description: string;
  category?: string;
  license?: string;
  model?: string;
  verdict: Verdict;
  /** owner/repo of every place the skill was seen. */
  repos: string[];
  errors: number;
  warnings: number;
  fixes: number;
  checked_at: string;
}

export interface IndexFile {
  version: 1;
  generated_at: string;
  skills: IndexEntry[];
}
