#!/usr/bin/env node
import { run } from './index.js';

const { code, out } = await run(process.argv.slice(2));
process.stdout.write(out);
process.exitCode = code;
