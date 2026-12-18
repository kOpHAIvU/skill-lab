/** `npm run test-sets:check`: every test set follows its schemas and rules, and its competition skills pass G0/G1. */
import { resolve } from 'node:path';
import { checkTestSets } from './check.js';

const root = resolve(process.argv[2] ?? 'test-sets');
const { problems, checked } = await checkTestSets(root);
if (problems.length) {
  process.stderr.write(`${problems.join('\n')}\n`);
  process.exitCode = 1;
} else {
  process.stdout.write(`test-sets: ${checked.join(', ') || 'none'} ok (${root})\n`);
}
