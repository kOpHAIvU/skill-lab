import type { Fix, LineEdit } from './types.js';

const CONTEXT = 3;

/**
 * A unified diff with only the mechanical fixes (spec §11.3), for `git apply`. The author applies it;
 * we never commit for them. `read` returns the current text of a repo-relative file.
 * When two fixes touch the same line, the first one wins and the other stays text-only.
 */
export function toPatch(fixes: readonly Fix[], read: (file: string) => string | undefined): string {
  const byFile = new Map<string, Map<number, LineEdit>>();
  for (const fix of fixes) {
    if (fix.confidence !== 'mechanical' || !fix.edits) continue;
    for (const e of fix.edits) {
      const edits = byFile.get(e.file) ?? new Map<number, LineEdit>();
      if (!edits.has(e.line)) edits.set(e.line, e);
      byFile.set(e.file, edits);
    }
  }

  const out: string[] = [];
  for (const file of [...byFile.keys()].sort()) {
    const text = read(file);
    if (text === undefined) continue;
    const lines = text.split('\n');
    const endsWithNewline = text.endsWith('\n');
    if (endsWithNewline) lines.pop();
    const edits = [...(byFile.get(file)?.values() ?? [])]
      .filter((e) => lines[e.line - 1] === e.before && e.before !== e.after)
      .sort((a, b) => a.line - b.line);
    if (!edits.length) continue;

    // Group edits whose context windows touch into one hunk.
    const hunks: LineEdit[][] = [];
    for (const e of edits) {
      const last = hunks.at(-1);
      const prev = last?.at(-1);
      if (last && prev && e.line - prev.line <= CONTEXT * 2) last.push(e);
      else hunks.push([e]);
    }

    out.push(`diff --git a/${file} b/${file}`, `--- a/${file}`, `+++ b/${file}`);
    for (const hunk of hunks) {
      const first = hunk[0]!.line;
      const lastLine = hunk.at(-1)!.line;
      const start = Math.max(1, first - CONTEXT);
      const end = Math.min(lines.length, lastLine + CONTEXT);
      const count = end - start + 1;
      out.push(`@@ -${start},${count} +${start},${count} @@`);
      const changed = new Map(hunk.map((e) => [e.line, e]));
      for (let n = start; n <= end; n++) {
        const e = changed.get(n);
        const noNewline = n === lines.length && !endsWithNewline;
        if (e) {
          out.push(`-${e.before}`);
          if (noNewline) out.push('\\ No newline at end of file');
          out.push(`+${e.after}`);
        } else {
          out.push(` ${lines[n - 1] ?? ''}`);
        }
        if (noNewline) out.push('\\ No newline at end of file');
      }
    }
  }
  return out.length ? `${out.join('\n')}\n` : '';
}
