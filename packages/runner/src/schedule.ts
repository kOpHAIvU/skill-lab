import type { BudgetTracker } from '@skill-lab/planner';

export interface Scheduled<T, R> {
  task: T;
  /** Undefined for a task the budget never let start. */
  result?: R;
}

export interface ScheduleOptions<T, R> {
  budget: BudgetTracker;
  concurrency: number;
  /** Estimated USD for one task, or null when the model has no price. */
  estimate(task: T): number | null;
  run(task: T): Promise<R>;
  /** What the task actually cost, once it finished; null keeps the estimate. */
  actual(result: R): number | null;
}

export interface ScheduleResult<T, R> {
  items: Scheduled<T, R>[];
  /** A cap stopped scheduling: results are partial and never produce a verdict (spec §6.2). */
  budget_reached: boolean;
}

/**
 * Runs tasks in order, at most `concurrency` at a time. Before each start the budget must agree; once it refuses, no
 * new task starts, the ones in flight finish, and every result so far is kept.
 */
export async function runScheduled<T, R>(tasks: readonly T[], o: ScheduleOptions<T, R>): Promise<ScheduleResult<T, R>> {
  const items: Scheduled<T, R>[] = tasks.map((task) => ({ task }));
  let next = 0;
  const worker = async () => {
    while (next < items.length && !o.budget.budgetReached) {
      const item = items[next];
      if (!item) break;
      const estimate = o.estimate(item.task);
      if (!o.budget.tryStart(estimate)) break;
      next += 1;
      const result = await o.run(item.task);
      item.result = result;
      o.budget.finish(estimate, o.actual(result) ?? estimate ?? 0);
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, o.concurrency) }, worker));
  return { items, budget_reached: o.budget.budgetReached };
}
