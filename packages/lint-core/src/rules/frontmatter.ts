import { closest, toKebabCase } from '../text.js';
import type { Rule, Skill } from '../types.js';

/**
 * Frontmatter keys Claude Code reads for skills. Any other key is ignored silently.
 * Written from the Claude Code skills docs as of 2026-12; not yet re-checked against them, so confirm before G1 depends
 * on it. `skill-lab` is our own opt-out key (spec §13).
 */
export const KNOWN_KEYS = [
  'name',
  'description',
  'when_to_use',
  'license',
  'allowed-tools',
  'argument-hint',
  'disable-model-invocation',
  'user-invocable',
  'model',
  'context',
  'agent',
  'hooks',
  'metadata',
  'version',
  'compatibility',
  'skill-lab',
] as const;

const KEBAB = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

const skillMd = (s: Skill) => `${s.dir}/SKILL.md`;
const keyLine = (s: Skill, key: string) => s.frontmatter.keyLines[key];

export const frontmatterMissing: Rule = {
  id: 'frontmatter/missing',
  severity: 'error',
  check(skill) {
    if (!skill.frontmatter.error) return [];
    return [
      {
        message: `${skill.frontmatter.error}. Claude Code then loads the skill with no name or description.`,
        location: { file: skillMd(skill), line: 1 },
        data: { parseError: skill.frontmatter.error, proposedName: toKebabCase(skill.folder) },
      },
    ];
  },
};

export const unknownKey: Rule = {
  id: 'frontmatter/unknown-key',
  severity: 'warning',
  check(skill) {
    return Object.keys(skill.frontmatter.data)
      .filter((k) => !(KNOWN_KEYS as readonly string[]).includes(k))
      .map((key) => {
        const nearest = closest(key, KNOWN_KEYS);
        return {
          message: `Key \`${key}\` is not one Claude Code reads, so it is ignored.${nearest ? ` Did you mean \`${nearest}\`?` : ''}`,
          location: { file: skillMd(skill), line: keyLine(skill, key) },
          data: { key, ...(nearest ? { nearest } : {}) },
        };
      });
  },
};

export const nameMismatch: Rule = {
  id: 'frontmatter/name-mismatch',
  severity: 'warning',
  check(skill) {
    const name = skill.frontmatter.data['name'];
    if (typeof name !== 'string' || name === skill.folder) return [];
    return [
      {
        message: `\`name: ${name}\` differs from the folder \`${skill.folder}\`, so \`/${skill.folder}\` does not exist.`,
        location: { file: skillMd(skill), line: keyLine(skill, 'name') },
        data: { name, folder: skill.folder },
      },
    ];
  },
};

export const nameInvalid: Rule = {
  id: 'frontmatter/name-invalid',
  severity: 'error',
  check(skill) {
    const name = skill.frontmatter.data['name'];
    if (name === undefined) return [];
    const text = String(name);
    const problems: string[] = [];
    if (typeof name !== 'string') problems.push('is not a string');
    if (text.length > 64) problems.push(`is ${text.length} characters (limit 64)`);
    if (!KEBAB.test(text)) problems.push('is not kebab-case (lowercase letters, digits and single hyphens)');
    if (problems.length === 0) return [];
    return [
      {
        message: `\`name\` ${problems.join(' and ')}.`,
        location: { file: skillMd(skill), line: keyLine(skill, 'name') },
        data: { name: text, proposedName: toKebabCase(text) || toKebabCase(skill.folder) },
      },
    ];
  },
};
