import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, posix } from 'node:path';
import type { Operator } from '@skill-lab/planner';
import { checkResults, type BenchStepResult, type Results, type TriggerStepResult } from '@skill-lab/qualify';
import {
  readBaseline,
  readPool,
  readRuns,
  readSources,
  writeBaseline,
  writePool,
  writeRuns,
  type BaselineFile,
  type BaselineRun,
  type PoolFile,
  type PooledBenchRun,
  type PoolScore,
  type PooledRun,
  type RecordFix,
  type RunEntry,
  type RunsFile,
  type Source,
} from '@skill-lab/registry';
import { scoreTrigger, triggerFixes, type TriggerScore } from '@skill-lab/scoring';
import { loadTestSet, type TestSet } from '@skill-lab/test-sets';
import { poolBenchScore } from './bench-score.js';
import type { ApiRun, GitHubApi } from './github.js';

/** The workflow whose signatures ingest trusts, as `gh attestation verify --signer-workflow` takes it. */
export const SIGNER_REPO = 'kOpHAIvU/skill-lab';
export const SIGNER_WORKFLOW = `${SIGNER_REPO}/.github/workflows/qualify.yml`;

/** This many deleted runs for one skill version mark its results as disputed (spec §9.3). */
export const DISPUTED_AT = 2;

export interface IngestOptions {
  registry: string;
  testSets: string;
  operator: Operator;
  github: GitHubApi;
  now: Date;
  /** Only this owner/repo. */
  only?: string;
  signerRepo?: string;
}

export interface SourceReport {
  source: string;
  new_runs: number;
  ingested: number;
  rejected: { id: number; reason: string }[];
  no_results: number;
  deleted: number;
  waiting: number;
  baseline_runs: number;
  held: number;
}

export interface IngestReport {
  sources: SourceReport[];
  /** Pool files written, as `<hash>/<model>/<test-set>`. */
  pools: string[];
  /** "Without skill" runs added to shared baselines, and how many of them were held as outliers. */
  baseline_runs: number;
  held: number;
}

/** A baseline needs this many usable runs before outliers are judged against it. */
export const OUTLIER_MIN_RUNS = 10;
/** Runs further than this many standard deviations from the pool, in cost or time, are held for review (spec §16). */
export const OUTLIER_SD = 3;

/** Why a new baseline run is an outlier against the usable runs already pooled, or undefined. */
export function outlierReason(
  run: Pick<BaselineRun, 'cost_usd' | 'duration_ms'>,
  pool: BaselineRun[],
): string | undefined {
  const usable = pool.filter((r) => r.status === 'ok' && !r.held);
  if (usable.length < OUTLIER_MIN_RUNS) return undefined;
  const check = (label: string, value: number | null, values: number[]) => {
    if (value === null || values.length < OUTLIER_MIN_RUNS) return undefined;
    const mean = values.reduce((a, b) => a + b, 0) / values.length;
    const sd = Math.sqrt(values.reduce((a, b) => a + (b - mean) ** 2, 0) / (values.length - 1));
    if (sd === 0 || Math.abs(value - mean) <= OUTLIER_SD * sd) return undefined;
    return `${label} ${value} is more than ${OUTLIER_SD} SD from the pool mean ${mean.toFixed(3)} (SD ${sd.toFixed(3)}).`;
  };
  return (
    check(
      'cost_usd',
      run.cost_usd,
      usable.flatMap((r) => (r.cost_usd === null ? [] : [r.cost_usd])),
    ) ??
    check(
      'duration_ms',
      run.duration_ms,
      usable.map((r) => r.duration_ms),
    )
  );
}

function pooledBench(source: string, entry: RunEntry, step: BenchStepResult): PooledBenchRun[] {
  return step.cases.flatMap((c) =>
    c.runs.map((r) => {
      const failed = r.checks.filter((k) => k.status === 'fail').map((k) => k.label);
      return {
        source,
        run_id: entry.id,
        attempt: entry.attempt,
        case: c.name,
        arm: r.arm,
        status: r.status,
        passed: r.passed,
        cost_usd: r.cost_usd,
        duration_ms: r.duration_ms,
        ...(r.arm === 'with' ? { skill_used: r.skills_used.length > 0 } : {}),
        ...(failed.length ? { failed_checks: failed } : {}),
        ...(c.stopped_at !== null ? { stopped_at: c.stopped_at } : {}),
      };
    }),
  );
}

const ourRun = (signerRepo: string) => (r: ApiRun) =>
  (r.referenced_workflows ?? []).find((w) => w.path.startsWith(`${signerRepo}/.github/workflows/qualify.yml@`));

const key = (id: number, attempt: number) => `${id}#${attempt}`;

