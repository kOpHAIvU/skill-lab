/** `skill-lab bench`: one L4 benchmark case, run locally or in a container (spec §10.5). */
import { mkdtemp, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { gitFetchRepo } from '@skill-lab/qualify';
import { dockerSandbox, runBench, startEgress, type BenchRun, type Egress } from '@skill-lab/runner';
import { loadCaseFile, TestSetError } from '@skill-lab/test-sets';

export const benchUsage = `Usage: skill-lab bench <skill-dir> --case <file.yaml> --model <model> [options]

Runs one benchmark case: a fresh copy of the case's sample repo, its setup commands, one Claude session with the skill
installed (--arm with) or without it (--arm without), then the case's checks. Uses your own Claude credentials.

Options:
  --case <file>         Case file, test-sets/<category>/v<n>/cases/<name>.yaml
  --model <model>       Model for the session and any llm check
  --arm <with|without>  With the skill (default) or without it
  --runs <n>            Runs to do (default 1; the case's runs field is for qualify)
  --sample-repo <dir>   A local checkout to use instead of cloning the case's repo
  --sandbox <kind>      local (default): this machine; docker: a fresh container per run, network only through
                        an egress proxy that allows package registries and the model API
  --image <image>       Image for --sandbox docker (default skill-lab-bench, see docker/bench.Dockerfile)
  --out <file>          Write the runs as JSON here
  -h, --help            Show this help

Exit codes: 0 every run passed, 1 a run failed or hit an infrastructure error, 2 usage error.
`;

const usageError = (m: string) => ({ code: 2, out: `${m}\n\n${benchUsage}` });

export function formatBench(runs: BenchRun[]): string {
  const lines: string[] = [];
  for (const [i, r] of runs.entries()) {
    const head = r.status === 'infra' ? 'INFRA' : r.passed ? 'PASS' : 'FAIL';
    const cost = r.cost_usd === null ? 'cost unknown' : `$${r.cost_usd.toFixed(4)}`;
    lines.push(`${r.case} (${r.arm} skill) run ${i + 1}: ${head} · ${(r.duration_ms / 1000).toFixed(1)} s · ${cost}`);
    if (r.reason) lines.push(`  ${r.reason}`);
    if (r.arm === 'with') lines.push(`  skills used: ${r.skills_used.join(', ') || 'none'}`);
    for (const c of r.checks) lines.push(`  [${c.status}] ${c.label}${c.detail ? `: ${c.detail}` : ''}`);
  }
  return `${lines.join('\n')}\n`;
}

export async function runBenchCommand(args: string[], cwd = process.cwd()): Promise<{ code: number; out: string }> {
  let parsed;
  try {
    parsed = parseArgs({
      args,
      allowPositionals: true,
      options: {
        case: { type: 'string' },
        model: { type: 'string' },
        arm: { type: 'string', default: 'with' },
        runs: { type: 'string', default: '1' },
        'sample-repo': { type: 'string' },
        sandbox: { type: 'string', default: 'local' },
        image: { type: 'string', default: 'skill-lab-bench' },
        out: { type: 'string' },
        help: { type: 'boolean', short: 'h' },
      },
    });
  } catch (e) {
    return usageError((e as Error).message);
  }
  const { values, positionals } = parsed;
  if (values.help) return { code: 0, out: benchUsage };
  if (positionals.length !== 1) return usageError('bench takes one skill folder.');
  if (!values.case) return usageError('--case is required.');
  if (!values.model) return usageError('--model is required.');
  if (values.arm !== 'with' && values.arm !== 'without') return usageError(`Unknown arm: ${values.arm}`);
  if (values.sandbox !== 'local' && values.sandbox !== 'docker')
    return usageError(`Unknown sandbox: ${values.sandbox}`);
  const runs = Number(values.runs);
  if (!Number.isInteger(runs) || runs < 1 || runs > 30) return usageError(`--runs must be 1 to 30.`);

  const skillDir = resolve(cwd, positionals[0]!);
  if (!(await stat(join(skillDir, 'SKILL.md')).catch(() => null)))
    return usageError(`No SKILL.md in ${positionals[0]}.`);
  let benchCase;
  try {
    benchCase = await loadCaseFile(resolve(cwd, values.case), values.case);
  } catch (e) {
    if (e instanceof TestSetError) return { code: 2, out: `${e.message}\n` };
    throw e;
  }

  const temp = await mkdtemp(join(tmpdir(), 'skill-lab-bench-'));
  let egress: Egress | undefined;
  try {
    let sampleRepo = values['sample-repo'] ? resolve(cwd, values['sample-repo']) : undefined;
    if (!sampleRepo && benchCase.repo) {
      sampleRepo = join(temp, 'sample');
      await gitFetchRepo(benchCase.repo.url, benchCase.repo.ref, sampleRepo);
    }
    if (values.sandbox === 'docker') egress = await startEgress();
    const out: BenchRun[] = [];
    for (let i = 0; i < runs; i++) {
      out.push(
        await runBench({
          case: benchCase,
          arm: values.arm,
          skill: { name: basename(skillDir), dir: skillDir },
          model: values.model,
          sampleRepo,
          ...(egress
            ? {
                sandbox: (ws) =>
                  dockerSandbox({
                    image: values.image!,
                    network: egress!.network,
                    proxy: egress!.proxy,
                    root: ws.root,
                    cwd: ws.cwd,
                  }),
              }
            : {}),
          ...(process.env['SKILL_LAB_CLAUDE'] ? { command: process.env['SKILL_LAB_CLAUDE'] } : {}),
        }),
      );
    }
    if (values.out) await writeFile(resolve(cwd, values.out), `${JSON.stringify(out, null, 2)}\n`);
    return { code: out.every((r) => r.status === 'ok' && r.passed) ? 0 : 1, out: formatBench(out) };
  } finally {
    await egress?.stop().catch(() => undefined);
    await rm(temp, { recursive: true, force: true });
  }
}
