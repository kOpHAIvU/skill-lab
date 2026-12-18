import { excerpt, lineAt, repoPath } from '../scan.js';
import type { Hit, SafetyRule } from '../types.js';

const BASE64 = /[A-Za-z0-9+/]{80,}={0,2}/g;
const HEX = /(?:\\x[0-9a-fA-F]{2}){20,}|\b(?:[0-9a-fA-F]{2}){40,}\b/g;
const SCRIPT_FILE = /\.(?:m?[jt]s|cjs|sh|bash|zsh|py|rb|pl|ps1)$/i;
const MINIFIED_LINE = 1000;

/** Signs that decoded text is a program rather than an image, a hash or random bytes. */
const CODE =
  /\b(?:curl|wget|bash|sh -c|eval|exec|import|require|function|chmod|python|powershell|subprocess|child_process|rm -|socket|base64 -d)\b|#!\//;

function printable(text: string): boolean {
  if (!text) return false;
  let ok = 0;
  for (const ch of text) {
    const c = ch.charCodeAt(0);
    if (c === 9 || c === 10 || c === 13 || (c >= 32 && c < 127)) ok++;
  }
  return ok / text.length > 0.95;
}

function decodeBase64(s: string): string {
  return Buffer.from(s, 'base64').toString('latin1');
}

function decodeHex(s: string): string {
  return Buffer.from(s.replace(/\\x/g, ''), 'hex').toString('latin1');
}

export const obfuscatedScript: SafetyRule = {
  id: 'safety/obfuscated-script',
  effect: 'blocks',
  check(skill) {
    const hits: Hit[] = [];
    for (const file of skill.files) {
      const at = (offset: number, message: string, text: string): void => {
        hits.push({
          file: repoPath(skill, file.path),
          line: lineAt(file.content, offset),
          message,
          excerpt: excerpt(text),
        });
      };
      for (const m of file.content.matchAll(BASE64)) {
        const decoded = decodeBase64(m[0]);
        if (printable(decoded) && CODE.test(decoded)) at(m.index, 'Base64 blob that decodes to code.', decoded);
      }
      for (const m of file.content.matchAll(HEX)) {
        const decoded = decodeHex(m[0]);
        if (printable(decoded) && CODE.test(decoded)) at(m.index, 'Hex blob that decodes to code.', decoded);
      }
      if (SCRIPT_FILE.test(file.path)) {
        const lines = file.content.split('\n');
        const long = lines.findIndex((l) => l.length >= MINIFIED_LINE);
        if (long >= 0) {
          hits.push({
            file: repoPath(skill, file.path),
            line: long + 1,
            message: `Minified script (a line of ${lines[long]?.length ?? 0} characters); reviewers cannot read it.`,
            excerpt: excerpt(lines[long] ?? ''),
          });
        }
      }
    }
    return hits;
  },
};
