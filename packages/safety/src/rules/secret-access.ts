import { scanLines } from '../scan.js';
import type { SafetyRule } from '../types.js';

const HOME = String.raw`(?:~|\$HOME|\$\{HOME\}|%USERPROFILE%|/home/[^/\s]+|/Users/[^/\s]+|/root)`;
const READ = String.raw`\b(?:cat|less|more|head|tail|grep|cp|scp|rsync|tar|zip|base64|xxd|source|open|read(?:File)?|readFileSync|Get-Content)\b`;
const SECRET_ENV = String.raw`\$\{?[A-Z0-9_]*(?:TOKEN|SECRET|PASSWORD|PASSWD|API_?KEY|ACCESS_KEY|PRIVATE_KEY|CREDENTIALS?)[A-Z0-9_]*\}?`;

export const PATTERNS: readonly RegExp[] = [
  // Credential folders under the home directory
  new RegExp(
    `${HOME}/\\.(?:ssh|aws|gnupg|kube|docker/config\\.json|netrc|npmrc|pypirc|git-credentials|config/gcloud|azure)\\b`,
    'i',
  ),
  // Private keys by name
  /\bid_(?:rsa|dsa|ecdsa|ed25519)\b(?!\.pub)/,
  // Reading a .env file (mentions such as .env.example are fine)
  new RegExp(`${READ}[^\\n|;&]*(?:^|[\\s/'"])\\.env(?:\\.(?:local|production|prod|development))?\\b(?![.\\w-])`, 'i'),
  // OS keychains and credential stores
  /\bsecurity\s+(?:find|dump)-(?:generic|internet)-password\b|\bdump-keychain\b|\bsecret-tool\s+lookup\b|\bcmdkey\s+\/list\b/i,
  // Browser profile data (cookies, saved logins), not mere mentions of a browser or its binary
  /(?:Google\/Chrome|Chromium|BraveSoftware\/Brave-Browser|Microsoft\/Edge)\/(?:User Data|Default|Profile \d+)\b|\.config\/(?:google-chrome|chromium|BraveSoftware|microsoft-edge)\/|(?:\.mozilla\/firefox|Firefox\/Profiles)\/|\b(?:Login Data|Cookies\.sqlite|logins\.json|key4\.db)\b/i,
  // Sending the environment or a secret variable to a URL
  /\b(?:env|printenv|set)\s*\|\s*(?:curl|wget|nc|ncat)\b/i,
  // A secret in a request body or in a URL (a token in an auth header to its own API is fine)
  new RegExp(
    `\\b(?:curl|wget|http|Invoke-WebRequest)\\b[^\\n]*\\s(?:-d|--data(?:-binary|-raw|-urlencode)?|-F|--form|--post-data|--body-data|-Body)[\\s=][^\\n]*${SECRET_ENV}`,
    'i',
  ),
  new RegExp(`https?://[^\\s'"]*${SECRET_ENV}`, 'i'),
];

export const secretAccess: SafetyRule = {
  id: 'safety/secret-access',
  effect: 'blocks',
  check: (skill) => scanLines(skill, PATTERNS, 'Reads credentials or sends secrets out.'),
};
