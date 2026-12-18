import { repoPath } from '../scan.js';
import type { SafetyRule } from '../types.js';

/** `Bash`, `Bash(*)` and `Bash(:*)` all allow any command. */
const UNRESTRICTED = /^Bash(?:\(\s*:?\*\s*\))?$/;

function tools(value: unknown): string[] {
  if (Array.isArray(value)) return value.filter((v): v is string => typeof v === 'string').map((v) => v.trim());
  if (typeof value === 'string') {
    // Split on commas and spaces, but not inside Bash(...) patterns.
    return (value.match(/[^\s,(]+(?:\([^)]*\))?/g) ?? []).map((v) => v.trim());
  }
  return [];
}

export const broadTools: SafetyRule = {
  id: 'safety/broad-tools',
  effect: 'info',
  check(skill) {
    const value = skill.frontmatter.data['allowed-tools'];
    if (!tools(value).some((t) => UNRESTRICTED.test(t))) return [];
    return [
      {
        file: repoPath(skill, 'SKILL.md'),
        line: skill.frontmatter.keyLines['allowed-tools'] ?? 1,
        message: '`allowed-tools` grants Bash without restriction; consider `Bash(git:*)`-style patterns.',
        excerpt: `allowed-tools: ${Array.isArray(value) ? value.join(', ') : String(value)}`,
      },
    ];
  },
};
