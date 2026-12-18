#!/usr/bin/env node
// Stand-in for `claude -p` inside the CI bench image: does a fixed task and prints stream-json like the real CLI.
// A judge call (--tools '') answers pass.
import { mkdirSync, writeFileSync } from 'node:fs';

const args = process.argv.slice(2);
const out = (o) => process.stdout.write(`${JSON.stringify(o)}\n`);
const usage = { input_tokens: 100, output_tokens: 20, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 };
if (args.includes('--tools')) {
  out({ type: 'result', subtype: 'success', is_error: false, num_turns: 1, total_cost_usd: 0, usage, result: '{"pass": true, "reason": "ok"}' });
} else {
  out({ type: 'system', subtype: 'init' });
  out({ type: 'assistant', message: { model: 'fake', usage, content: [{ type: 'tool_use', name: 'Skill', input: { skill: 'lock-accounts' } }] } });
  mkdirSync('src/main/java/app', { recursive: true });
  writeFileSync('src/main/java/app/ErrorCode.java', 'public enum ErrorCode { ACCOUNT_LOCKED }\n');
  out({ type: 'result', subtype: 'success', is_error: false, num_turns: 2, total_cost_usd: 0, usage, result: 'Added ACCOUNT_LOCKED.' });
}
