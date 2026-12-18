/**
 * Settings the operator chooses and the author cannot change (spec §6.1, §7.1): the reference model, the cheaper
 * models L2 may use, prices and per-run token estimates. Read from operator.yaml at the repo root.
 */
export interface TokenEstimate {
  input: number;
  output: number;
}

export interface Operator {
  /** The model verdicts are given for. Null until the operator chooses one (spec §19). */
  reference_model: string | null;
  /** Models an author may name in `models.trigger` for L2. */
  advice_models: string[];
  /** Version of qualify.yml's logic; baselines are only shared within one version. */
  workflow_version: number;
  /** USD per million tokens. A model without a price makes the cost estimate unknown, never zero. */
  pricing: Record<string, { input: number; output: number }>;
  /** Tokens per call or run, before the skill's own size is added. */
  estimates: {
    /** L1: one call with the skill files and L0 findings. */
    review: TokenEstimate;
    /** L2/L3: a short run that stops at the first skill choice. */
    trigger_run: TokenEstimate;
    /** L4: one full benchmark run. */
    benchmark_run: TokenEstimate;
  };
  /** Shared baselines are reused when a case has this many runs, recorded within this many days (spec §10.3). */
  baseline: { min_runs: number; max_age_days: number };
  /** Commits of qualify.yml whose signed results ingest accepts (spec §10.4). Empty: nothing is ingested yet. */
  accepted_workflows?: string[];
}