export function toScore(s: TriggerScore): PoolScore {
  return {
    status: s.status,
    recall: s.recall,
    precision: s.precision,
    tp: s.tp,
    fn: s.fn,
    fp: s.fp,
    tn: s.tn,
    thresholds: s.thresholds,
    flaky: s.prompts.filter((p) => p.flaky).map((p) => p.id),
    prompts: s.prompts.map((p) => ({
      id: p.id,
      text: p.text,
      should: p.should,
      runs: p.runs,
      fired: p.fired,
      excluded: p.excluded,
      outcome: p.outcome,
      ...(p.instead ? { instead: p.instead } : {}),
    })),
  };
}

/** Why a downloaded results.json cannot be pooled, or null when it can. */
export function rejectReason(results: unknown, owner: string, repo: string, entry: RunEntry): string | null {
  const problems = checkResults(results);
  if (problems.length) return `results.json does not match its schema: ${problems.slice(0, 3).join('; ')}`;
  const r = results as Results;
  if (r.source.repo !== `${owner}/${repo}`) return `results.json names ${r.source.repo ?? 'no repo'}, not this repo`;
  if (r.source.run_id !== String(entry.id))
    return `results.json names run ${r.source.run_id ?? 'none'}, not ${entry.id}`;
  if (r.source.run_attempt !== String(entry.attempt)) return `results.json is from another attempt of this run`;
  if (r.workflow.sha !== entry.workflow_sha) return 'results.json names another qualify.yml commit than the run used';
  return null;
}

function pooled(source: string, entry: RunEntry, step: TriggerStepResult): PooledRun[] {
  return step.runs.map((x) => ({
    source,
    run_id: entry.id,
    attempt: entry.attempt,
    prompt: x.prompt,
    status: x.status,
    ...(x.choice ? { choice: x.choice } : {}),
    cost_usd: x.cost_usd,
  }));
}

/**
 * One pass of the hourly ingest (spec §9.3, §10.4) over every source that opted in: records each qualify.yml run it
 * sees, marks runs that disappeared as deleted, verifies and pools new signed results, and rescores what changed.
 */
