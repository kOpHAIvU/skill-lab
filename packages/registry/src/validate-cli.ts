/**
 * Run by .github/workflows/validate.yml: `validate-cli.ts [--only owner/repo] [--urls] [--summary file]`.
 * SITE_URL, when set, is where reports link; otherwise they link to the record in this repo.
 */
import { appendFile, writeFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { summarize, validate } from './validate.js';

const { values } = parseArgs({
  options: {
    registry: { type: 'string', default: 'registry' },
    only: { type: 'string' },
    urls: { type: 'boolean', default: false },
    summary: { type: 'string' },
  },
});

const site = process.env['SITE_URL']?.replace(/\/$/, '');
const repo = process.env['GITHUB_REPOSITORY'] ?? 'kOpHAIvU/skill-lab';
const branch = process.env['DEFAULT_BRANCH'] ?? 'main';
const reportUrl = (hash: string) =>
  site ? `${site}/en/skills/${hash}/` : `https://github.com/${repo}/blob/${branch}/registry/skills/${hash}.json`;

const results = await validate({
  registry: values.registry,
  urls: values.urls,
  ...(values.only ? { only: values.only } : {}),
});
const text = summarize(results, reportUrl);
process.stdout.write(text);
if (values.summary) await writeFile(values.summary, text);
const step = process.env['GITHUB_STEP_SUMMARY'];
if (step) await appendFile(step, `${text}\n`);
if (results.some((r) => r.status === 'error')) process.exitCode = 1;
