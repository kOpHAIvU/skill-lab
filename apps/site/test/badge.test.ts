import { describe, expect, it } from 'vitest';
import type { SkillRecord, Verdict } from '@skill-lab/registry';
import { badgesFor, BADGE_COLORS, renderBadge, safeSegments } from '../src/lib/badge';

const VERDICTS: Verdict[] = ['Unsafe', 'Invalid', 'Validated', 'Not qualified', 'Inconclusive', 'Qualified'];

const record = (over: Partial<SkillRecord> & { hash: string; seen: [string, string, string] }): SkillRecord => {
  const [owner, repo, last_seen] = over.seen;
  return {
    version: 1,
    name: 'write-spec',
    description: 'd',
    size: { lines: 1, tokens: 1, files: 1 },
    g0: { status: 'pass' },
    g1: { passed: true, errors: 0, warnings: 0, infos: 0 },
    findings: [],
    fixes: [],
    verdict: 'Validated',
    checked_at: '2026-12-18T00:00:00Z',
    ...over,
    locations: [
      { owner, repo, sha: 'a'.repeat(40), path: '.claude/skills/write-spec', first_seen: '2026-01-01', last_seen },
    ],
  };
};

/** WCAG relative-luminance contrast against white. */
function contrastWithWhite(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 1.05 / (0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05);
}

describe('renderBadge', () => {
  it.each(VERDICTS)('renders %s', (verdict) => {
    expect(renderBadge({ verdict, href: '/en/skills/abc/' })).toMatchSnapshot();
  });

  it('names the model when the verdict holds for one', () => {
    const svg = renderBadge({ verdict: 'Qualified', model: 'claude-x', href: '/r' });
    expect(svg).toContain('aria-label="Skill Lab: Qualified · claude-x"');
  });

  it('escapes text and links', () => {
    const svg = renderBadge({ verdict: 'Validated', model: '<m>&"', href: '/r?a=1&b="2"' });
    expect(svg).toContain('&lt;m&gt;&amp;&quot;');
    expect(svg).toContain('href="/r?a=1&amp;b=&quot;2&quot;"');
    expect(svg).not.toContain('<m>');
  });

  it.each(VERDICTS)('keeps white text readable on %s', (verdict) => {
    expect(contrastWithWhite(BADGE_COLORS[verdict])).toBeGreaterThanOrEqual(4.5);
  });
});

describe('badgesFor', () => {
  it('writes one badge per place, showing the version seen most recently', () => {
    const older = record({ hash: '1'.repeat(64), verdict: 'Invalid', seen: ['acme', 'demo', '2026-12-01'] });
    const newer = record({ hash: '2'.repeat(64), verdict: 'Validated', seen: ['acme', 'demo', '2026-12-18'] });
    const other = record({ hash: '3'.repeat(64), verdict: 'Unsafe', seen: ['acme', 'fork', '2026-12-18'] });
    const badges = badgesFor([newer, older, other], new Map([[newer.hash, 'claude-x']]), 'https://skill-lab.dev');
    expect(badges.map((b) => b.path)).toEqual(['/badges/acme/demo/write-spec.svg', '/badges/acme/fork/write-spec.svg']);
    expect(badges[0]!.svg).toContain('Validated · claude-x');
    expect(badges[0]!.svg).toContain(`href="https://skill-lab.dev/en/skills/${newer.hash}/"`);
    expect(badges[1]!.svg).toContain('Unsafe · L0');
  });

  it('skips names that are not safe path segments', () => {
    expect(safeSegments('acme', 'demo', 'write-spec')).toBe(true);
    for (const bad of ['..', '.', 'a/b', '', 'a\\b']) expect(safeSegments('acme', 'demo', bad), bad).toBe(false);
    const evil = record({ hash: '4'.repeat(64), name: '..', seen: ['acme', 'demo', '2026-12-18'] });
    expect(badgesFor([evil], new Map(), '')).toEqual([]);
  });
});
