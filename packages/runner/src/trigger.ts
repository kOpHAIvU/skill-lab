import { claudeArgs, runProcess, type SpawnFn } from './claude.js';
import { TriggerWatcher, type RunOutcome } from './stream.js';
import type { Workspace } from './workspace.js';

export interface TriggerRunOptions {
  prompt: string;
  model: string;
  workspace: Pick<Workspace, 'cwd' | 'env'>;
  timeoutMs?: number;
  spawn?: SpawnFn;
  command?: string;
}

export interface TriggerRun extends RunOutcome {
  /** Stopped as soon as Claude chose, before the run finished on its own. */
  stopped_early: boolean;
  timed_out: boolean;
}

/** One short trigger run: starts Claude on the prompt and stops at its first choice (spec §10.2 step 5, §10.3). */
export async function runTrigger(o: TriggerRunOptions): Promise<TriggerRun> {
  const watcher = new TriggerWatcher();
  const proc = await runProcess({
    ...(o.command ? { command: o.command } : {}),
    args: claudeArgs({ prompt: o.prompt, model: o.model, mode: 'trigger' }),
    cwd: o.workspace.cwd,
    env: o.workspace.env,
    onLine: (line) => watcher.push(line),
    timeoutMs: o.timeoutMs ?? 120_000,
    ...(o.spawn ? { spawn: o.spawn } : {}),
  });
  const outcome = watcher.outcome();
  if (!watcher.done && !outcome.error) {
    outcome.error = proc.timedOut
      ? 'Timed out before Claude chose.'
      : `Claude exited (${proc.exitCode ?? 'no code'}) before choosing.${proc.stderr ? ` ${proc.stderr.trim().slice(-300)}` : ''}`;
  }
  return { ...outcome, stopped_early: proc.stopped && outcome.turns === 0, timed_out: proc.timedOut };
}
