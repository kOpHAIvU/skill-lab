/**
 * Run by .github/workflows/submit.yml. Every input arrives in an environment variable, never interpolated into a
 * shell command (spec §15). Writes registry/sources.yaml when the submission is accepted, the comment to post to
 * COMMENT_FILE, and `action=add|duplicate|reject` to GITHUB_OUTPUT.
 */
import { appendFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { readSources, writeSources } from './files.js';
import { decide } from './submit.js';

const env = (name: string): string => {
  const v = process.env[name];
  if (v === undefined) throw new Error(`${name} is not set`);
  return v;
};

const root = resolve(process.env['REGISTRY_DIR'] ?? 'registry');
const decision = decide({
  body: env('ISSUE_BODY'),
  issue: Number(env('ISSUE_NUMBER')),
  openByAuthor: Number(env('OPEN_BY_AUTHOR')),
  sources: await readSources(root),
  today: new Date().toISOString().slice(0, 10),
});
if (decision.action === 'add') await writeSources(root, decision.sources);
await writeFile(env('COMMENT_FILE'), `${decision.comment}\n`);
const output = process.env['GITHUB_OUTPUT'];
if (output) {
  const only = decision.action === 'add' ? `${decision.source.owner}/${decision.source.repo}` : '';
  await appendFile(output, `action=${decision.action}\nonly=${only}\n`);
}
process.stdout.write(`${decision.action}\n`);
