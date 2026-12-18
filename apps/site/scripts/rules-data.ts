/**
 * Writes src/generated/rules.json: the G0 and G1 rules exactly as the checks run them, for the Standard page.
 * The site cannot import the checks' TypeScript at build time (Turbopack does not resolve their `.js` import
 * specifiers to `.ts`), so the list is generated and a test fails when it is stale: npm run rules:data -w apps/site.
 */
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { rulesData } from './rules-source';

const out = fileURLToPath(new URL('../src/generated/rules.json', import.meta.url));
writeFileSync(out, `${JSON.stringify(rulesData(), null, 2)}\n`);
console.warn(`rules: wrote ${out}`);
