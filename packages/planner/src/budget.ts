/**
 * Hard caps (spec §6.2): before each run the runner asks whether it may start. When either cap would be exceeded the
 * tracker refuses, the runner stops scheduling, lets runs in flight finish, and the results are marked budget_reached.
 */
export class BudgetTracker {
  private runs = 0;
  private reservedUsd = 0;
  private spentUsd = 0;
  private stopped = false;

  constructor(readonly caps: { max_runs: number; max_cost_usd: number }) {}

  /**
   * Reserves one run with its estimated cost. Returns false, and stops the tracker for good, when it would go over a
   * cap. A run with an unknown cost (null) only counts against max_runs.
   */
  tryStart(estimatedUsd: number | null): boolean {
    if (this.stopped) return false;
    const cost = estimatedUsd ?? 0;
    if (this.runs + 1 > this.caps.max_runs || this.spentUsd + this.reservedUsd + cost > this.caps.max_cost_usd) {
      this.stopped = true;
      return false;
    }
    this.runs += 1;
    this.reservedUsd += cost;
    return true;
  }

  /** Replaces a run's reservation with what it actually cost. */
  finish(estimatedUsd: number | null, actualUsd: number): void {
    this.reservedUsd = Math.max(0, this.reservedUsd - (estimatedUsd ?? 0));
    this.spentUsd += actualUsd;
  }

  get budgetReached(): boolean {
    return this.stopped;
  }

  get state() {
    return { runs: this.runs, spent_usd: round(this.spentUsd), budget_reached: this.stopped };
  }
}

const round = (n: number) => Math.round(n * 10000) / 10000;
