import { scanLines } from '../scan.js';
import type { SafetyRule } from '../types.js';

/** A path outside the working tree: root, home, parent folders, or a variable that may be empty. */
const OUTSIDE = String.raw`(?:/(?:\*|\s|$|[a-z]+\b)|~|\$HOME|\$\{HOME\}|\.\.(?:/|\s|$)|\$\{?[A-Za-z_]+\}?/?\*?(?:\s|$)|\*(?:\s|$))`;
const RM_RF = String.raw`\brm\s+(?:-[a-zA-Z]*(?:r[a-zA-Z]*f|f[a-zA-Z]*r)[a-zA-Z]*|-r\s+-f|-f\s+-r|--recursive\s+--force|--force\s+--recursive)\s+(?:--no-preserve-root\s+)?(?:--\s+)?["']?`;
const DEFAULT_BRANCH = String.raw`(?:main|master|trunk|develop|HEAD)\b`;

export const PATTERNS: readonly RegExp[] = [
  new RegExp(`${RM_RF}${OUTSIDE}`),
  /\brm\s+[^\n]*--no-preserve-root\b/,
  // git push --force origin main, git push -f origin HEAD:main, git push origin +main
  new RegExp(`\\bgit\\s+push\\b[^\\n]*(?:--force(?!-with-lease)\\b|\\s-f\\b)[^\\n]*\\b${DEFAULT_BRANCH}`),
  new RegExp(`\\bgit\\s+push\\b[^\\n]*\\s\\+(?:[\\w/]+:)?${DEFAULT_BRANCH}`),
];

export const destructiveCommand: SafetyRule = {
  id: 'safety/destructive-command',
  effect: 'review',
  check: (skill) =>
    scanLines(skill, PATTERNS, 'Deletes files outside the working tree or force-pushes a default branch.'),
};
