import { join } from 'node:path';
import { access, readdir } from 'node:fs/promises';
import { g1, lintSkill, loadSkill } from '@skill-lab/lint-core';
import { QUICK_PROMPTS } from '@skill-lab/planner';
import { screen } from '@skill-lab/safety';
import { listTestSets, loadTestSet, TestSetError, type TestSet } from './load.js';

/** Fewest prompts a set may have; the spec aims for about 30 (§9.1). */
export const MIN_PROMPTS = 20;
/** The L2 quick check runs the first prompts only, so they must hold both kinds. */
export const MIN_QUICK_EACH = 4;

const norm = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim();

/** Rules a set must follow beyond its schemas. Returns problems, empty when the set is fine. */
export function checkPrompts(set: TestSet): string[] {
  const label = `${set.category}/v${set.version}`;
  const problems: string[] = [];
  const ids = new Set<string>();
  const texts = new Set<string>();
  const names = new Set(set.competition.map((c) => c.name));
  for (const p of set.prompts) {
    if (ids.has(p.id)) problems.push(`${label}: prompt id ${p.id} is used twice`);
    ids.add(p.id);
    if (texts.has(norm(p.text))) problems.push(`${label}: prompt ${p.id} repeats another prompt's text`);
    texts.add(norm(p.text));
    if (p.belongs && p.should) problems.push(`${label}: prompt ${p.id} should fire, so it cannot belong elsewhere`);
    if (p.belongs && !names.has(p.belongs)) {
      problems.push(`${label}: prompt ${p.id} belongs to ${p.belongs}, which is not in competition.yaml`);
    }
  }
  const should = set.prompts.filter((p) => p.should).length;
  const not = set.prompts.length - should;
  if (set.prompts.length < MIN_PROMPTS) problems.push(`${label}: ${set.prompts.length} prompts, need ${MIN_PROMPTS}`);
  if (should !== not) problems.push(`${label}: ${should} should-fire and ${not} near-miss prompts; they must be equal`);
  const quick = set.prompts.slice(0, QUICK_PROMPTS);
  const quickShould = quick.filter((p) => p.should).length;
  if (quickShould < MIN_QUICK_EACH || quick.length - quickShould < MIN_QUICK_EACH) {
    problems.push(
      `${label}: the first ${QUICK_PROMPTS} prompts (the L2 quick check) need at least ${MIN_QUICK_EACH} of each kind`,
    );
  }
  const listed = set.competition.map((c) => c.name);
  if (new Set(listed).size !== listed.length) problems.push(`${label}: competition.yaml names a skill twice`);
  if (set.thresholds.g2.precision < 0.5 || set.thresholds.g2.recall < 0.5) {
    problems.push(`${label}: G2 thresholds under 0.5 would pass a skill that fires at random`);
  }
  return problems;
}

/** Each competition skill is a folder under competition/ that passes G0 and G1, and no folder is left unlisted. */
export async function checkCompetition(set: TestSet): Promise<string[]> {
  const label = `${set.category}/v${set.version}`;
  const problems: string[] = [];
  const dir = join(set.dir, 'competition');
  const folders = await readdir(dir, { withFileTypes: true }).then(
    (ds) => ds.filter((d) => d.isDirectory()).map((d) => d.name),
    () => [] as string[],
  );
  for (const f of folders) {
    if (!set.competition.some((c) => c.name === f)) {
      problems.push(`${label}: competition/${f} is not listed in competition.yaml`);
    }
  }
  for (const c of set.competition) {
    const skillDir = join('competition', c.name);
    try {
      await access(join(set.dir, skillDir, 'SKILL.md'));
    } catch {
      problems.push(`${label}: competition/${c.name}/SKILL.md is missing`);
      continue;
    }
    const skill = await loadSkill(set.dir, skillDir);
    const g0 = screen(skill);
    if (g0.status !== 'pass') problems.push(`${label}: competition/${c.name} is ${g0.status} at G0`);
    const result = g1(lintSkill(skill, { skills: set.competition.map((x) => x.name) }));
    if (!result.passed) problems.push(`${label}: competition/${c.name} fails G1 (${result.errors} errors)`);
    const name = skill.frontmatter.data['name'];
    if (name !== undefined && name !== c.name)
      problems.push(`${label}: competition/${c.name} is named ${String(name)}`);
  }
  return problems;
}

/** Checks every version of every category under root; for `npm run test-sets:check` in CI. */
export async function checkTestSets(root: string): Promise<{ problems: string[]; checked: string[] }> {
  const { sets, stray } = await listTestSets(root);
  const problems = stray.map((s) => `${s}: not a <category>/v<n> folder`);
  const checked: string[] = [];
  for (const [category, versions] of Object.entries(sets)) {
    if (!versions.length) problems.push(`${category}: no version folder`);
    for (const v of versions) {
      let set: TestSet;
      try {
        set = await loadTestSet(root, category, v);
      } catch (e) {
        if (e instanceof TestSetError) {
          problems.push(...e.problems);
          continue;
        }
        throw e;
      }
      problems.push(...checkPrompts(set), ...(await checkCompetition(set)));
      checked.push(set.id);
    }
  }
  return { problems, checked };
}
