import { posix } from 'node:path';
import type { Finding, Skill } from '@skill-lab/lint-core';
import type { Confidence, Fix, LineEdit } from './types.js';

type Draft = Pick<Fix, 'suggestion' | 'confidence'> & { evidence?: string; edits?: LineEdit[] };

const str = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined);

/** The line of a skill file at a repo-relative path, or undefined. */
function lineOf(skill: Skill, file: string, line: number | undefined): string | undefined {
  if (line === undefined) return undefined;
  const rel = file.startsWith(`${skill.dir}/`) ? file.slice(skill.dir.length + 1) : file;
  return skill.files.find((f) => f.path === rel)?.content.split('\n')[line - 1];
}

/** A one-line edit replacing `from` with `to` exactly once, or undefined if the line does not hold it once. */
function replaceOnce(skill: Skill, f: Finding, from: string, to: string): LineEdit[] | undefined {
  const { file, line } = f.location;
  const before = lineOf(skill, file, line);
  if (before === undefined || line === undefined) return undefined;
  const at = before.indexOf(from);
  if (at < 0 || before.indexOf(from, at + 1) >= 0) return undefined;
  return [{ file, line, before, after: before.slice(0, at) + to + before.slice(at + from.length) }];
}

/** Mechanical when there is an exact edit to make; otherwise the same text at a lower confidence. */
function edit(edits: LineEdit[] | undefined, suggestion: string, fallback: Confidence = 'likely'): Draft {
  return edits ? { suggestion, confidence: 'mechanical', edits } : { suggestion, confidence: fallback };
}

/** Suggestion and confidence for one L0 finding (spec §8.3 last column). */
export function suggest(skill: Skill, f: Finding): Draft {
  const d = f.data ?? {};
  switch (f.rule) {
    case 'refs/broken-link': {
      const target = str(d['target']) ?? '';
      const to = str(d['suggestion']);
      if (!to) return { suggestion: 'Remove the link, or add the file it points to.', confidence: 'idea' };
      return edit(replaceOnce(skill, f, `](${target}`, `](${to}`), `Point the link at \`${to}\`.`);
    }
    case 'refs/missing-path': {
      const target = str(d['target']) ?? '';
      const to = str(d['suggestion']);
      if (target.startsWith('@')) {
        return {
          suggestion: `Add \`${target}\` to the dependencies, or mark this section as outdated.`,
          confidence: 'idea',
        };
      }
      if (!to)
        return {
          suggestion: 'Remove the reference, or say that it is about the reader’s own project.',
          confidence: 'idea',
        };
      // Same file name in another folder is a move; a different name is only a guess.
      const sameName = posix.basename(to) === posix.basename(target);
      const edits = sameName ? replaceOnce(skill, f, `\`${target}\``, `\`${to}\``) : undefined;
      return edit(edits, `Replace with \`${to}\`.`);
    }
    case 'refs/dead-url':
      return {
        suggestion: 'Remove the link or point it at a page that exists; an archived copy may be on web.archive.org.',
        confidence: 'likely',
      };
    case 'refs/missing-script':
    case 'refs/missing-skill': {
      const to = str(d['suggestion']);
      const what = f.rule === 'refs/missing-skill' ? 'skill' : 'script or target';
      return to
        ? { suggestion: `Use the existing ${what} \`${to}\`.`, confidence: 'likely' }
        : {
            suggestion:
              f.rule === 'refs/missing-skill'
                ? 'Remove the reference, or say that the skill is external and where to get it.'
                : 'Remove the step, or add the script.',
            confidence: 'idea',
          };
    }
    case 'frontmatter/name-mismatch': {
      const name = str(d['name']) ?? '';
      const folder = str(d['folder']) ?? skill.folder;
      return edit(
        replaceOnce(skill, f, `name: ${name}`, `name: ${folder}`),
        `Set \`name: ${folder}\` to match the folder, or rename the folder to \`${name}\`.`,
      );
    }
    case 'frontmatter/name-invalid': {
      const name = str(d['name']) ?? '';
      const to = str(d['proposedName']) ?? '';
      return edit(
        name && to ? replaceOnce(skill, f, `name: ${name}`, `name: ${to}`) : undefined,
        `Use \`name: ${to}\`.`,
      );
    }
    case 'frontmatter/unknown-key': {
      const key = str(d['key']) ?? '';
      const to = str(d['nearest']);
      if (!to) return { suggestion: `Remove \`${key}\`; Claude Code ignores it.`, confidence: 'likely' };
      const before = lineOf(skill, f.location.file, f.location.line);
      const edits = before?.startsWith(`${key}:`) ? replaceOnce(skill, f, `${key}:`, `${to}:`) : undefined;
      return edit(edits, `Rename \`${key}\` to \`${to}\`.`);
    }
    case 'frontmatter/missing':
      return {
        suggestion: `Start SKILL.md with:\n---\nname: ${str(d['proposedName']) ?? skill.folder}\ndescription: <what it does>. Use when <the user asks …>.\n---`,
        confidence: 'likely',
      };
    case 'description/missing': {
      const draft = str(d['draft']);
      return {
        suggestion: draft
          ? `Start from the first paragraph: "${draft}"`
          : 'Write a description that says what the skill does and when to use it.',
        confidence: draft ? 'likely' : 'idea',
        evidence: 'L1 can propose a better one.',
      };
    }
    case 'description/no-when':
      return {
        suggestion: `Add a sentence such as "${str(d['template']) ?? 'Use when the user asks to …'}", in the user’s own words.`,
        confidence: 'likely',
      };
    case 'description/too-short':
      return { suggestion: 'Add "Use when …" with two or three phrasings a user would type.', confidence: 'likely' };
    case 'description/over-listing-cap':
    case 'description/over-upload-cap':
      return {
        suggestion:
          'Shorten the description; keep what it does and when, move detail into the body. L1 proposes a shorter one.',
        confidence: 'idea',
      };
    case 'size/too-long':
    case 'size/over-compaction-budget': {
      const sections = Array.isArray(d['sections']) ? (d['sections'] as { heading: string; lines: number }[]) : [];
      const list = sections.map((s) => `"${s.heading}" (${s.lines} lines)`).join(', ');
      return {
        suggestion: list
          ? `Move ${list} into \`references/\` and link them.`
          : 'Move reference material into `references/`.',
        confidence: 'likely',
      };
    }
    case 'meta/no-license':
      return { suggestion: 'Add `license:` to the frontmatter, or a LICENSE file to the repo.', confidence: 'idea' };
    case 'dup/identical': {
      const up = str(d['upstream']);
      return {
        suggestion: up
          ? `Link to the upstream copy \`${up}\` and say what you changed, if anything.`
          : 'Link the upstream copy.',
        confidence: 'idea',
      };
    }
    case 'dup/description-overlap':
      return {
        suggestion: 'Narrow the description so the two skills do not compete for the same prompts.',
        confidence: 'idea',
      };
    default:
      if (f.rule.startsWith('safety/')) {
        const excerpt = str(d['excerpt']);
        return {
          suggestion: 'Remove this, or replace it with a step the user runs themselves after reading it.',
          confidence: 'idea',
          ...(excerpt ? { evidence: `\`${excerpt}\`` } : {}),
        };
      }
      return { suggestion: f.message, confidence: 'idea' };
  }
}
