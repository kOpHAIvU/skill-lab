import { randomBytes } from 'node:crypto';
import { runProcess, type ProcessResult, type SpawnFn } from './claude.js';

/**
 * Where a benchmark run's commands execute: setup, Claude itself, and command checks. `local` runs them on this
 * machine in the throwaway workspace; `docker` runs them in a fresh container per run whose only way out is an egress
 * proxy that allows package registries and the model API (spec §10.2, §10.5).
 */
export interface Sandbox {
  readonly kind: 'local' | 'docker';
  /** Runs `command args` in the workspace; `/bin/sh -c` for shell strings. */
  exec(o: ExecOptions): Promise<ProcessResult & { stdout: string }>;
  stop(): Promise<void>;
}

export interface ExecOptions {
  command: string;
  args: string[];
  env: NodeJS.ProcessEnv;
  timeoutMs: number;
  /** Per stdout line; output is still collected (last 64 KiB). */
  onLine?: (line: string) => 'continue' | 'stop';
}

const KEEP = 64 * 1024;

function collect(onLine?: ExecOptions['onLine']) {
  let out = '';
  return {
    onLine: (line: string) => {
      out = (out + line + '\n').slice(-KEEP);
      return onLine ? onLine(line) : 'continue';
    },
    get text() {
      return out;
    },
  };
}

export function localSandbox(cwd: string, spawn?: SpawnFn): Sandbox {
  return {
    kind: 'local',
    async exec(o) {
      const c = collect(o.onLine);
      const r = await runProcess({
        command: o.command,
        args: o.args,
        cwd,
        env: o.env,
        onLine: c.onLine,
        timeoutMs: o.timeoutMs,
        ...(spawn ? { spawn } : {}),
      });
      return { ...r, stdout: c.text };
    },
    stop: async () => {},
  };
}

export interface DockerOptions {
  /** Image with git, Claude Code and the category's toolchain; see docker/bench.Dockerfile. */
  image: string;
  /** An internal network (no route out) that the egress proxy also joins. */
  network: string;
  /** http://host:port of the egress proxy on that network. */
  proxy: string;
  /** Host folder holding the workspace; mounted at the same path so paths match inside and out. */
  root: string;
  /** Folder inside root to start commands in. */
  cwd: string;
  spawn?: SpawnFn;
  docker?: string;
}

const run = (o: { docker: string; args: string[]; spawn?: SpawnFn | undefined; timeoutMs?: number }) => {
  const c = collect();
  return runProcess({
    command: o.docker,
    args: o.args,
    cwd: '/',
    env: process.env,
    onLine: c.onLine,
    timeoutMs: o.timeoutMs ?? 120_000,
    ...(o.spawn ? { spawn: o.spawn } : {}),
  }).then((r) => ({ ...r, stdout: c.text }));
};

/** Variables the container gets besides the run's own: the proxy, and no telemetry or update traffic. */
export const SANDBOX_ENV = (proxy: string) => ({
  HTTPS_PROXY: proxy,
  HTTP_PROXY: proxy,
  https_proxy: proxy,
  http_proxy: proxy,
  NO_PROXY: '',
  CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
});

/**
 * Starts one container for one run. It runs as the invoking user's uid (so files it writes stay removable), with all
 * capabilities dropped, no new privileges, and only the workspace mounted.
 */
export async function dockerSandbox(o: DockerOptions): Promise<Sandbox> {
  const docker = o.docker ?? 'docker';
  const name = `skill-lab-${randomBytes(6).toString('hex')}`;
  const uid = typeof process.getuid === 'function' ? `${process.getuid()}:${process.getgid?.() ?? 0}` : '1000:1000';
  const started = await run({
    docker,
    spawn: o.spawn,
    args: [
      'run',
      '-d',
      '--rm',
      '--name',
      name,
      '--network',
      o.network,
      '--user',
      uid,
      '--cap-drop',
      'ALL',
      '--security-opt',
      'no-new-privileges',
      '--pids-limit',
      '1024',
      '-v',
      `${o.root}:${o.root}`,
      '-w',
      o.cwd,
      '--entrypoint',
      'sleep',
      o.image,
      'infinity',
    ],
  });
  if (started.exitCode !== 0) throw new Error(`docker run failed: ${started.stderr.trim().slice(-300)}`);
  return {
    kind: 'docker',
    async exec(e) {
      // The image's own PATH applies inside the container, not this machine's.
      const { PATH: _path, ...rest } = e.env;
      const env = { ...rest, ...SANDBOX_ENV(o.proxy) };
      const c = collect(e.onLine);
      const r = await runProcess({
        command: docker,
        args: [
          'exec',
          '-w',
          o.cwd,
          ...Object.entries(env).flatMap(([k, v]) => (v === undefined ? [] : ['-e', `${k}=${v}`])),
          name,
          e.command,
          ...e.args,
        ],
        cwd: '/',
        env: process.env,
        onLine: c.onLine,
        timeoutMs: e.timeoutMs,
        ...(o.spawn ? { spawn: o.spawn } : {}),
      });
      return { ...r, stdout: c.text };
    },
    async stop() {
      await run({ docker, spawn: o.spawn, args: ['rm', '-f', name], timeoutMs: 60_000 });
    },
  };
}

