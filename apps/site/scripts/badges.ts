/**
 * Writes out/badges/<owner>/<repo>/<skill>.svg after `next build` (spec §13). Reads the same registry as the pages:
 * REGISTRY_DIR, else the repo's registry/. NEXT_PUBLIC_SITE_URL makes the report links absolute.
 */
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { readAllSkills, readIndex } from '@skill-lab/registry';
import { badgesFor } from '../src/lib/badge';

const site = resolve(import.meta.dirname, '..');
const registry = resolve(process.env['REGISTRY_DIR'] ?? join(site, '../../registry'));
const out = join(site, 'out', 'badges');
const siteUrl = (process.env['NEXT_PUBLIC_SITE_URL'] ?? '').replace(/\/$/, '');

const [records, index] = await Promise.all([readAllSkills(registry), readIndex(registry)]);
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