export async function ingest(o: IngestOptions): Promise<IngestReport> {
  const signerRepo = o.signerRepo ?? SIGNER_REPO;
  const signer = `${signerRepo}/.github/workflows/qualify.yml`;
  const accepted = new Set(o.operator.accepted_workflows ?? []);
  const now = o.now.toISOString();
  const sources = (await readSources(o.registry)).sources.filter(
    (s: Source) => s.opted_in_benchmark && (!o.only || `${s.owner}/${s.repo}` === o.only),
  );
  // Several sources can list the same repo (different paths); its runs are one history.
  const repos = [...new Map(sources.map((s) => [`${s.owner}/${s.repo}`, s])).values()];
  const report: IngestReport = { sources: [], pools: [], baseline_runs: 0, held: 0 };
  const touched = new Map<string, { hash: string; model: string; test_set: string }>();
  const sets = new Map<string, TestSet>();
  const testSet = async (id: string) => {
    let set = sets.get(id);
    if (!set) {
      const [category, version] = id.split('@');
      set = await loadTestSet(o.testSets, category ?? '', Number(version));
      sets.set(id, set);
    }
    return set;
  };

  for (const { owner, repo } of repos) {
    const source = `${owner}/${repo}`;
    const rep: SourceReport = {
      source,
      new_runs: 0,
      ingested: 0,
      rejected: [],
      no_results: 0,
      deleted: 0,
      waiting: 0,
      baseline_runs: 0,
      held: 0,
    };
    report.sources.push(rep);
    const file: RunsFile = await readRuns(o.registry, owner, repo);
    const byKey = new Map(file.runs.map((r) => [key(r.id, r.attempt), r]));
    const listed = await o.github.listRuns(owner, repo);
    const seenNow = new Set<string>();
    const status = new Map<string, ApiRun>();

    for (const run of listed.runs) {
      const ref = ourRun(signerRepo)(run);
      if (!ref) continue;
      const k = key(run.id, run.run_attempt);
      seenNow.add(k);
      status.set(k, run);
      const entry = byKey.get(k);
      if (entry) {
        entry.last_seen = now;
        if (entry.state === 'deleted') entry.state = 'seen';
        continue;
      }
      const fresh: RunEntry = {
        id: run.id,
        attempt: run.run_attempt,
        workflow_sha: ref.sha,
        head_sha: run.head_sha,
        created_at: run.created_at,
        first_seen: now,
        last_seen: now,
        state: 'seen',
      };
      file.runs.push(fresh);
      byKey.set(k, fresh);
      rep.new_runs += 1;
    }

    // A run seen before and missing now is checked directly: older runs may just be past the listed pages.
    for (const entry of file.runs) {
      if (seenNow.has(key(entry.id, entry.attempt)) || entry.state === 'deleted') continue;
      if (!(await o.github.runExists(owner, repo, entry.id))) {
        entry.state = 'deleted';
        entry.reason = `Not found on ${now.slice(0, 10)}; it was seen on ${entry.first_seen.slice(0, 10)}.`;
        entry.last_seen = now;
        rep.deleted += 1;
      }
    }

    for (const entry of file.runs) {
      if (entry.state !== 'seen') continue;
      const run = status.get(key(entry.id, entry.attempt));
      if (!run || run.status !== 'completed') continue;
      if (!accepted.has(entry.workflow_sha)) {
        // Kept as seen: it is pooled once the operator accepts that commit, or stays out if never.
        entry.reason = `qualify.yml at ${entry.workflow_sha.slice(0, 7)} is not an accepted commit (operator.yaml).`;
        rep.waiting += 1;
        continue;
      }
      const dir = await mkdtemp(join(tmpdir(), 'skill-lab-ingest-'));
      try {
        const path = await o.github.downloadResults(owner, repo, entry.id, dir);
        if (!path) {
          entry.state = 'no-results';
          entry.reason =
            run.conclusion === 'success' ? 'No results artifact (dry run).' : `Run ended: ${run.conclusion}.`;
          rep.no_results += 1;
          continue;
        }
        const bad = await o.github.verify(path, owner, repo, signer);
        let reason = bad ? `Attestation did not verify: ${bad}` : null;
        let results: Results | undefined;
        if (!reason) {
          try {
            const value: unknown = JSON.parse(await readFile(path, 'utf8'));
            reason = rejectReason(value, owner, repo, entry);
            if (!reason) results = value as Results;
          } catch (e) {
            reason = `results.json is not valid JSON: ${(e as Error).message}`;
          }
        }
        if (!results || reason) {
          entry.state = 'rejected';
          entry.reason = (reason ?? 'unknown').slice(0, 500);
          rep.rejected.push({ id: entry.id, reason: entry.reason });
          continue;
        }

        const hashes: string[] = [];
        const emptyPool = (s: Results['skills'][number], model: string, set: TestSet): PoolFile => ({
          version: 1,
          hash: s.hash,
          skill: posix.basename(s.path),
          path: s.path,
          model,
          test_set: set.id,
          runs: [],
          quick: [],
          score: toScore(scoreTrigger(posix.basename(s.path), set.prompts, [], { thresholds: set.thresholds.g2 })),
          fixes: [],
          updated_at: now,
        });
        const sameRun = (x: { source: string; run_id: number; attempt: number }) =>
          x.source === source && x.run_id === entry.id && x.attempt === entry.attempt;
        for (const s of results.skills) {
          hashes.push(s.hash);
          for (const [field, step] of [
            ['runs', s.trigger],
            ['quick', s.quick_trigger],
          ] as const) {
            if (!step) continue;
            const set = await testSet(step.test_set).catch(() => undefined);
            if (!set) continue;
            const pool =
              (await readPool(o.registry, s.hash, step.model, step.test_set)) ?? emptyPool(s, step.model, set);
            // The same run and attempt is pooled once, however often it is ingested.
            if (!pool[field].some(sameRun)) pool[field].push(...pooled(source, entry, step));
            if (s.review?.model === step.model && s.review.fixes) {
              pool.fixes = [
                ...pool.fixes.filter((f) => f.source !== 'L1'),
                ...(s.review.fixes as RecordFix[]).map((f) => ({ ...f })),
              ];
            }
            await writePool(o.registry, pool);
            touched.set(`${s.hash}/${step.model}/${step.test_set}`, {
              hash: s.hash,
              model: step.model,
              test_set: step.test_set,
            });
          }

          // L4: both arms into the skill's pool; "without skill" runs also into the shared baselines (spec §10.3).
          const bench = s.benchmark;
          const set = bench ? await testSet(bench.test_set).catch(() => undefined) : undefined;
          if (bench && set) {
            const pool =
              (await readPool(o.registry, s.hash, bench.model, bench.test_set)) ?? emptyPool(s, bench.model, set);
            pool.bench_runs ??= [];
            if (!pool.bench_runs.some(sameRun)) pool.bench_runs.push(...pooledBench(source, entry, bench));
            await writePool(o.registry, pool);
            touched.set(`${s.hash}/${bench.model}/${bench.test_set}`, {
              hash: s.hash,
              model: bench.model,
              test_set: bench.test_set,
            });
            for (const c of bench.cases) {
              const without = c.runs.filter((r) => r.arm === 'without');
              if (!without.length || !set.cases.some((x) => x.name === c.name)) continue;
              const base: BaselineFile = (await readBaseline(o.registry, bench.model, bench.test_set, c.name)) ?? {
                version: 1,
                model: bench.model,
                test_set: bench.test_set,
                case: c.name,
                runs: [],
                updated_at: now,
              };
              if (base.runs.some(sameRun)) continue;
              for (const r of without) {
                const run: BaselineRun = {
                  source,
                  run_id: entry.id,
                  attempt: entry.attempt,
                  workflow_version: bench.workflow_version,
                  created_at: results.created_at,
                  status: r.status,
                  passed: r.passed,
                  cost_usd: r.cost_usd,
                  duration_ms: r.duration_ms,
                };
                const held =
                  r.status === 'ok'
                    ? outlierReason(
                        run,
                        base.runs.filter((x) => x.workflow_version === bench.workflow_version),
                      )
                    : undefined;
                if (held) {
                  run.held = held;
                  rep.held += 1;
                  report.held += 1;
                }
                base.runs.push(run);
                rep.baseline_runs += 1;
                report.baseline_runs += 1;
              }
              base.updated_at = now;
              await writeBaseline(o.registry, base);
            }
          }
        }
        entry.state = 'ingested';
        delete entry.reason;
        entry.hashes = [...new Set(hashes)].sort();
        rep.ingested += 1;
      } finally {
        await rm(dir, { recursive: true, force: true });
      }
    }
    file.runs.sort((a, b) => a.id - b.id || a.attempt - b.attempt);
    await writeRuns(o.registry, file);
  }

  // Rescore every pool, since a deletion in any source can change whether one is disputed.
  const deleted = await deletedRuns(o.registry);
  for (const p of await listPools(o.registry)) {
    const pool = await readPool(o.registry, p.hash, p.model, p.test_set);
    if (!pool) continue;
    const set = await testSet(pool.test_set).catch(() => undefined);
    if (!set) continue;
    const full = scoreTrigger(pool.skill, set.prompts, pool.runs, { thresholds: set.thresholds.g2 });
    const where = { file: `${pool.path}/SKILL.md` };
    const next: PoolFile = {
      ...pool,
      score: toScore(full),
      fixes: [
        ...pool.fixes.filter((f) => f.source === 'L1'),
        ...(pool.runs.length ? triggerFixes(full, where) : []),
      ] as RecordFix[],
    };
    const bench = await poolBenchScore(
      o.registry,
      pool,
      set.cases.map((c) => c.name),
    );
    if (bench) next.bench_score = bench;
    else delete next.bench_score;
    if (pool.quick.length) {
      const quick = scoreTrigger(pool.skill, set.prompts, pool.quick, { kind: 'quick', thresholds: set.thresholds.g2 });
      next.quick_score = toScore(quick);
      if (!pool.runs.length) next.fixes.push(...(triggerFixes(quick, where) as RecordFix[]));
    }
    const sourcesInPool = new Set([...pool.runs, ...pool.quick].map((r) => r.source));
    const lost = deleted.filter((d) => sourcesInPool.has(d.source) && (!d.hashes || d.hashes.includes(pool.hash)));
    if (lost.length) next.deleted_runs = lost.length;
    else delete next.deleted_runs;
    if (lost.length >= DISPUTED_AT) next.disputed = true;
    else delete next.disputed;
    const changed = JSON.stringify({ ...next, updated_at: '' }) !== JSON.stringify({ ...pool, updated_at: '' });
    if (changed || touched.has(`${p.hash}/${p.model}/${p.test_set}`)) {
      next.updated_at = now;
      await writePool(o.registry, next);
      report.pools.push(`${p.hash}/${p.model}/${p.test_set}`);
    }
  }
  return report;
}

