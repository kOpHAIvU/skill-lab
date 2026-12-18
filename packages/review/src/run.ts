import type { Fix } from '@skill-lab/fixes';
import type { Finding, Skill } from '@skill-lab/lint-core';
import { claudeArgs, runProcess, TriggerWatcher, type SpawnFn, type Usage, type Workspace } from '@skill-lab/runner';
import { reviewFixes } from './fixes.js';
import { checkReview, parseReview, ReviewError, type CheckedReview } from './parse.js';
import { reviewPrompt } from './prompt.js';

export interface ReviewRunOptions {
  skill: Skill;
  /** L0 findings, so the review does not repeat them. */
  findings?: readonly Finding[];
  model: string;
  /** An empty workspace: the skill goes in the prompt as text, never into `.claude/skills`. */
  workspace: Pick<Workspace, 'cwd' | 'env'>;
  timeoutMs?: number;
  spawn?: SpawnFn;
  command?: string;
}

export interface ReviewRun {
  /** Present when the answer was valid; `fixes` is then built from it. */
  review?: CheckedReview;
  fixes: Fix[];
  /** Why there is no review: the run failed or the answer was malformed. */
  error?: string;
  model_served?: string;
  usage: Usage;
  cost_usd: number | null;
  timed_out: boolean;
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** One `claude -p` call with no tools (spec §10.2 step 4). A malformed answer gives an error and no fixes. */
export async function runReview(o: ReviewRunOptions): Promise<ReviewRun> {
  const watcher = new TriggerWatcher();
  let answer: string | undefined;
  const proc = await runProcess({
    ...(o.command ? { command: o.command } : {}),
    args: claudeArgs({ prompt: reviewPrompt(o.skill, o.findings), model: o.model, mode: 'review' }),
    cwd: o.workspace.cwd,
    env: o.workspace.env,
    onLine: (line) => {
      watcher.push(line);
      try {
        const event: unknown = JSON.parse(line);
        if (isObj(event) && event['type'] === 'result' && typeof event['result'] === 'string') answer = event['result'];
      } catch {
        // Counted as unparsed by the watcher.
      }
      return 'continue';
    },
    timeoutMs: o.timeoutMs ?? 300_000,
    ...(o.spawn ? { spawn: o.spawn } : {}),
  });
  const outcome = watcher.outcome();
  const base = {
    ...(outcome.model_served ? { model_served: outcome.model_served } : {}),
    usage: outcome.usage,
    cost_usd: outcome.cost_usd,
    timed_out: proc.timedOut,
  };
  const fail = (error: string): ReviewRun => ({ ...base, fixes: [], error });

  if (proc.timedOut) return fail('Timed out before Claude answered.');
  if (outcome.error) return fail(`Claude ended with an error: ${outcome.error}`);
  if (answer === undefined) {
    return fail(
      `Claude exited (${proc.exitCode ?? 'no code'}) without an answer.${proc.stderr ? ` ${proc.stderr.trim().slice(-300)}` : ''}`,
    );
  }
  try {
    const review = checkReview(parseReview(answer), o.skill);
    return { ...base, review, fixes: reviewFixes(review, o.skill) };
  } catch (e) {
    if (e instanceof ReviewError) return fail(e.message);
    throw e;
  }
}
