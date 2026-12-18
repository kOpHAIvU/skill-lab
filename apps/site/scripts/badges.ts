/**
 * Writes out/badges/<owner>/<repo>/<skill>.svg after `next build` (spec §13). Reads the same registry as the pages:
 * REGISTRY_DIR, else the repo's registry/. NEXT_PUBLIC_SITE_URL makes the report links absolute.
 */
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { readAllSkills, readIndex, type PoolFile } from '@skill-lab/registry';
import { shownVerdict } from '../src/lib/bench';
import { badgesFor } from '../src/lib/badge';

const site = resolve(import.meta.dirname, '..');
const registry = resolve(process.env['REGISTRY_DIR'] ?? join(site, '../../registry'));
const out = join(site, 'out', 'badges');
const siteUrl = (process.env['NEXT_PUBLIC_SITE_URL'] ?? '').replace(/\/$/, '');

/** registry/results/<hash>/<model>/<test-set>.json, newest first, as the report page reads them. */
async function pools(hash: string): Promise<PoolFile[]> {
  const dir = join(registry, 'results', hash);
  const files = await readdir(dir, { recursive: true }).catch(() => [] as string[]);
  const all = await Promise.all(
    files
      .filter((f) => f.endsWith('.json'))
      .map(async (f) => JSON.parse(await readFile(join(dir, f), 'utf8')) as PoolFile),
  );
  return all.sort((a, b) => b.updated_at.localeCompare(a.updated_at));
}

const [stored, index] = await Promise.all([readAllSkills(registry), readIndex(registry)]);
// The badge shows the same verdict as the report: L0 combined with G2 and G3.
const records = await Promise.all(
  stored.map(async (r) => ({ ...r, verdict: shownVerdict(r.verdict, await pools(r.hash)) })),
);
const models = new Map(index.skills.flatMap((s) => (s.model ? [[s.hash, s.model] as const] : [])));
const badges = badgesFor(records, models, siteUrl);

await rm(out, { recursive: true, force: true });
for (const { path, svg } of badges) {
  const file = join(site, 'out', path);
  if (!file.startsWith(out)) throw new Error(`badge path escapes out/badges: ${path}`);
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, svg);
}
console.warn(`badges: wrote ${badges.length} to ${out}`);