/** Every deleted run across all sources, with the hashes it had produced, if it was ingested before it went. */
async function deletedRuns(registry: string): Promise<{ source: string; hashes?: string[] }[]> {
  const out: { source: string; hashes?: string[] }[] = [];
  let files: string[] = [];
  try {
    files = (await readdir(join(registry, 'runs'), { recursive: true })).filter((f) => f.endsWith('.json'));
  } catch {
    return out;
  }
  for (const f of files) {
    const [owner, name] = f
      .replace(/\\/g, '/')
      .replace(/\.json$/, '')
      .split('/');
    if (!owner || !name) continue;
    const file = await readRuns(registry, owner, name);
    for (const r of file.runs) {
      if (r.state === 'deleted') out.push({ source: `${owner}/${name}`, ...(r.hashes ? { hashes: r.hashes } : {}) });
    }
  }
  return out;
}

async function listPools(registry: string): Promise<{ hash: string; model: string; test_set: string }[]> {
  let files: string[] = [];
  try {
    files = (await readdir(join(registry, 'results'), { recursive: true })).filter((f) => f.endsWith('.json'));
  } catch {
    return [];
  }
  const out: { hash: string; model: string; test_set: string }[] = [];
  for (const f of files.sort()) {
    const text = await readFile(join(registry, 'results', f), 'utf8');
    const p = JSON.parse(text) as PoolFile;
    out.push({ hash: p.hash, model: p.model, test_set: p.test_set });
  }
  return out;
}
