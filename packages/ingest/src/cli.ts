/** `tsx packages/ingest/src/cli.ts [--only owner/repo] [--summary file]`: one ingest pass over registry/. */
import { writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { loadOperator } from '@skill-lab/planner';
import { TEST_SETS_DIR } from '@skill-lab/test-sets';
import { ghCli } from './github.js';
import { ingest } from './ingest.js';
import { ingestSummary } from './summary.js';

const { values } = parseArgs({
  options: { only: { type: 'string' }, summary: { type: 'string' }, registry: { type: 'string', default: 'registry' } },
});
const report = await ingest({
  registry: resolve(values.registry),
  testSets: fileURLToPath(TEST_SETS_DIR),
  operator: await loadOperator(),
  github: ghCli(),
  now: new Date(),
  ...(values.only ? { only: values.only } : {}),
});
const md = ingestSummary(report);
if (values.summary) await writeFile(values.summary, md);
else process.stdout.write(md);
