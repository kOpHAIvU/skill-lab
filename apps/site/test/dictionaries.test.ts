import { describe, expect, it } from 'vitest';
import { getDictionary, isLocale, locales } from '../src/i18n/dictionaries';

function keys(value: unknown, prefix = ''): string[] {
  if (typeof value !== 'object' || value === null) return [prefix];
  return Object.entries(value).flatMap(([k, v]) => keys(v, prefix ? `${prefix}.${k}` : k));
}

describe('site dictionaries', () => {
  it('has the same keys in every locale', () => {
    const [first, ...rest] = locales.map((l) => keys(getDictionary(l)).sort());
    for (const other of rest) expect(other).toEqual(first);
  });

  it('has no empty strings', () => {
    for (const l of locales) {
      const flat = JSON.stringify(getDictionary(l));
      expect(flat).not.toContain('""');
    }
  });

  it('recognises only supported locales', () => {
    expect(isLocale('vi')).toBe(true);
    expect(isLocale('fr')).toBe(false);
  });
});
