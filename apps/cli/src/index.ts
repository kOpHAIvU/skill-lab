/** `npx skill-lab lint | check` (spec §5.2, §8.4). Reads skills as text; never runs anything from them. */
import { readFile, writeFile } from 'node:fs/promises';
import { join, relative, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import {
  findRepoRoot,
  findSkills,
  g1,
  lintSkill,
  loadRepoContext,
  loadSkill,
  repoRelative,
  estimateTokens,
} from '@skill-lab/lint-core';
import type { Skill } from '@skill-lab/lint-core';
import { fixesFor, toPatch } from '@skill-lab/fixes';
import { screen } from '@skill-lab/safety';
import { ConfigError, DEFAULTS, formatPlan, loadOperator, parseConfig, plan, PlanError } from '@skill-lab/planner';
import type { Config, Level } from '@skill-lab/planner';
import { runReview } from '@skill-lab/review';
import { prepareWorkspace } from '@skill-lab/runner';
import { currentTestSets, TEST_SETS_DIR } from '@skill-lab/test-sets';
import { fileURLToPath } from 'node:url';
import { failed, toGithub, toJson, toSarif, toText } from './report.js';
import { runBenchCommand } from './bench.js';
import { runImportEvals } from './import-evals.js';
import { runQualify } from './qualify.js';
import type { Report, SkillReport } from './report.js';

export type { Report, SkillReport } from './report.js';

export const usage = `Usage: skill-lab <command> <path> [options]

Commands:
  lint <path>              G1 lint rules on one skill folder, or every skill under <path>
  check <path> --level 0   G0 safety screen and G1 lint
  check <path> --level 1 --model <model>
                           Also runs the L1 review: one Claude call per skill, with your own claude login or key
  qualify [--dry-run]      Run what .skill-lab.yml asks for, as qualify.yml does; see skill-lab qualify --help
  bench <skill> --case <file> --model <model>
                           Run one L4 benchmark case; see skill-lab bench --help
  import-evals <eval-dir> [--out <cases-dir>]
                           Turn \`claude plugin eval\` cases into L4 cases; see skill-lab import-evals --help
  check <path> --level 1-4 --dry-run
                           Print the plan for Claude checks (runs, tokens, estimated cost); spends nothing

Options:
  --format <format>        text, json, sarif, or github (Actions annotations); default text
  --out <file>             Write the report to a file instead of stdout
  --fix-patch <file>       Write the mechanical fixes as a patch for \`git apply\`
  --root <dir>             Repo root for resolving references (default: nearest folder with .git)
  --config <file>          .skill-lab.yml to read (default: the one at the repo root, if any)
  --level <0-4>            Check level (default: the config's level, else 0)
  --dry-run                Plan only: no Claude call is made
  --model <model>          Model for the L1 review (default: the operator's reference model, once chosen)
  -h, --help               Show this help

Exit codes: 0 every gate passed, 1 a gate failed, 2 usage error.
`;

export interface RunResult {
  code: number;
  out: string;
}

const FORMATS = ['text', 'json', 'sarif', 'github'] as const;
type Format = (typeof FORMATS)[number];

const usageError = (message: string): RunResult => ({ code: 2, out: `${message}\n\n${usage}` });

export async function run(args: string[], cwd = process.cwd()): Promise<RunResult> {
  const [command, ...rest] = args;
  if (!command || command === '--help' || command === '-h') return { code: 0, out: usage };
  if (command === 'qualify') return runQualify(rest, cwd);
  if (command === 'bench') return runBenchCommand(rest, cwd);
  if (command === 'import-evals') return runImportEvals(rest, cwd);
  if (command !== 'lint' && command !== 'check') return usageError(`Unknown command: ${command}`);

  let parsed;
  try {
    parsed = parseArgs({
      args: rest,
      allowPositionals: true,
      options: {
        format: { type: 'string', default: 'text' },
        out: { type: 'string' },
        'fix-patch': { type: 'string' },
        root: { type: 'string' },
        level: { type: 'string' },
        config: { type: 'string' },
        'dry-run': { type: 'boolean' },
        model: { type: 'string' },
        help: { type: 'boolean', short: 'h' },
      },
    });
  } catch (e) {
    return usageError((e as Error).message);
  }
  const { values, positionals } = parsed;
  if (values.help) return { code: 0, out: usage };
  if (positionals.length !== 1) return usageError(`${command} takes one path.`);
  const format = values.format as Format;
  if (!FORMATS.includes(format)) return usageError(`Unknown format: ${values.format}`);
  const flagLevel = values.level === undefined ? undefined : Number(values.level);
  if (flagLevel !== undefined && !(Number.isInteger(flagLevel) && flagLevel >= 0 && flagLevel <= 4)) {
    return usageError(`Unknown level: ${values.level}`);
  }
  if (command === 'lint' && (values['dry-run'] || (flagLevel ?? 0) > 0 || values.model)) {
    return usageError('lint runs G1 only; use check for levels, --model and --dry-run.');
  }

  const target = resolve(cwd, positionals[0] ?? '.');
  const dirs = await findSkills(target).catch(() => null);
  if (dirs === null) return usageError(`Cannot read ${positionals[0]}.`);
  if (!dirs.length) return usageError(`No SKILL.md at or under ${positionals[0]}.`);

  const root = values.root ? resolve(cwd, values.root) : await findRepoRoot(target, cwd);

  let config: Config | undefined;
  try {
    const file = values.config ? resolve(cwd, values.config) : join(root, '.skill-lab.yml');
    const text = await readFile(file, 'utf8').catch((e: NodeJS.ErrnoException) => {
      if (e.code === 'ENOENT' && !values.config) return undefined;
      throw new ConfigError([`Cannot read ${relative(cwd, file) || file}.`]);
    });
    if (text !== undefined) config = parseConfig(text);
  } catch (e) {
    if (e instanceof ConfigError) return { code: 2, out: `${e.message}\n` };
    throw e;
  }
  const level = (flagLevel ?? config?.level ?? 0) as Level;
  if (command === 'check' && level > 1 && !values['dry-run']) {
    return usageError(
      `Level ${level} needs trigger or benchmark runs, which this release cannot do yet. Use --dry-run to see the plan and its cost, or --level 1 for the review.`,
    );
  }
  let reviewModel: string | undefined;
  if (command === 'check' && level === 1 && !values['dry-run']) {
    reviewModel = values.model ?? (await loadOperator()).reference_model ?? undefined;
    if (!reviewModel) {
      return usageError('Level 1 needs a model: pass --model, since the reference model is not chosen yet.');
    }
  }
  const repo = await loadRepoContext(root);
  const skills = await Promise.all(dirs.map((d) => loadSkill(root, repoRelative(root, d))));
  // The other skills in this run are the competition set for dup/* (spec §8.3).
  repo.known = skills.map((s) => ({ id: s.dir, hash: s.hash, description: describe(s) }));

  const reports: SkillReport[] = skills.map((skill) => {
    const own = { ...repo, known: (repo.known ?? []).filter((k) => k.id !== skill.dir) };
    const lint = lintSkill(skill, own);
    const g0 = command === 'check' ? screen(skill) : undefined;
    const findings = [...(g0?.findings ?? []), ...lint];
    return {
      dir: skill.dir,
      hash: skill.hash,
      ...(g0 ? { g0: g0.status } : {}),
      g1: g1(lint),
      findings,
      fixes: fixesFor(skill, findings),
    };
  });
  if (reviewModel) {
    // One call per skill, one after another; an Unsafe skill never reaches Claude (spec §10.2 step 2).
    for (const [i, r] of reports.entries()) {
      const skill = skills[i];
      if (!skill) continue;
      if (r.g0 === 'unsafe') {
        r.l1 = { status: 'refused', error: 'Unsafe skills never reach Claude.', cost_usd: null };
        continue;
      }
      const workspace = await prepareWorkspace({ skills: [] });
      try {
        const done = await runReview({
          skill,
          findings: r.findings,
          model: reviewModel,
          workspace,
          ...(process.env['SKILL_LAB_CLAUDE'] ? { command: process.env['SKILL_LAB_CLAUDE'] } : {}),
        });
        r.fixes.push(...done.fixes);
        r.l1 = done.review
          ? { status: 'done', fixes: done.fixes.length, dropped: done.review.dropped, cost_usd: done.cost_usd }
          : { status: 'failed', error: done.error ?? 'No review.', cost_usd: done.cost_usd };
      } finally {
        await workspace.cleanup();
      }
    }
  }
  const report: Report = { command, level: reviewModel ? 1 : 0, skills: reports };

  if (values['dry-run']) {
    const cfg: Config = {
      ...(config ?? { skills: [], ...DEFAULTS, models: {}, budget: { ...DEFAULTS.budget } }),
      level,
    };
    try {
      const p = plan({
        config: cfg,
        skills: skills.map((s, i) => ({
          path: s.dir,
          tokens: estimateTokens(s.skillMd),
          g0: reports[i]?.g0 ?? 'pass',
          g1_passed: reports[i]?.g1.passed ?? false,
          category: cfg.skills.find((c) => c.path.replace(/\/+$/, '') === s.dir)?.category,
        })),
        testSets: await currentTestSets(process.env['SKILL_LAB_TEST_SETS'] ?? fileURLToPath(TEST_SETS_DIR)),
        operator: await loadOperator(),
        today: new Date().toISOString().slice(0, 10),
      });
      return { code: 0, out: format === 'json' ? `${JSON.stringify(p, null, 2)}\n` : formatPlan(p) };
    } catch (e) {
      if (e instanceof PlanError) return { code: 2, out: `${e.message}\n` };
      throw e;
    }
  }

  if (values['fix-patch']) {
    const byFile = new Map(
      skills.flatMap((s) => s.files.map((f) => [`${s.dir}/${f.path}`, f.content] as [string, string])),
    );
    const patch = toPatch(
      reports.flatMap((r) => r.fixes),
      (file) => byFile.get(file),
    );
    await writeFile(resolve(cwd, values['fix-patch']), patch);
  }

  const render = { text: toText, json: toJson, sarif: toSarif, github: toGithub }[format];
  const text = render(report);
  const code = failed(report) ? 1 : 0;
  if (values.out) {
    await writeFile(resolve(cwd, values.out), text);
    return { code, out: '' };
  }
  return { code, out: text };
}

function describe(skill: Skill): string {
  const d = skill.frontmatter.data['description'];
  return typeof d === 'string' ? d : '';
}
