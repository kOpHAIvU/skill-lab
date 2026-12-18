import { describe, expect, it } from 'vitest';
import type { Choice } from '@skill-lab/runner';
import {
  formatRate,
  G2_THRESHOLDS,
  scoreTrigger,
  triggerFixes,
  type TriggerPrompt,
  type TriggerRunRecord,
} from '@skill-lab/scoring';

const SELF = 'write-spec';
const self: Choice = { kind: 'skill', skill: SELF };
const rival = (skill: string): Choice => ({ kind: 'skill', skill });
const none: Choice = { kind: 'none' };
const action: Choice = { kind: 'action', tool: 'Read' };

/** 15 "should" prompts (s1…s15) then 15 near misses (n1…n15), as in a v1 test set. */
const prompts: TriggerPrompt[] = [
  ...Array.from({ length: 15 }, (_, i) => ({ id: `s${i + 1}`, text: `should ${i + 1}`, should: true })),
  ...Array.from({ length: 15 }, (_, i) => ({ id: `n${i + 1}`, text: `near miss ${i + 1}`, should: false })),
];

const runs = (prompt: string, ...choices: Choice[]): TriggerRunRecord[] =>
  choices.map((choice) => ({ prompt, status: 'ok', choice }));

/** Spec §9.1: fires on 13 of 15 "should" prompts and on 1 of 15 "should not" prompts. */
function specExample(): TriggerRunRecord[] {
  const out: TriggerRunRecord[] = [];
  for (let i = 1; i <= 13; i++) out.push(...runs(`s${i}`, self, self, i === 4 ? none : self));
  out.push(...runs('s14', rival('spec-review'), rival('spec-review'), self));
  out.push(...runs('s15', rival('spec-review'), none, rival('spec-review')));
  out.push(...runs('n1', self, self, rival('security-review')));
  for (let i = 2; i <= 15; i++) out.push(...runs(`n${i}`, none, i === 5 ? self : action, none));
  return out;
}

describe('scoreTrigger', () => {
  it('scores the spec §9.1 example: recall 0.87, precision 0.93, pass', () => {
    const s = scoreTrigger(SELF, prompts, specExample());
    expect([s.tp, s.fn, s.fp, s.tn]).toEqual([13, 2, 1, 14]);
    expect(formatRate(s.recall)).toBe('0.87');
    expect(formatRate(s.precision)).toBe('0.93');
    expect(s.status).toBe('pass');
    expect(s.thresholds).toEqual(G2_THRESHOLDS);
  });

  it('counts a prompt as fired at 2 of 3 runs, not 1, and marks both as flaky', () => {
    const s = scoreTrigger(SELF, prompts, specExample());
    const s4 = s.prompts.find((p) => p.id === 's4');
    const s14 = s.prompts.find((p) => p.id === 's14');
    const n5 = s.prompts.find((p) => p.id === 'n5');
    expect(s4).toMatchObject({ fired: 2, outcome: 'hit', flaky: true });
    expect(s14).toMatchObject({ fired: 1, outcome: 'miss', flaky: true, instead: 'spec-review' });
    expect(n5).toMatchObject({ fired: 1, outcome: 'correct', flaky: true });
  });

  it('names the competing skill on a miss, and none when nothing else fired', () => {
    const s = scoreTrigger(SELF, prompts, [
      ...specExample().filter((r) => r.prompt !== 's15'),
      ...runs('s15', none, action, none),
    ]);
    expect(s.prompts.find((p) => p.id === 's15')?.instead).toBeUndefined();
    expect(s.prompts.find((p) => p.id === 's14')?.instead).toBe('spec-review');
  });

  it('builds the confusion matrix from runs', () => {
    const { confusion } = scoreTrigger(SELF, prompts, specExample());
    expect(confusion.should).toEqual({ self: 39, none: 2, 'skill:spec-review': 4 });
    expect(confusion.should_not).toEqual({ self: 3, 'skill:security-review': 1, none: 28, action: 13 });
  });

  it('fails below either threshold, and honours a test set’s own thresholds', () => {
    const lowRecall = specExample().map((r) => (['s1', 's2'].includes(r.prompt) ? { ...r, choice: none } : r));
    const s = scoreTrigger(SELF, prompts, lowRecall);
    expect(formatRate(s.recall)).toBe('0.73');
    expect(s.status).toBe('fail');
    const strict = scoreTrigger(SELF, prompts, specExample(), { thresholds: { recall: 0.9, precision: 0.9 } });
    expect(strict.status).toBe('fail');
  });

  it('leaves infra and budget runs out, and is incomplete while a prompt has fewer than 3 scored runs', () => {
    const withInfra = specExample().map((r, i) => (i === 0 ? { ...r, status: 'infra' as const } : r));
    const s = scoreTrigger(SELF, prompts, withInfra);
    expect(s.prompts[0]).toMatchObject({ runs: 2, excluded: 1, outcome: 'incomplete' });
    expect(s.status).toBe('incomplete');
    const topped = scoreTrigger(SELF, prompts, [...withInfra, ...runs('s1', self)]);
    expect(topped.status).toBe('pass');
  });

  it('pools reruns with the same share: 4 of 6 fires, 3 of 6 does not', () => {
    const base = specExample().filter((r) => r.prompt !== 's1');
    const four = scoreTrigger(SELF, prompts, [...base, ...runs('s1', self, self, none, self, self, none)]);
    expect(four.prompts[0]?.outcome).toBe('hit');
    const three = scoreTrigger(SELF, prompts, [...base, ...runs('s1', self, none, none, self, self, none)]);
    expect(three.prompts[0]?.outcome).toBe('miss');
  });

  it('has no precision when the skill never fires', () => {
    const s = scoreTrigger(
      SELF,
      prompts,
      specExample().map((r) => ({ ...r, choice: none })),
    );
    expect(s.recall).toBe(0);
    expect(s.precision).toBeNull();
    expect(formatRate(s.precision)).toBe('–');
    expect(s.status).toBe('fail');
  });

  it('runs the L2 quick check on the first 10 prompts, once each, as advice', () => {
    const quick = prompts.slice(0, 10).flatMap((p, i) => runs(p.id, i < 8 ? self : none));
    const s = scoreTrigger(SELF, prompts, quick, { kind: 'quick' });
    expect(s.prompts).toHaveLength(10);
    expect([s.tp, s.fn]).toEqual([8, 2]);
    expect(s.status).toBe('advice');
  });
});

