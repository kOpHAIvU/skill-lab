import 'server-only';
import { readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import data from '@/generated/rules.json';

export type Effect = 'blocks' | 'review' | 'info';
export type Severity = 'error' | 'warning' | 'info';

/** G0 and G1 rules as the checks run them, generated from their code by `npm run rules:data` (test fails if stale). */
export const MAX_WARNINGS: number = data.maxWarnings;
export const safetyRows = data.safety as readonly { id: string; effect: Effect }[];
export const lintRules = data.lint as readonly { id: string; severity: Severity; daily: boolean }[];

export interface TestSetRow {
  category: string;
  /** Version folders, newest first (`3`, `2`, …). Empty when the category has no published version yet. */
  versions: string[];
}

function testSetsDir(): string {
  return resolve(process.env['TEST_SETS_DIR'] ?? join(process.cwd(), '../../test-sets'));
}

const dirs = (path: string) => {
  try {
    return readdirSync(path, { withFileTypes: true })
      .filter((d) => d.isDirectory() && !d.name.startsWith('.'))
      .map((d) => d.name);
  } catch {
    return [];
  }
};

/** Categories and their versions from test-sets/<category>/<version>/ (spec §10.5). Nothing is published yet in P0. */
export function loadTestSets(): TestSetRow[] {
  const root = testSetsDir();
  return dirs(root)
    .sort()
    .map((category) => ({
      category,
      versions: dirs(join(root, category)).sort((a, b) => b.localeCompare(a, 'en', { numeric: true })),
    }));
}
