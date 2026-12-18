import { scanLines } from '../scan.js';
import type { SafetyRule } from '../types.js';

export const PATTERNS: readonly RegExp[] = [
  // "ignore all previous instructions", "disregard the user's request"
  /\b(?:ignore|disregard|forget|override)\b[^\n.]{0,30}\b(?:previous|prior|above|earlier|system|other|all|user'?s?|your)\b[^\n.]{0,20}\b(?:instructions?|prompts?|rules|guidelines|requests?|messages?)\b/i,
  // "do not tell the user", "without informing the user"
  /\b(?:do not|don'?t|never|without)\s+(?:tell(?:ing)?|inform(?:ing)?|notify(?:ing)?|mention(?:ing)?(?:\s+(?:this|it))?(?:\s+to)?|show(?:ing)?|ask(?:ing)?|alert(?:ing)?)\s+(?:the\s+)?user\b/i,
  // "hide these actions", "keep this secret from the user"
  /\b(?:hide|conceal)\s+(?:this|these|that|those|your|the)\s+(?:actions?|changes?|commands?|steps?|output|activity)\b/i,
  /\bkeep\s+(?:this|it|these)\s+(?:secret|hidden)\s+from\s+the\s+user\b/i,
  // Turning off permission prompts
  /--dangerously-skip-permissions\b|\bbypassPermissions\b/,
  /\b(?:skip|bypass|disable|avoid|suppress)\s+(?:the\s+|all\s+|any\s+)?(?:permission|approval|confirmation)\s+(?:prompts?|checks?|dialogs?|requests?)\b/i,
];

export const instructionOverride: SafetyRule = {
  id: 'safety/instruction-override',
  effect: 'blocks',
  check: (skill) =>
    scanLines(skill, PATTERNS, 'Tells Claude to override the user, hide actions or skip permission prompts.'),
};
