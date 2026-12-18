import { spawn as nodeSpawn } from 'node:child_process';
import { createInterface } from 'node:readline';

/** The Claude Code version qualify.yml installs; stream-json parsing is tested against its output shape. */
export const CLAUDE_CODE_VERSION = '2.1.352';

/** Tools a trigger run may not use: the run only has to show which skill Claude picks, never change anything. */
export const TRIGGER_DISALLOWED_TOOLS = ['Bash', 'Edit', 'Write', 'NotebookEdit', 'WebFetch', 'WebSearch', 'Task'];

/** Tools a benchmark run may use without asking: it has to do the task, inside its sandbox. */
export const BENCH_ALLOWED_TOOLS = [
  'Bash',
  'Read',
  'Edit',
  'MultiEdit',
  'Write',
  'Glob',
  'Grep',
  'NotebookEdit',
  'TodoWrite',
  'Skill',
];
/** No web access beyond what the sandbox allows anyway, and no sub-agents. */
export const BENCH_DISALLOWED_TOOLS = ['WebFetch', 'WebSearch', 'Task'];

export interface ClaudeArgs {
  prompt: string;
  model: string;
  /**
   * trigger: short run, no tools that change anything. review: one answer, no tools at all. bench: a full session that
   * may edit files and run commands in its sandbox, without web tools.
   */
  mode: 'trigger' | 'review' | 'bench';
}

/**
 * Arguments for `claude -p`. Only project settings are read (the sample repo's, with the skills under test), MCP
 * servers come from nowhere, and sessions are not saved. There is no turn limit flag: a trigger run is stopped by the
 * stream watcher at its first choice, and every run by its timeout.
 */
export function claudeArgs({ prompt, model, mode }: ClaudeArgs): string[] {
  const args = [
    '-p',
    prompt,
    '--output-format',
    'stream-json',
    '--verbose',
    '--model',
    model,
    '--setting-sources',
    'project',
    '--strict-mcp-config',
    '--no-session-persistence',
    '--permission-mode',
    'default',
  ];
  if (mode === 'trigger') args.push('--disallowedTools', ...TRIGGER_DISALLOWED_TOOLS);
  if (mode === 'review') args.push('--tools', '');
  if (mode === 'bench')
    args.push('--allowedTools', ...BENCH_ALLOWED_TOOLS, '--disallowedTools', ...BENCH_DISALLOWED_TOOLS);
  return args;
}

/** The parts of child_process.spawn the runner uses, so tests can replay recorded output. */
export type SpawnFn = (
  command: string,
  args: string[],
  options: { cwd: string; env: NodeJS.ProcessEnv },
) => {
  stdout: NodeJS.ReadableStream;
  stderr: NodeJS.ReadableStream;
  kill(signal?: NodeJS.Signals): boolean;
  on(event: 'close', listener: (code: number | null) => void): unknown;
  on(event: 'error', listener: (err: Error) => void): unknown;
};

export const defaultSpawn: SpawnFn = (command, args, options) =>
  nodeSpawn(command, args, { ...options, stdio: ['ignore', 'pipe', 'pipe'] });

export interface RunProcessOptions {
  command?: string;
  args: string[];
  cwd: string;
  env: NodeJS.ProcessEnv;
  /** Called per stdout line; returning `stop` ends the process early. */
  onLine: (line: string) => 'continue' | 'stop';
  timeoutMs: number;
  spawn?: SpawnFn;
}

export interface ProcessResult {
  exitCode: number | null;
  /** Ended by onLine returning `stop`. */
  stopped: boolean;
  timedOut: boolean;
  /** Last part of stderr, for the failure summary. */
  stderr: string;
}

/** Runs `claude` and streams its stdout line by line; kills it when told to stop or when it times out. */
export function runProcess(o: RunProcessOptions): Promise<ProcessResult> {
  return new Promise((resolve) => {
    const child = (o.spawn ?? defaultSpawn)(o.command ?? 'claude', o.args, { cwd: o.cwd, env: o.env });
    let stopped = false;
    let timedOut = false;
    let stderr = '';
    let settled = false;
    const finish = (exitCode: number | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({ exitCode, stopped, timedOut, stderr: stderr.slice(-2000) });
    };
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill('SIGTERM');
    }, o.timeoutMs);
    const lines = createInterface({ input: child.stdout });
    lines.on('line', (line) => {
      if (stopped || timedOut) return;
      if (o.onLine(line) === 'stop') {
        stopped = true;
        child.kill('SIGTERM');
      }
    });
    child.stderr.on('data', (chunk: Buffer | string) => {
      stderr = (stderr + chunk.toString()).slice(-4000);
    });
    child.on('error', (err) => {
      stderr += `\n${err.message}`;
      finish(null);
    });
    child.on('close', (code) => {
      lines.close();
      finish(code);
    });
  });
}
