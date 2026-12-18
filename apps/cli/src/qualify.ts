/** `skill-lab qualify`: what qualify.yml runs (spec §10.2). Authors normally run it through the workflow. */
import { readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { loadRepoContext } from '@skill-lab/lint-core';
import { ConfigError, loadOperator, parseConfig, PlanError } from '@skill-lab/planner';
import { checkResults, qualify, summarize } from '@skill-lab/qualify';
import { buildBenchImage, CLAUDE_CODE_VERSION } from '@skill-lab/runner';
import { TEST_SETS_DIR } from '@skill-lab/test-sets';

/** registry/ in this checkout: qualify.yml checks Skill Lab out at the pinned commit, so baselines come from there. */
const REGISTRY_DIR = new URL('../../../registry/', import.meta.url);

export const qualifyUsage = `Usage: skill-lab qualify [options]

Runs the checks .skill-lab.yml asks for, as qualify.yml does: L0 for every skill, then the planned L1-L4 calls with
your own Claude credentials (ANTHROPIC_API_KEY or CLAUDE_CODE_OAUTH_TOKEN), within the config's budget.
L4 reuses shared baselines and stops cases early once the outcome is one-sided.

Options:
  --root <dir>          The repo with the skills (default: current folder)
  --config <file>       Config file (default: <root>/.skill-lab.yml)
  --dry-run             Print the plan and its estimate; nothing is sent to Claude
  --out <file>          Write results.json here (not written on a dry run)
  --summary <file>      Write the Markdown summary here instead of stdout
  --concurrency <n>     Claude runs at a time (default 4)
  --sandbox <kind>      Where L4 benchmark runs execute: local (default) or docker, a fresh container per run
                        behind an egress proxy (qualify.yml uses docker)
  --registry <dir>      Skill Lab registry with the shared baselines (default: the one in this checkout)
  -h, --help            Show this help

Exit codes: 0 done (see the summary for results), 2 usage or config error.
`;

export interface QualifyRun {
  code: number;
  out: string;
}

const env = (k: string) => process.env[k] || null;

export async function runQualify(args: string[], cwd = process.cwd()): Promise<QualifyRun> {
  let values;
  try {
    ({ values } = parseArgs({
      args,
      options: {
        root: { type: 'string' },
        config: { type: 'string' },
        'dry-run': { type: 'boolean' },
        out: { type: 'string' },
        summary: { type: 'string' },
        concurrency: { type: 'string' },
        sandbox: { type: 'string', default: 'local' },
        registry: { type: 'string' },
        help: { type: 'boolean', short: 'h' },
      },
    }));
  } catch (e) {
    return { code: 2, out: `${(e as Error).message}\n\n${qualifyUsage}` };
  }
  if (values.help) return { code: 0, out: qualifyUsage };
  const concurrency = values.concurrency === undefined ? 4 : Number(values.concurrency);
  if (!Number.isInteger(concurrency) || concurrency < 1 || concurrency > 16) {
    return { code: 2, out: `--concurrency must be a whole number from 1 to 16.\n\n${qualifyUsage}` };
  }
  if (values.sandbox !== 'local' && values.sandbox !== 'docker') {
    return { code: 2, out: `Unknown sandbox: ${values.sandbox}\n\n${qualifyUsage}` };
  }
  const benchImage = `skill-lab-bench:${CLAUDE_CODE_VERSION}`;
  const root = resolve(cwd, values.root ?? '.');
  const file = values.config ? resolve(cwd, values.config) : join(root, '.skill-lab.yml');

  let text: string;
  try {
    text = await readFile(file, 'utf8');
  } catch {
    return { code: 2, out: `Cannot read ${file}. qualify needs a .skill-lab.yml (spec §6.1).\n` };
  }
  try {
    const config = parseConfig(text);
    const dryRun = values['dry-run'] ?? false;
    const out = await qualify({
      root,
      config,
      operator: await loadOperator(),
      testSetsDir: process.env['SKILL_LAB_TEST_SETS'] ?? fileURLToPath(TEST_SETS_DIR),
      dryRun,
      today: new Date().toISOString().slice(0, 10),
      workflow: { repo: env('SKILL_LAB_WORKFLOW_REPO') ?? 'kOpHAIvU/skill-lab', sha: env('SKILL_LAB_WORKFLOW_SHA') },
      source: {
        repo: env('GITHUB_REPOSITORY'),
        commit: env('GITHUB_SHA'),
        run_id: env('GITHUB_RUN_ID'),
        run_attempt: env('GITHUB_RUN_ATTEMPT'),
      },
      env: process.env,
      concurrency,
      registryDir: values.registry ? resolve(cwd, values.registry) : fileURLToPath(REGISTRY_DIR),
      ...(values.sandbox === 'docker'
        ? {
            benchImage,
            buildBenchImage: () => buildBenchImage({ tag: benchImage, claudeCodeVersion: CLAUDE_CODE_VERSION }),
          }
        : {}),
      ...(process.env['SKILL_LAB_CLAUDE'] ? { command: process.env['SKILL_LAB_CLAUDE'] } : {}),
    });
    if (out.results && values.out) {
      const problems = checkResults(JSON.parse(JSON.stringify(out.results)));
      // Never sign a file ingest would reject; this would be a bug in Skill Lab, not in the author's skill.
      if (problems.length) throw new Error(`results.json does not match its schema:\n${problems.join('\n')}`);
      await writeFile(resolve(cwd, values.out), `${JSON.stringify(out.results, null, 2)}\n`);
    }
    const md = summarize(out, await loadRepoContext(root));
    if (values.summary) {
      await writeFile(resolve(cwd, values.summary), md);
      return { code: 0, out: '' };
    }
    return { code: 0, out: md };
  } catch (e) {
    if (e instanceof ConfigError || e instanceof PlanError) return { code: 2, out: `${e.message}\n` };
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return { code: 2, out: `${(e as Error).message}\n` };
    throw e;
  }
}
