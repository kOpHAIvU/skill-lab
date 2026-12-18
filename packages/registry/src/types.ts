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

export type RunState = 'seen' | 'ingested' | 'rejected' | 'no-results' | 'deleted';

/** One qualify.yml run seen in a source repo (registry/runs/<owner>/<repo>.json). */
export interface RunEntry {
  id: number;
  attempt: number;
  /** Commit of qualify.yml the run used, from the run's referenced workflows. */
  workflow_sha: string;
  head_sha?: string;
  created_at?: string;
  first_seen: string;
  last_seen: string;
  state: RunState;
  reason?: string;
  /** Skill hashes whose results came from this run. */
  hashes?: string[];
}

export interface RunsFile {
  version: 1;
  owner: string;
  repo: string;
  runs: RunEntry[];
}

export interface PooledRun {
  /** owner/repo the run came from. */
  source: string;
  run_id: number;
  attempt: number;
  prompt: string;
  status: 'ok' | 'infra';
  choice?: { kind: 'skill'; skill: string } | { kind: 'action'; tool: string } | { kind: 'none' };
  cost_usd?: number | null;
}

export interface PoolScore {
  status: 'pass' | 'fail' | 'incomplete' | 'advice';
  recall: number | null;
  precision: number | null;
  tp: number;
  fn: number;
  fp: number;
  tn: number;
  thresholds: { recall: number; precision: number };
  /** Prompt ids that fired on some runs only. */
  flaky: string[];
  /** Per-prompt results, in test-set order. */
  prompts?: PoolPrompt[];
}
export interface PoolPrompt {
  id: string;
  text: string;
  /** Should load the skill (true) or is a near miss (false). */
  should: boolean;
  /** Scored runs, and runs where the skill fired. */
  runs: number;
  fired: number;
  /** Runs left out (infrastructure failures). */
  excluded: number;
  outcome: 'hit' | 'miss' | 'stolen' | 'correct' | 'incomplete';
  /** The competing skill chosen most often instead, if any. */
  instead?: string;
}

/** Pooled trigger results for one skill version, model and test set (registry/results/<hash>/<model>/<set>.json). */
export interface PoolFile {
  version: 1;
  hash: string;
  /** Folder name, as Claude's Skill call names it. */
  skill: string;
  /** Skill folder in the first repo it was ingested from. */
  path: string;
  model: string;
  test_set: string;
  runs: PooledRun[];
  quick: PooledRun[];
  score: PoolScore;
  quick_score?: PoolScore;
  fixes: RecordFix[];
  /** Runs of this skill that were seen and later deleted (spec §9.3). */
  deleted_runs?: number;
  /** L4 runs of this skill version, both arms (spec §9.2). */
  bench_runs?: PooledBenchRun[];
  /** G3 result from bench_runs plus the shared baselines (spec §9.2). */
  bench_score?: PoolBenchScore;
  /** Two or more deleted runs: the result is shown as disputed until a maintainer reviews it. */
  disputed?: boolean;
  updated_at: string;
}

export interface PoolBenchArm {
  passed: number;
  runs: number;
}

export interface PoolBenchCase {
  name: string;
  with: PoolBenchArm;
  without: PoolBenchArm;
  /** "Without" runs taken from the shared baselines rather than this skill's own qualify runs. */
  baseline_runs: number;
  delta: number | null;
  fisher_p: number | null;
  worse: boolean;
  /** The smallest early-stop point any qualify run reached for this case. */
  stopped_at?: number;
}

export interface PoolBenchScore {
  status: 'helps' | 'cheaper' | 'fail' | 'inconclusive' | 'incomplete';
  reason: string;
  with: PoolBenchArm;
  without: PoolBenchArm;
  delta: number | null;
  delta_ci90: { low: number; high: number } | null;
  p: number | null;
  /** Mean cost and time with the skill / without. */
  cost_ratio: number | null;
  duration_ratio: number | null;
  cases: PoolBenchCase[];
  worse_cases: string[];
  runs_needed?: number;
  excluded: number;
}

export interface PooledBenchRun {
  source: string;
  run_id: number;
  attempt: number;
  case: string;
  arm: 'with' | 'without';
  status: 'ok' | 'infra';
  passed: boolean;
  cost_usd: number | null;
  duration_ms: number;
  /** With arm: the session invoked the skill under test. */
  skill_used?: boolean;
  /** Labels of the checks that failed. */
  failed_checks?: string[];
  /** The case stopped early at this many runs per arm in that qualify run. */
  stopped_at?: number;
}

export interface BaselineRun {
  source: string;
  run_id: number;
  attempt: number;
  workflow_version: number;
  created_at: string;
  status: 'ok' | 'infra';
  passed: boolean;
  cost_usd: number | null;
  duration_ms: number;
  /** Why the run is held for maintainer review; held runs are neither reused nor scored. */
  held?: string;
}

/** registry/baselines/<model>/<test-set>/<case>.json: shared "without skill" runs (spec §10.3). */
export interface BaselineFile {
  version: 1;
  model: string;
  test_set: string;
  case: string;
  runs: BaselineRun[];
  updated_at: string;
}
