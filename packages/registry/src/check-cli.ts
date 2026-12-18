/** `npm run registry:check`: validates every file in registry/ against its schema (CI). */
import { resolve } from 'node:path';
import { checkRegistry } from './files.js';

const root = resolve(process.argv[2] ?? 'registry');
const problems = await checkRegistry(root);
if (problems.length) {
  process.stderr.write(`${problems.join('\n')}\n`);
  process.exitCode = 1;
} else {
  process.stdout.write(`registry: all files match their schemas (${root})\n`);
}
