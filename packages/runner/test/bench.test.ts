import { EventEmitter } from 'node:events';
import { chmod, mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { request } from 'node:http';
import { createServer, type AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  caseProblems,
  claudeArgs,
  dockerSandbox,
  globToRegExp,
  judgePrompt,
  parseJudge,
  runBench,
  type BenchCase,
  type SpawnFn,
} from '@skill-lab/runner';
import { allowed, startProxy } from '../src/proxy/egress-proxy.mjs';

/**
 * A stand-in for `claude -p`: acts on markers in its prompt and prints stream-json like the real one.
 *   FAKE:write  writes src/main/java/app/ErrorCode.java with ACCOUNT_LOCKED
 *   FAKE:skill  calls the Skill tool for spec-writer first
 *   FAKE:sleep  hangs until killed
 *   FAKE:error  ends with an error result
 * A judge call (--tools '') answers pass or fail from JUDGE:pass / JUDGE:fail in the criterion.
 */
const FAKE = `#!/usr/bin/env node
const fs = require('node:fs');
const path = require('node:path');
const args = process.argv.slice(2);
const prompt = args[args.indexOf('-p') + 1] || '';
const out = (o) => process.stdout.write(JSON.stringify(o) + '\\n');
const usage = { input_tokens: 100, output_tokens: 20, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 };
if (args.includes('--tools')) {
  const pass = prompt.includes('JUDGE:pass');
  out({ type: 'result', subtype: 'success', is_error: false, num_turns: 1, total_cost_usd: 0.001, usage,
    result: '\`\`\`json\\n' + JSON.stringify({ pass, reason: pass ? 'Meets it.' : 'Thrown from the resolver.' }) + '\\n\`\`\`' });
  process.exit(0);
}
out({ type: 'system', subtype: 'init' });
if (prompt.includes('FAKE:skill'))
  out({ type: 'assistant', message: { model: 'fake-model', usage, content: [{ type: 'tool_use', name: 'Skill', input: { skill: 'spec-writer' } }] } });
if (prompt.includes('FAKE:sleep')) setInterval(() => {}, 1000);
else {
  if (prompt.includes('FAKE:write')) {
    fs.mkdirSync('src/main/java/app', { recursive: true });
    fs.writeFileSync('src/main/java/app/ErrorCode.java', 'enum ErrorCode { ACCOUNT_LOCKED }\\n');
  }
  const error = prompt.includes('FAKE:error');
  out({ type: 'result', subtype: error ? 'error_during_execution' : 'success', is_error: error, num_turns: 3,
    total_cost_usd: 0.02, usage, result: error ? 'API Error: overloaded' : 'Added ACCOUNT_LOCKED.' });
}
`;

let bin = '';
let skillDir = '';
let sample = '';

beforeAll(async () => {
  const dir = await mkdtemp(join(tmpdir(), 'skill-lab-bench-test-'));
  bin = join(dir, 'claude');
  await writeFile(bin, FAKE);
  await chmod(bin, 0o755);
  skillDir = join(dir, 'spec-writer');
  await mkdir(skillDir);
  await writeFile(
    join(skillDir, 'SKILL.md'),
    '---\nname: spec-writer\ndescription: Writes specs.\n---\n# Spec writer\n',
  );
  sample = join(dir, 'sample');
  await mkdir(join(sample, 'src'), { recursive: true });
  await writeFile(join(sample, 'README.md'), '# Sample\n');
  await writeFile(join(sample, 'src', 'App.java'), 'class App {}\n');
});

const baseCase = (over: Partial<BenchCase> = {}): BenchCase => ({
  name: 'add-error-code',
  setup: ['test -f README.md'],
  prompt: 'Add an error code for account locked. FAKE:write FAKE:skill',
  checks: [
    { type: 'command', run: 'test -f src/main/java/app/ErrorCode.java', name: 'file was written' },
    { type: 'file_exists', path: 'src/**/ErrorCode.java' },
    { type: 'regex', target: 'diff', pattern: 'ACCOUNT_LOCKED' },
    { type: 'regex', target: 'diff', pattern: 'README', absent: true },
    { type: 'llm', criteria: 'Thrown from the service layer. JUDGE:pass' },
  ],
  runs: 5,
  timeout_seconds: 30,
  ...over,
});

const bench = (c: BenchCase, arm: 'with' | 'without' = 'with') =>
  runBench({
    case: c,
    arm,
    skill: { name: 'spec-writer', dir: skillDir },
    model: 'fake',
    sampleRepo: sample,
    command: bin,
  });

describe('runBench', () => {
  it('passes when every check passes, and records the skill the session used', async () => {
    const r = await bench(baseCase());
    expect(r.reason ?? 'ok').toBe('ok');
    expect(r.status).toBe('ok');
    expect(r.checks.map((c) => c.status)).toEqual(['pass', 'pass', 'pass', 'pass', 'pass']);
    expect(r.passed).toBe(true);
    expect(r.skills_used).toEqual(['spec-writer']);
    expect(r.cost_usd).toBeCloseTo(0.021);
    expect(r.checks[1]?.detail).toBe('src/main/java/app/ErrorCode.java');
  });

  it('fails the run when the llm judge says no, though every other check passed', async () => {
    const r = await bench(
      baseCase({ checks: [...baseCase().checks.slice(0, 4), { type: 'llm', criteria: 'JUDGE:fail' }] }),
    );
    expect(r.passed).toBe(false);
    expect(r.checks.at(-1)).toMatchObject({ type: 'llm', status: 'fail', detail: 'Thrown from the resolver.' });
  });

  it('never lets an llm check pass a run on its own: other failures stand and the judge is skipped', async () => {
    const r = await bench(baseCase({ prompt: 'Do nothing.' }));
    expect(r.passed).toBe(false);
    expect(r.checks.map((c) => c.status)).toEqual(['fail', 'fail', 'fail', 'pass', 'skipped']);
  });

  it('leaves the skill out on the without arm', async () => {
    const r = await bench(
      baseCase({ checks: [{ type: 'command', run: 'test ! -e .claude/skills/spec-writer' }] }),
      'without',
    );
    expect(r.passed).toBe(true);
    const w = await bench(
      baseCase({ checks: [{ type: 'command', run: 'test -f .claude/skills/spec-writer/SKILL.md' }] }),
    );
    expect(w.passed).toBe(true);
  });

  it('marks failed setup and Claude errors as infra, never as a failed run', async () => {
    const setup = await bench(baseCase({ setup: ['exit 3'] }));
    expect(setup).toMatchObject({ status: 'infra', passed: false });
    expect(setup.reason).toMatch(/Setup `exit 3` exited 3/);
    const error = await bench(baseCase({ prompt: 'FAKE:error' }));
    expect(error).toMatchObject({ status: 'infra', passed: false });
    expect(error.reason).toMatch(/overloaded/);
  });

  it('grades the work done so far when Claude times out', async () => {
    const r = await bench(
      baseCase({ prompt: 'FAKE:sleep', timeout_seconds: 1, checks: [{ type: 'command', run: 'true', name: 'ok' }] }),
    );
    expect(r).toMatchObject({ status: 'ok', timed_out: true, passed: true });
  }, 20_000);

  it('starts from what setup left uncommitted, and keeps it out of the diff', async () => {
    const r = await bench(
      baseCase({
        prompt: 'FAKE:write',
        setup: ['git init -q && git add README.md && git commit -qm init && echo change >> README.md'],
        checks: [
          { type: 'command', run: 'git status --porcelain | grep -q "M README.md"', name: 'README still uncommitted' },
          { type: 'command', run: 'test "$(git rev-list --count HEAD)" = 1', name: 'history untouched' },
          { type: 'regex', target: 'diff', pattern: 'README', absent: true },
        ],
      }),
    );
    expect(r.checks.map((c) => c.status)).toEqual(['pass', 'pass', 'pass']);
  });

  it('diffs against the baseline, so changes the session commits still count', async () => {
    const r = await bench(
      baseCase({
        prompt: 'FAKE:write',
        setup: [],
        checks: [
          {
            type: 'command',
            run: 'git add -A && git commit -qm "feat: lock accounts" && git status --porcelain | wc -l | grep -qx 0',
          },
          { type: 'regex', target: 'diff', pattern: 'ACCOUNT_LOCKED' },
        ],
      }),
    );
    expect(r.checks.map((c) => c.status)).toEqual(['pass', 'pass']);
  });

  it('reads files for file regexes and fails on a missing one', async () => {
    const r = await bench(
      baseCase({
        checks: [
          { type: 'regex', target: 'file', path: 'src/main/java/app/ErrorCode.java', pattern: '^enum' },
          { type: 'regex', target: 'file', path: 'nope.txt', pattern: 'x' },
          { type: 'regex', target: 'output', pattern: 'added account_locked', flags: 'i' },
        ],
      }),
    );
    expect(r.checks.map((c) => c.status)).toEqual(['pass', 'fail', 'pass']);
  });
});

describe('cases', () => {
  it('rejects a case whose only check is llm, bad regexes and paths outside the repo', () => {
    expect(caseProblems(baseCase({ checks: [{ type: 'llm', criteria: 'Good.' }] }))[0]).toMatch(/llm check alone/);
    const bad = caseProblems(
      baseCase({
        checks: [
          { type: 'regex', target: 'diff', pattern: '(' },
          { type: 'regex', target: 'file', pattern: 'x' },
          { type: 'file_exists', path: '../etc/passwd' },
        ],
      }),
    );
    expect(bad).toHaveLength(3);
  });

  it('matches globs per path segment', () => {
    const re = globToRegExp('src/**/ErrorCode.java');
    expect(re.test('src/ErrorCode.java')).toBe(true);
    expect(re.test('src/main/java/app/ErrorCode.java')).toBe(true);
    expect(re.test('lib/ErrorCode.java')).toBe(false);
    expect(globToRegExp('*.md').test('docs/a.md')).toBe(false);
    expect(globToRegExp('docs/?.md').test('docs/a.md')).toBe(true);
  });

  it('builds bench arguments with edits allowed and no web tools', () => {
    const args = claudeArgs({ prompt: 'x', model: 'm', mode: 'bench' });
    expect(args).toContain('--allowedTools');
    expect(args.slice(args.indexOf('--disallowedTools'))).toEqual([
      '--disallowedTools',
      'WebFetch',
      'WebSearch',
      'Task',
    ]);
  });

  it('asks the judge for JSON and reads fenced or bare answers', () => {
    expect(judgePrompt('task', 'crit', '', '')).toContain('Criterion: crit');
    expect(parseJudge('{"pass": false, "reason": "no"}')).toEqual({ pass: false, reason: 'no' });
    expect(parseJudge('```json\n{"pass": true}\n```')).toEqual({ pass: true, reason: '' });
    expect(parseJudge('Looks good to me')).toBeUndefined();
  });
});

describe('docker sandbox', () => {
  it('starts one locked-down container per run on the internal network and execs through the proxy', async () => {
    const calls: string[][] = [];
    const spawn: SpawnFn = (_cmd, args) => {
      calls.push(args);
      const stdout = new PassThrough();
      const stderr = new PassThrough();
      const events = new EventEmitter();
      setImmediate(() => {
        stdout.end();
        stderr.end();
        events.emit('close', 0);
      });
      return {
        stdout,
        stderr,
        kill: () => true,
        on: (e: string, l: (...a: unknown[]) => void) => events.on(e, l),
      } as never;
    };
    const sb = await dockerSandbox({
      image: 'img',
      network: 'net',
      proxy: 'http://p:3128',
      root: '/r',
      cwd: '/r/repo',
      spawn,
    });
    await sb.exec({
      command: 'claude',
      args: ['-p', 'x'],
      env: { HOME: '/r/home', PATH: '/host/bin' },
      timeoutMs: 1000,
    });
    await sb.stop();
    const [runArgs, execArgs, rmArgs] = calls;
    expect(runArgs).toEqual(expect.arrayContaining(['--network', 'net', '--cap-drop', 'ALL', '-v', '/r:/r', 'img']));
    expect(execArgs).toEqual(
      expect.arrayContaining(['-e', 'HOME=/r/home', '-e', 'HTTPS_PROXY=http://p:3128', 'claude']),
    );
    expect(execArgs?.join(' ')).not.toContain('/host/bin');
    expect(rmArgs?.slice(0, 2)).toEqual(['rm', '-f']);
  });
});

describe('egress proxy', () => {
  it('allows listed hosts and subdomains of dotted entries, on allowed ports only', () => {
    const allow = ['api.anthropic.com', '.pythonhosted.org'];
    expect(allowed('api.anthropic.com', 443, allow, [443])).toBe(true);
    expect(allowed('files.pythonhosted.org', 443, allow, [443])).toBe(true);
    expect(allowed('pythonhosted.org.evil.com', 443, allow, [443])).toBe(false);
    expect(allowed('api.anthropic.com', 80, allow, [443])).toBe(false);
    expect(allowed('example.com', 443, allow, [443])).toBe(false);
  });

  it('tunnels CONNECT to an allowed host and refuses others', async () => {
    const upstream = createServer((s) => s.end('hello'));
    await new Promise<void>((r) => upstream.listen(0, '127.0.0.1', r));
    const upPort = (upstream.address() as AddressInfo).port;
    const proxy = await startProxy({ port: 0, host: '127.0.0.1', allow: ['127.0.0.1'], ports: [upPort] });
    const port = (proxy.address() as AddressInfo).port;
    const connect = (target: string) =>
      new Promise<{ status: number; body: string }>((resolve, reject) => {
        const req = request({ host: '127.0.0.1', port, method: 'CONNECT', path: target });
        req.on('connect', (res, socket, head) => {
          let body = head.toString();
          socket.on('data', (d) => (body += d));
          socket.on('end', () => resolve({ status: res.statusCode ?? 0, body }));
        });
        req.on('error', reject);
        req.end();
      });
    expect(await connect(`127.0.0.1:${upPort}`)).toEqual({ status: 200, body: 'hello' });
    expect((await connect('example.com:443')).status).toBe(403);
    expect((await connect(`127.0.0.1:${upPort + 1}`)).status).toBe(403);
    proxy.close();
    upstream.close();
  });
});
