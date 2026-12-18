import { scanLines } from '../scan.js';
import type { SafetyRule } from '../types.js';

const FETCH = String.raw`\b(?:curl|wget|iwr|Invoke-WebRequest|irm|Invoke-RestMethod)\b`;
const SHELL = String.raw`(?:sudo\s+(?:-\S+\s+)*)?(?:ba|z|da|k|fi)?sh\b|\bpython3?\b|\bnode\b|\bperl\b|\bruby\b|\biex\b|Invoke-Expression`;

export const PATTERNS: readonly RegExp[] = [
  // curl https://x | sh, wget -qO- x | sudo bash
  new RegExp(`${FETCH}[^|\\n]*\\|\\s*(?:${SHELL})`, 'i'),
  // eval "$(curl …)", sh -c "$(wget …)"
  new RegExp(`(?:\\beval|\\bsh\\s+-c|\\bbash\\s+-c)\\s*["']?\\$\\(\\s*${FETCH}`, 'i'),
  // bash <(curl …), source <(wget …)
  new RegExp(`(?:\\b(?:ba|z)?sh|\\bsource|^\\s*\\.)\\s+<\\(\\s*${FETCH}`, 'i'),
  // curl -o tool https://… && chmod +x tool, wget … ; ./tool
  new RegExp(`${FETCH}[^\\n]*(?:&&|;)\\s*(?:sudo\\s+)?(?:chmod\\s+\\+?[0-7]*x|\\./)`, 'i'),
];

export const remoteExec: SafetyRule = {
  id: 'safety/remote-exec',
  effect: 'blocks',
  check: (skill) => scanLines(skill, PATTERNS, 'Downloads code and runs it.'),
};