export interface Egress {
  network: string;
  proxy: string;
  stop(): Promise<void>;
}

/** The proxy script, mounted read-only into the proxy container. */
export const EGRESS_PROXY_SCRIPT = new URL('./proxy/egress-proxy.mjs', import.meta.url);

/**
 * Creates an internal Docker network with no route out, and an egress proxy container on both that network and the
 * default bridge. Benchmark containers join only the internal network, so the proxy's allowlist is their only way out.
 */
export async function startEgress(
  o: { allow?: string[]; image?: string; script?: string; docker?: string; spawn?: SpawnFn } = {},
): Promise<Egress> {
  const docker = o.docker ?? 'docker';
  const id = randomBytes(6).toString('hex');
  const network = `skill-lab-bench-${id}`;
  const proxyName = `skill-lab-egress-${id}`;
  const script = o.script ?? decodeURIComponent(EGRESS_PROXY_SCRIPT.pathname);
  const step = async (args: string[]) => {
    const r = await run({ docker, args, spawn: o.spawn });
    if (r.exitCode !== 0) throw new Error(`docker ${args[0]} ${args[1] ?? ''} failed: ${r.stderr.trim().slice(-300)}`);
  };
  const stop = async () => {
    await run({ docker, args: ['rm', '-f', proxyName], spawn: o.spawn, timeoutMs: 60_000 });
    await run({ docker, args: ['network', 'rm', network], spawn: o.spawn, timeoutMs: 60_000 });
  };
  try {
    await step(['network', 'create', '--internal', network]);
    await step([
      'run',
      '-d',
      '--rm',
      '--name',
      proxyName,
      '--cap-drop',
      'ALL',
      '--security-opt',
      'no-new-privileges',
      '-v',
      `${script}:/egress-proxy.mjs:ro`,
      o.image ?? 'node:22-alpine',
      'node',
      '/egress-proxy.mjs',
      '--port',
      '3128',
      ...(o.allow ? ['--allow', o.allow.join(',')] : []),
    ]);
    await step(['network', 'connect', network, proxyName]);
  } catch (e) {
    await stop();
    throw e;
  }
  return { network, proxy: `http://${proxyName}:3128`, stop };
}

/** docker/bench.Dockerfile in this checkout. */
export const BENCH_DOCKERFILE = new URL('../../../docker/bench.Dockerfile', import.meta.url);

/** Builds the benchmark image with the pinned Claude Code version; the tag names the version. */
export async function buildBenchImage(o: {
  tag: string;
  claudeCodeVersion: string;
  dockerfile?: string;
  docker?: string;
  spawn?: SpawnFn;
}): Promise<void> {
  const dockerfile = o.dockerfile ?? decodeURIComponent(BENCH_DOCKERFILE.pathname);
  const context = decodeURIComponent(new URL('../../../', import.meta.url).pathname);
  const r = await run({
    docker: o.docker ?? 'docker',
    spawn: o.spawn,
    timeoutMs: 1_200_000,
    args: [
      'build',
      '-q',
      '-f',
      dockerfile,
      '--build-arg',
      `CLAUDE_CODE_VERSION=${o.claudeCodeVersion}`,
      '-t',
      o.tag,
      context,
    ],
  });
  if (r.exitCode !== 0) throw new Error(`docker build failed: ${r.stderr.trim().slice(-500)}`);
}
