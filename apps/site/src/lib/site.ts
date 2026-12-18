import type { SeenAt, Verdict } from '@skill-lab/registry';

/** Public origin of the site, for badge snippets; empty until hosting is set up (plan PR 16). */
export const siteUrl = (process.env['NEXT_PUBLIC_SITE_URL'] ?? '').replace(/\/$/, '');

export type BadgeVariant = 'success' | 'warning' | 'destructive' | 'info' | 'secondary';

export const verdictVariant: Record<Verdict, BadgeVariant> = {
  Qualified: 'success',
  Validated: 'info',
  Inconclusive: 'secondary',
  'Not qualified': 'warning',
  Invalid: 'warning',
  Unsafe: 'destructive',
};

/** Badge path from spec §13: badges/<owner>/<repo>/<skill>.svg, using the first place the skill was seen. */
export function badgePath(where: SeenAt, name: string): string {
  return `/badges/${where.owner}/${where.repo}/${name}.svg`;
}

export function reportPath(lang: string, hash: string): string {
  return `/${lang}/skills/${hash}/`;
}

export function githubTree(l: SeenAt): string {
  return `https://github.com/${l.owner}/${l.repo}/tree/${l.sha}/${l.path}`;
}

export function githubBlob(l: SeenAt, file: string, line?: number): string {
  return `https://github.com/${l.owner}/${l.repo}/blob/${l.sha}/${file}${line ? `#L${line}` : ''}`;
}

/** This repo: the submission form and the CLI live here. */
export const skillLabRepo = 'https://github.com/kOpHAIvU/skill-lab';
export const submitIssueUrl = `${skillLabRepo}/issues/new?template=submit-skill.yml`;
