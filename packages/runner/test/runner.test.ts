import { EventEmitter } from 'node:events';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import { describe, expect, it } from 'vitest';
import { BudgetTracker } from '@skill-lab/planner';
import {
  claudeArgs,
  prepareWorkspace,
  runProcess,
  runScheduled,
  runTrigger,
  skillName,
  TriggerWatcher,
  type SpawnFn,
} from '@skill-lab/runner';

const transcript = async (name: string) =>
  (await readFile(new URL(`./transcripts/${name}.jsonl`, import.meta.url), 'utf8')).trimEnd().split('\n');

/** Replays a transcript as a child process's stdout, one line per tick, and records how far it got. */
function replay(lines: string[]) {
  const seen = { emitted: 0, killed: false, args: [] as string[], env: {} as NodeJS.ProcessEnv };
  const spawn: SpawnFn = (_cmd, args, options) => {
    seen.args = args;
    seen.env = options.env;
    const stdout = new PassThrough();
    const stderr = new PassThrough();
    const events = new EventEmitter();
    let i = 0;
    const tick = () => {
      if (seen.killed) return;
      if (i >= lines.length) {
        stdout.end();
        stderr.end();
        setImmediate(() => events.emit('close', 0));
        return;
      }
      stdout.write(`${lines[i++]}\n`);
      seen.emitted = i;
      setTimeout(tick, 2);
    };
    setImmediate(tick);
    return {
      stdout,
      stderr,
      kill: () => {
        seen.killed = true;
        stdout.end();
        stderr.end();
        setImmediate(() => events.emit('close', null));
        return true;
      },
      on: (event: string, listener: (...a: unknown[]) => void) => events.on(event, listener),
    } as ReturnType<SpawnFn>;
  };
  return { spawn, seen };
}

const workspace = { cwd: '/nowhere', env: { PATH: '/bin' } };

describe('TriggerWatcher', () => {
  it('stops at the first Skill call and records the served model and usage so far', async () => {
    const w = new TriggerWatcher();
    const lines = await transcript('skill-call');
    const stopAt = lines.findIndex((l) => w.push(l) === 'stop');
    expect(stopAt).toBe(1);
    expect(w.outcome()).toMatchObject({
      choice: { kind: 'skill', skill: 'write-spec' },
      model_served: 'model-ref-20261201',
      usage: { input_tokens: 9000, output_tokens: 40, cache_read_input_tokens: 3000 },
      cost_usd: null,
    });
  });

  it('records a non-skill action as the choice, and the first one wins', async () => {
    const w = new TriggerWatcher();
    for (const l of await transcript('other-action')) w.push(l);
    expect(w.outcome().choice).toEqual({ kind: 'action', tool: 'Read' });
  });

  it('records a plain answer with the result’s cost, turns and usage', async () => {
    const w = new TriggerWatcher();
    for (const l of await transcript('plain-answer')) w.push(l);
    expect(w.outcome()).toMatchObject({ choice: { kind: 'none' }, cost_usd: 0.023, turns: 1, duration_ms: 4200 });
    expect(w.outcome().usage.output_tokens).toBe(120);
  });

  it('records an error result', async () => {
    const w = new TriggerWatcher();
    for (const l of await transcript('error')) w.push(l);
    expect(w.outcome()).toMatchObject({ choice: { kind: 'none' }, error: 'API Error: 529 overloaded' });
  });

  it('skips lines that are not events, and reads /skill commands', async () => {
    const w = new TriggerWatcher();
    for (const l of await transcript('noisy')) w.push(l);
    expect(w.outcome()).toMatchObject({ choice: { kind: 'skill', skill: 'git-commit' }, unparsed: 3 });
  });

  it.each([
    [{ skill: 'write-spec' }, 'write-spec'],
    [{ command: '/plugin:write-spec' }, 'plugin:write-spec'],
    [{ skill: '  ' }, undefined],
    ['write-spec', undefined],
  ])('reads skill name from %j', (input, name) => {
    expect(skillName(input)).toBe(name);
  });
});

describe('claudeArgs', () => {
  it('runs trigger checks with project settings only and no tools that change anything', () => {
    const args = claudeArgs({ prompt: 'Spec this out', model: 'model-ref', mode: 'trigger' });
    expect(args.slice(0, 2)).toEqual(['-p', 'Spec this out']);
    expect(args).toEqual(
      expect.arrayContaining(['stream-json', '--verbose', '--strict-mcp-config', '--no-session-persistence']),
    );
    expect(args[args.indexOf('--setting-sources') + 1]).toBe('project');
    expect(args.slice(args.indexOf('--disallowedTools') + 1)).toEqual(
      expect.arrayContaining(['Bash', 'Edit', 'Write']),
    );
  });

  it('gives a review no tools at all', () => {
    const args = claudeArgs({ prompt: 'Review', model: 'm', mode: 'review' });
    expect(args.slice(-2)).toEqual(['--tools', '']);
  });
});

