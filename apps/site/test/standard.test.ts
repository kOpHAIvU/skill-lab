import { describe, expect, it } from 'vitest';
import rulesJson from '../src/generated/rules.json' with { type: 'json' };
import { locales } from '../src/i18n/dictionaries';
import { ruleTexts } from '../src/i18n/standard-text';
import { rulesData } from '../scripts/rules-source';

describe('Standard page data', () => {
  it('matches the checks’ code (run `npm run rules:data -w @skill-lab/site` if this fails)', () => {
    expect(rulesJson).toEqual(rulesData());
  });

  const ids = [...rulesJson.safety, ...rulesJson.lint].map((r) => r.id).sort();

  it.each(locales)('describes every rule, and only those, in %s', (locale) => {
    const texts = ruleTexts(locale);
    expect(Object.keys(texts).sort()).toEqual(ids);
    for (const id of ids) expect(texts[id]?.checks, id).toBeTruthy();
  });

  it('gives each lint rule the same fix text presence in every language', () => {
    for (const id of ids) {
      const has = locales.map((l) => Boolean(ruleTexts(l)[id]?.fix));
      expect(new Set(has).size, id).toBe(1);
    }
  });
});
