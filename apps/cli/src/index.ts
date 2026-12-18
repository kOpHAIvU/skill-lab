/** `npx skill-lab lint | check` (spec §5.2, §8.4). Reads skills as text; never runs anything from them. */
import { writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import {
  findRepoRoot,
  findSkills,
  g1,
  lintSkill,
  loadRepoContext,
  loadSkill,
  repoRelative,
} from '@skill-lab/lint-core';
import type { Skill } from '@skill-lab/lint-core';
import { fixesFor, toPatch } from '@skill-lab/fixes';
import { screen } from '@skill-lab/safety';
import { failed, toGithub, toJson, toSarif, toText } from './report.js';
import type { Report, SkillReport } from './report.js';

export type { Report, SkillReport } from './report.js';

export const usage = `Usage: skill-lab <command> <path> [options]

Commands:
  lint <path>              G1 lint rules on one skill folder, or every skill under <path>
  check <path> --level 0   G0 safety screen and G1 lint (levels 1-4 arrive in later releases)

Options:
  --format <format>        text, json, sarif, or github (Actions annotations); default text
  --out <file>             Write the report to a file instead of stdout
  --fix-patch <file>       Write the mechanical fixes as a patch for \`git apply\`
  --root <dir>             Repo root for resolving references (default: nearest folder with .git)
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
        level: { type: 'string', default: '0' },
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
  const level = Number(values.level);
  if (command === 'check' && level !== 0) {
    return usageError(
      Number.isInteger(level) && level >= 1 && level <= 4
        ? `Level ${level} is not available yet; this release runs level 0 (G0 + G1).`
        : `Unknown level: ${values.level}`,
    );
  }

  const target = resolve(cwd, positionals[0] ?? '.');
  const dirs = await findSkills(target).catch(() => null);
  if (dirs === null) return usageError(`Cannot read ${positionals[0]}.`);
  if (!dirs.length) return usageError(`No SKILL.md at or under ${positionals[0]}.`);

  const root = values.root ? resolve(cwd, values.root) : await findRepoRoot(target, cwd);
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
  const report: Report = { command, level: 0, skills: reports };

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