describe('runTrigger', () => {
  it('kills Claude at its first choice without reading further', async () => {
    const { spawn, seen } = replay(await transcript('skill-call'));
    const run = await runTrigger({ prompt: 'p', model: 'model-ref', workspace, spawn });
    expect(run).toMatchObject({
      choice: { kind: 'skill', skill: 'write-spec' },
      stopped_early: true,
      timed_out: false,
    });
    expect(seen.killed).toBe(true);
    expect(seen.emitted).toBe(2);
    expect(seen.env).toEqual({ PATH: '/bin' });
  });

  it('lets a plain answer finish', async () => {
    const { spawn, seen } = replay(await transcript('plain-answer'));
    const run = await runTrigger({ prompt: 'p', model: 'model-ref', workspace, spawn });
    expect(run).toMatchObject({ choice: { kind: 'none' }, stopped_early: false, cost_usd: 0.023 });
    expect(seen.emitted).toBe(3);
  });

  it('reports a process that ends before any choice', async () => {
    const { spawn } = replay(['{"type":"system","subtype":"init"}']);
    const run = await runTrigger({ prompt: 'p', model: 'm', workspace, spawn });
    expect(run.choice).toBeUndefined();
    expect(run.error).toMatch(/^Claude exited \(0\) before choosing/);
  });
});

describe('runProcess with a real child process', () => {
  const script = (body: string) => ['-e', body];

  it('stops the process when told to', async () => {
    const lines: string[] = [];
    const r = await runProcess({
      command: process.execPath,
      args: script(
        'let i = 0; const t = setInterval(() => console.log(`line ${i++}`), 10); setTimeout(() => clearInterval(t), 5000);',
      ),
      cwd: tmpdir(),
      env: {},
      onLine: (l) => (lines.push(l), lines.length === 3 ? 'stop' : 'continue'),
      timeoutMs: 10_000,
    });
    expect(r.stopped).toBe(true);
    expect(lines).toEqual(['line 0', 'line 1', 'line 2']);
  });

  it('kills a run that times out', async () => {
    const r = await runProcess({
      command: process.execPath,
      args: script('setTimeout(() => {}, 10000);'),
      cwd: tmpdir(),
      env: {},
      onLine: () => 'continue',
      timeoutMs: 100,
    });
    expect(r.timedOut).toBe(true);
  });

  it('reports a command that cannot start', async () => {
    const r = await runProcess({
      command: join(tmpdir(), 'no-such-claude'),
      args: [],
      cwd: tmpdir(),
      env: {},
      onLine: () => 'continue',
      timeoutMs: 1000,
    });
    expect(r.exitCode).toBeNull();
    expect(r.stderr).toMatch(/ENOENT/);
  });
});

describe('prepareWorkspace', () => {
  it('installs the skills as project skills, isolates config and home, and passes only allowed variables', async () => {
    const src = await mkdtemp(join(tmpdir(), 'skill-src-'));
    await mkdir(join(src, 'write-spec'), { recursive: true });
    await writeFile(join(src, 'write-spec', 'SKILL.md'), '---\nname: write-spec\n---\n');
    await mkdir(join(src, 'sample'), { recursive: true });
    await writeFile(join(src, 'sample', 'README.md'), '# sample\n');
    const ws = await prepareWorkspace({
      sampleRepo: join(src, 'sample'),
      skills: [{ name: 'write-spec', dir: join(src, 'write-spec') }],
      from: { PATH: '/usr/bin', ANTHROPIC_API_KEY: 'k', GITHUB_TOKEN: 'secret', AWS_SECRET_ACCESS_KEY: 'x' },
    });
    expect(existsSync(join(ws.cwd, 'README.md'))).toBe(true);
    expect(existsSync(join(ws.cwd, '.claude/skills/write-spec/SKILL.md'))).toBe(true);
    expect(Object.keys(ws.env).sort()).toEqual([
      'ANTHROPIC_API_KEY',
      'CLAUDE_CONFIG_DIR',
      'DISABLE_AUTOUPDATER',
      'HOME',
      'PATH',
    ]);
    expect(ws.env['HOME']).not.toBe(process.env['HOME']);
    await ws.cleanup();
    expect(existsSync(ws.cwd)).toBe(false);
  });

  it.each(['../escape', 'a/b', ''])('refuses the skill folder name %j', async (name) => {
    await expect(prepareWorkspace({ skills: [{ name, dir: tmpdir() }] })).rejects.toThrow('Not a skill folder name');
  });
});

describe('runScheduled', () => {
  const tasks = Array.from({ length: 10 }, (_, i) => i);

  it('stops starting tasks at max_runs, lets those in flight finish, and keeps their results', async () => {
    const started: number[] = [];
    const r = await runScheduled(tasks, {
      budget: new BudgetTracker({ max_runs: 4, max_cost_usd: 100 }),
      concurrency: 3,
      estimate: () => 0.1,
      run: async (t) => (started.push(t), await new Promise((ok) => setTimeout(ok, 5)), t * 10),
      actual: () => 0.1,
    });
    expect(r.budget_reached).toBe(true);
    expect(started.sort((a, b) => a - b)).toEqual([0, 1, 2, 3]);
    expect(r.items.filter((i) => i.result !== undefined).map((i) => i.result)).toEqual([0, 10, 20, 30]);
  });

  it('stops at the cost cap using what runs actually cost', async () => {
    const r = await runScheduled(tasks, {
      budget: new BudgetTracker({ max_runs: 100, max_cost_usd: 1 }),
      concurrency: 1,
      estimate: () => 0.1,
      run: async (t) => t,
      actual: () => 0.3,
    });
    expect(r.items.filter((i) => i.result !== undefined)).toHaveLength(4);
    expect(r.budget_reached).toBe(true);
  });

  it('runs everything when the budget allows', async () => {
    const r = await runScheduled(tasks, {
      budget: new BudgetTracker({ max_runs: 100, max_cost_usd: 100 }),
      concurrency: 4,
      estimate: () => null,
      run: async (t) => t,
      actual: () => null,
    });
    expect(r).toMatchObject({ budget_reached: false });
    expect(r.items.every((i) => i.result !== undefined)).toBe(true);
  });
});