describe('triggerFixes', () => {
  const where = { file: '.claude/skills/write-spec/SKILL.md', line: 3 };

  it('turns misses, stolen prompts and flaky prompts into description fixes', () => {
    const fixes = triggerFixes(scoreTrigger(SELF, prompts, specExample()), where);
    expect(fixes.map((f) => [f.rule, f.confidence, f.source])).toEqual([
      ['trigger/misses', 'likely', 'L3'],
      ['trigger/stolen', 'likely', 'L3'],
      ['trigger/overlap', 'idea', 'L3'],
      ['trigger/flaky', 'idea', 'L3'],
    ]);
    expect(fixes[0]).toMatchObject({
      problem: 'Did not fire on 2 of 15 prompts it should handle.',
      evidence: 'Trigger test (L3): "should 14" (spec-review fired instead); "should 15" (spec-review fired instead)',
      impact: 'Each miss lowers recall by 0.07; recall is 0.87.',
      where,
    });
    expect(fixes[1]?.evidence).toBe('Trigger test (L3): "near miss 1"');
    expect(fixes[2]?.problem).toBe('spec-review fired instead on 2 prompts this skill should handle.');
    expect(fixes[3]?.evidence).toContain('"should 4" (2 of 3)');
  });

  it('says a fix blocks G2 when its rate is below the threshold', () => {
    const lowRecall = specExample().map((r) => (['s1', 's2'].includes(r.prompt) ? { ...r, choice: none } : r));
    const [misses] = triggerFixes(scoreTrigger(SELF, prompts, lowRecall), where);
    expect(misses?.impact).toBe('Each miss lowers recall by 0.07; recall is 0.73, below 0.8: blocks G2.');
  });

  it('gives no fixes for a perfect score, and only ideas from the quick check', () => {
    const perfect = prompts.flatMap((p) => runs(p.id, ...Array<Choice>(3).fill(p.should ? self : none)));
    expect(triggerFixes(scoreTrigger(SELF, prompts, perfect), where)).toEqual([]);
    const quick = prompts.slice(0, 10).flatMap((p, i) => runs(p.id, i < 8 ? self : rival('other')));
    const fixes = triggerFixes(scoreTrigger(SELF, prompts, quick, { kind: 'quick' }), where);
    expect(fixes.map((f) => [f.rule, f.confidence, f.source])).toEqual([
      ['trigger/misses', 'idea', 'L2'],
      ['trigger/overlap', 'idea', 'L2'],
    ]);
    expect(fixes[0]?.impact).not.toContain('blocks G2');
  });

  it('quotes at most 5 prompts and counts the rest', () => {
    const many = prompts.flatMap((p) => runs(p.id, ...Array<Choice>(3).fill(none)));
    const [misses] = triggerFixes(scoreTrigger(SELF, prompts, many), where);
    expect(misses?.evidence).toMatch(/"should 5"; and 10 more$/);
  });
});
