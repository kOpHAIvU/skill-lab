import type { Rule } from '../types.js';

export const noLicense: Rule = {
  id: 'meta/no-license',
  severity: 'warning',
  check(skill, repo) {
    if (skill.frontmatter.data['license'] !== undefined) return [];
    if (repo.hasLicense) return [];
    if (skill.files.some((f) => /^LICEN[CS]E(\.|$)/i.test(f.path))) return [];
    return [
      {
        message:
          'No license in the frontmatter, the skill folder or the repo, so others cannot tell if they may reuse it.',
        location: { file: `${skill.dir}/SKILL.md`, line: 1 },
        data: {},
      },
    ];
  },
};
