import { mkdir, stat, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { caseFileText, importEvalDir } from '@skill-lab/test-sets';
import type { RunResult } from './index.js';

export const importUsage = `Usage: skill-lab import-evals <eval-dir> [--out <cases-dir>] [--force]

Reads \`claude plugin eval\` cases (prompt.md + graders/*.md, or case.yaml) and writes them as Skill Lab L4 cases.
Each file starts with a comment saying where it came from and what could not be carried over. Without --out it
only lists what would be imported. Scaffold scripts are never run or copied.

Options:
  --out <dir>    Folder to write <name>.yaml into, e.g. test-sets/<category>/v<n>/cases
  --force        Overwrite files that already exist
  -h, --help     Show this help

Exit codes: 0 at least one case imported, 1 none could be, 2 usage error.
`;

export async function runImportEvals(args: string[], cwd: string): Promise<RunResult> {
  let parsed;
  try {
    parsed = parseArgs({
      args,
      allowPositionals: true,
      options: { out: { type: 'string' }, force: { type: 'boolean' }, help: { type: 'boolean', short: 'h' } },
    });
  } catch (e) {
    return { code: 2, out: `${(e as Error).message}\n\n${importUsage}` };
  }
  const { values, positionals } = parsed;
  if (values.help) return { code: 0, out: importUsage };
  if (positionals.length !== 1) return { code: 2, out: importUsage };
  const evalDir = resolve(cwd, positionals[0]!);
  if (
    !(await stat(evalDir).then(
      (s) => s.isDirectory(),
      () => false,
    ))
  )
    return { code: 2, out: `Not a folder: ${positionals[0]}\n` };

  const { imported, rejected } = await importEvalDir(evalDir);
  const lines: string[] = [];
  const out = values.out ? resolve(cwd, values.out) : undefined;
  if (out) await mkdir(out, { recursive: true });
  for (const c of imported) {
    let where = '';
    if (out) {
      const file = join(out, `${c.case.name}.yaml`);
      const taken = await stat(file).then(
        () => true,
        () => false,
      );
      if (taken && !values.force) {
        where = ` (skipped: ${c.case.name}.yaml exists; --force overwrites)`;
      } else {
        await writeFile(file, caseFileText(c));
        where = ` → ${c.case.name}.yaml`;
      }
    }
    lines.push(`imported ${c.source}${where}: ${c.case.checks.length} checks`);
    for (const n of c.notes) lines.push(`  - ${n}`);
  }
  for (const r of rejected) {
    lines.push(`not imported ${r.source}: ${r.reason}`);
    for (const n of r.notes) lines.push(`  - ${n}`);
  }
  if (!imported.length && !rejected.length)
    lines.push('No eval cases found (a case is a folder with prompt.md or case.yaml).');
  if (imported.length && !out) lines.push('', 'Nothing written: pass --out <cases-dir> to write the files.');
  return { code: imported.length ? 0 : 1, out: `${lines.join('\n')}\n` };
}
