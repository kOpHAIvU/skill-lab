import type { SkillRecord, Verdict } from '@skill-lab/registry';
import { badgePath, reportPath } from './site';

/**
 * README badges (spec §13): `badges/<owner>/<repo>/<skill>.svg`, showing the verdict and the model it holds for.
 * Standalone SVG files, so colours are literal: each keeps white text at a contrast of at least 4.5:1.
 */
export const BADGE_COLORS: Record<Verdict, string> = {
  Qualified: '#2e7d32',
  Validated: '#1565c0',
  Inconclusive: '#5f5f5f',
  'Not qualified': '#8a5300',
  Invalid: '#8a5300',
  Unsafe: '#c62828',
};
const LABEL = 'Skill Lab';
const LABEL_COLOR = '#3f3f46';
const HEIGHT = 20;
const PAD = 6;

/** Approximate width of 11px Verdana, the usual badge font; close enough that text never touches the edges. */
export function textWidth(text: string): number {
  let w = 0;
  for (const ch of text) {
    if ("iljI.,:;·|!'’ ".includes(ch)) w += 3.5;
    else if ('mwMW@'.includes(ch)) w += 10;
    else if (ch >= 'A' && ch <= 'Z') w += 7.5;
    else w += 6.5;
  }
  return Math.ceil(w);
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export interface BadgeInput {
  verdict: Verdict;
  /** Reference model the verdict holds for; absent for static (L0) verdicts. */
  model?: string | undefined;
  /** Report URL the badge links to when the SVG is opened on its own. */
  href: string;
}

export function renderBadge({ verdict, model, href }: BadgeInput): string {
  const value = `${verdict} · ${model ?? 'L0'}`;
  const lw = textWidth(LABEL) + PAD * 2;
  const vw = textWidth(value) + PAD * 2;
  const w = lw + vw;
  const title = `${LABEL}: ${value}`;
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${HEIGHT}" role="img" aria-label="${esc(title)}">`,
    `<title>${esc(title)}</title>`,
    `<a href="${esc(href)}" target="_blank">`,
    `<clipPath id="r"><rect width="${w}" height="${HEIGHT}" rx="3"/></clipPath>`,
    `<g clip-path="url(#r)">`,
    `<rect width="${lw}" height="${HEIGHT}" fill="${LABEL_COLOR}"/>`,
    `<rect x="${lw}" width="${vw}" height="${HEIGHT}" fill="${BADGE_COLORS[verdict]}"/>`,
    `</g>`,
    `<g fill="#fff" font-family="Verdana,Geneva,DejaVu Sans,sans-serif" font-size="11" text-anchor="middle">`,
    `<text x="${lw / 2}" y="14">${esc(LABEL)}</text>`,
    `<text x="${lw + vw / 2}" y="14">${esc(value)}</text>`,
    `</g>`,
    `</a>`,
    `</svg>`,
    '',
  ].join('\n');
}

const lastSeen = (r: SkillRecord, key: string) =>
  r.locations
    .filter((l) => badgeKey(l.owner, l.repo, r.name) === key)
    .reduce((m, l) => (l.last_seen > m ? l.last_seen : m), '');

/** Owner, repo and skill names become path segments; anything else is skipped, never written. */
const SEGMENT = /^(?!\.\.?$)[A-Za-z0-9._-]{1,100}$/;
export const safeSegments = (...parts: string[]) => parts.every((p) => SEGMENT.test(p));

const badgeKey = (owner: string, repo: string, name: string) => `${owner}/${repo}/${name}`.toLowerCase();

/**
 * One badge per place a skill is listed: owner, repo and skill name. When several versions were seen there, the
 * badge shows the one seen most recently, so it always shows the current verdict.
 */
export function badgesFor(
  records: readonly SkillRecord[],
  models: ReadonlyMap<string, string>,
  siteUrl: string,
): { path: string; svg: string }[] {
  const best = new Map<string, { record: SkillRecord; path: string }>();
  for (const record of records) {
    for (const at of record.locations) {
      if (!safeSegments(at.owner, at.repo, record.name)) continue;
      const key = badgeKey(at.owner, at.repo, record.name);
      const current = best.get(key);
      if (!current || lastSeen(record, key) > lastSeen(current.record, key)) {
        best.set(key, { record, path: badgePath(at, record.name) });
      }
    }
  }
  return [...best.values()]
    .sort((a, b) => a.path.localeCompare(b.path))
    .map(({ record, path }) => ({
      path,
      svg: renderBadge({
        verdict: record.verdict,
        model: models.get(record.hash),
        href: `${siteUrl}${reportPath('en', record.hash)}`,
      }),
    }));
}
