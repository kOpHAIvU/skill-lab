import type { IngestReport } from './ingest.js';

/** Markdown for the ingest run's job summary. */
export function ingestSummary(r: IngestReport): string {
  const lines = ['# Skill Lab ingest', ''];
  if (!r.sources.length) lines.push('No source has opted in to Claude checks yet.');
  else {
    lines.push(
      '| Source | New runs | Pooled | Rejected | No results | Deleted | Waiting |',
      '|---|---|---|---|---|---|---|',
    );
    for (const s of r.sources) {
      lines.push(
        `| ${s.source} | ${s.new_runs} | ${s.ingested} | ${s.rejected.length} | ${s.no_results} | ${s.deleted} | ${s.waiting} |`,
      );
    }
    const rejected = r.sources.flatMap((s) => s.rejected.map((x) => `- ${s.source} run ${x.id}: ${x.reason}`));
    if (rejected.length) lines.push('', '## Rejected', '', ...rejected);
    lines.push('', `${r.pools.length} result file${r.pools.length === 1 ? '' : 's'} updated.`);
    if (r.baseline_runs) {
      lines.push(
        '',
        `${r.baseline_runs} "without skill" run${r.baseline_runs === 1 ? '' : 's'} added to shared baselines` +
          (r.held ? `; ${r.held} held as outliers for review (see \`held\` in registry/baselines/).` : '.'),
      );
    }
    lines.push('', '"Waiting" runs used a qualify.yml commit that is not in operator.yaml accepted_workflows.');
  }
  return `${lines.join('\n')}\n`;
}
