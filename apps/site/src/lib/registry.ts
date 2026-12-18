import 'server-only';
import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { IndexFile, PoolFile, SkillRecord } from '@skill-lab/registry';

/**
 * The registry the site is built from: REGISTRY_DIR, else the repo's registry/ folder. Read at build time only;
 * CI has already checked every file against its schema (npm run registry:check).
 */
export function registryDir(): string {
  return resolve(process.env['REGISTRY_DIR'] ?? join(process.cwd(), '../../registry'));
}

export function loadIndex(): IndexFile {
  return JSON.parse(readFileSync(join(registryDir(), 'index.json'), 'utf8')) as IndexFile;
}

const HASH = /^[0-9a-f]{64}$/;

export function loadRecord(hash: string): SkillRecord | undefined {
  if (!HASH.test(hash)) return undefined;
  try {
    return JSON.parse(readFileSync(join(registryDir(), 'skills', `${hash}.json`), 'utf8')) as SkillRecord;
  } catch {
    return undefined;
  }
}

export function loadAllRecords(): SkillRecord[] {
  let names: string[] = [];
  try {
    names = readdirSync(join(registryDir(), 'skills'));
  } catch {
    return [];
  }
  return names
    .filter((n) => HASH.test(n.replace(/\.json$/, '')))
    .map((n) => loadRecord(n.replace(/\.json$/, '')))
    .filter((r): r is SkillRecord => r !== undefined);
}

/** Other versions seen at any of this record's places (same owner, repo and folder), newest first. */
export function versionsOf(record: SkillRecord, all: readonly SkillRecord[]): SkillRecord[] {
  const places = new Set(record.locations.map((l) => `${l.owner}/${l.repo}/${l.path}`.toLowerCase()));
  return all
    .filter((r) => r.locations.some((l) => places.has(`${l.owner}/${l.repo}/${l.path}`.toLowerCase())))
    .sort((a, b) => latest(b).localeCompare(latest(a)));
}

const latest = (r: SkillRecord) => r.locations.reduce((m, l) => (l.last_seen > m ? l.last_seen : m), '');

/** Pooled trigger results for one skill version: registry/results/<hash>/<model>/<test-set>.json, newest first. */
export function loadPools(hash: string): PoolFile[] {
  if (!HASH.test(hash)) return [];
  const dir = join(registryDir(), 'results', hash);
  let models: string[];
  try {
    models = readdirSync(dir);
  } catch {
    return [];
  }
  const pools: PoolFile[] = [];
  for (const model of models) {
    for (const name of readdirSync(join(dir, model)).filter((n) => n.endsWith('.json'))) {
      pools.push(JSON.parse(readFileSync(join(dir, model, name), 'utf8')) as PoolFile);
    }
  }
  return pools.sort((a, b) => b.updated_at.localeCompare(a.updated_at));
}
