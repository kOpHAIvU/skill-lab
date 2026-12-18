import type { PoolFile, SkillRecord, Verdict } from '@skill-lab/registry';
import { shownVerdict } from './bench';

export interface CompareEntry {
  record: SkillRecord;
  pool: PoolFile;
  verdict: Verdict;
}

export interface CompareGroup {
  test_set: string;
  model: string;
  entries: CompareEntry[];
  /** Case names in the order they first appear across the entries' benchmark scores. */
  cases: string[];
}

const rank: Record<Verdict, number> = {
  Qualified: 0,
  Validated: 1,
  Inconclusive: 2,
  'Not qualified': 3,
  Invalid: 4,
  Unsafe: 5,
};

/**
 * Groups skill versions by test set and model (spec §13 Compare): only results on the same test set, model and shared
 * baseline are comparable. Within a skill name only the newest version with results there is kept. Entries are ordered
 * by verdict, then by benchmark delta, then by name; groups by test set, then model.
 */
export function compareGroups(
  records: readonly SkillRecord[],
  poolsOf: (hash: string) => readonly PoolFile[],
): CompareGroup[] {
  const groups = new Map<string, Map<string, CompareEntry>>();
  for (const record of records) {
    const all = poolsOf(record.hash);
    for (const pool of all) {
      if (!pool.runs.length && !pool.bench_score) continue;
      const key = `${pool.test_set}\u0000${pool.model}`;
      const byName = groups.get(key) ?? new Map<string, CompareEntry>();
      groups.set(key, byName);
      const current = byName.get(record.name);
      if (current && current.pool.updated_at >= pool.updated_at) continue;
      byName.set(record.name, { record, pool, verdict: shownVerdict(record.verdict, all) });
    }
  }
  return [...groups.entries()]
    .map(([key, byName]) => {
      const [test_set, model] = key.split('\u0000') as [string, string];
      const entries = [...byName.values()].sort(
        (a, b) =>
          rank[a.verdict] - rank[b.verdict] ||
          (b.pool.bench_score?.delta ?? -Infinity) - (a.pool.bench_score?.delta ?? -Infinity) ||
          a.record.name.localeCompare(b.record.name),
      );
      const cases = [...new Set(entries.flatMap((e) => e.pool.bench_score?.cases.map((c) => c.name) ?? []))];
      return { test_set, model, entries, cases };
    })
    .sort((a, b) => a.test_set.localeCompare(b.test_set) || a.model.localeCompare(b.model));
}
