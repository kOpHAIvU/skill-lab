import { createSkill } from '@skill-lab/lint-core';
import type { Skill } from '@skill-lab/lint-core';

export const GOOD_DESCRIPTION =
  'Write a feature spec or PRD from a rough idea. Use when the user asks to spec out, scope or write up a feature.';

/** A skill folder in memory: frontmatter fields, body and any extra files. */
export function skill(
  folder: string,
  fields: Record<string, string> | null,
  body = '# Title\n\nBody.\n',
  extra: Record<string, string> = {},
): Skill {
  const fm =
    fields === null
      ? ''
      : `---\n${Object.entries(fields)
          .map(([k, v]) => `${k}: ${v}`)
          .join('\n')}\n---\n`;
  const files = [
    { path: 'SKILL.md', content: fm + body },
    ...Object.entries(extra).map(([path, content]) => ({ path, content })),
  ];
  return createSkill(`.claude/skills/${folder}`, files);
}
