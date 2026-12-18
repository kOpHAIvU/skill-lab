import { createSkill } from '@skill-lab/lint-core';
import type { Skill } from '@skill-lab/lint-core';
import { screen } from '@skill-lab/safety';

const FRONTMATTER = '---\nname: demo\ndescription: Demo skill. Use when testing.\n---\n';

/** A skill whose SKILL.md body is `body`, plus any extra files. */
export function skillWith(body: string, extra: Record<string, string> = {}, frontmatter = FRONTMATTER): Skill {
  return createSkill('.claude/skills/demo', [
    { path: 'SKILL.md', content: frontmatter + body },
    ...Object.entries(extra).map(([path, content]) => ({ path, content })),
  ]);
}

/** Ids of the rules that fire on a body. */
export function rulesFor(body: string, extra: Record<string, string> = {}, frontmatter?: string): string[] {
  return [...new Set(screen(skillWith(body, extra, frontmatter)).findings.map((f) => f.rule))];
}
