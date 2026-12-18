import { Ajv2020 } from 'ajv/dist/2020.js';
import type { ErrorObject } from 'ajv';
import { stripFences, type Skill } from '@skill-lab/lint-core';
import schema from './schemas/review.schema.json' with { type: 'json' };

export interface DescriptionReview {
  verdict: 'keep' | 'rewrite';
  proposed?: string;
  reason: string;
}

export interface SectionReview {
  heading: string;
  action: 'move' | 'cut';
  file?: string;
  reason: string;
}

export interface UnclearReview {
  line: number;
  quote: string;
  problem: string;
  suggestion: string;
}

/** Claude's answer in the fixed shape of `review.schema.json`. */
export interface Review {
  description: DescriptionReview;
  sections: SectionReview[];
  unclear: UnclearReview[];
}

/** A section with the SKILL.md line its heading is on. */
export type PlacedSection = SectionReview & { headingLine: number };

/** A review whose items all point at real places in SKILL.md; the rest are counted in `dropped`. */
export interface CheckedReview {
  description: DescriptionReview;
  sections: PlacedSection[];
  unclear: UnclearReview[];
  /** Items that named a heading or quote not found in SKILL.md, or repeated another item. */
  dropped: number;
}

/** The answer was not one JSON object in the fixed shape. Nothing from it is used. */
export class ReviewError extends Error {
  constructor(
    message: string,
    readonly problems: string[] = [],
  ) {
    super(problems.length ? `${message}\n${problems.map((p) => `  - ${p}`).join('\n')}` : message);
    this.name = 'ReviewError';
  }
}

const validate = new Ajv2020({ allErrors: true, strict: true }).compile<Review>(schema);

const describeError = (e: ErrorObject) => `${e.instancePath || '(answer)'} ${e.message ?? 'is invalid'}`;

/** One JSON object, optionally inside a single ```json fence. Prose around it is not accepted. */
function extractJson(text: string): unknown {
  let body = text.trim();
  const fence = /^```(?:json)?\s*\n([\s\S]*?)\n```$/.exec(body);
  if (fence) body = (fence[1] ?? '').trim();
  if (!body.startsWith('{')) throw new ReviewError('The review is not a JSON object.');
  try {
    return JSON.parse(body);
  } catch (e) {
    throw new ReviewError(`The review is not valid JSON: ${(e as Error).message}`);
  }
}

/** Parses and validates the answer; throws ReviewError when it is malformed. */
export function parseReview(text: string): Review {
  const value = extractJson(text);
  if (!validate(value))
    throw new ReviewError('The review does not match the fixed shape.', (validate.errors ?? []).map(describeError));
  return value;
}

const normalize = (s: string) => s.replace(/\s+/g, ' ').trim().toLowerCase();

/** Headings outside code fences, with their 1-based line. */
export function headings(skillMd: string): { text: string; line: number }[] {
  return stripFences(skillMd)
    .split('\n')
    .flatMap((line, i) => {
      const m = /^#{1,6}\s+(.+?)\s*#*\s*$/.exec(line);
      return m?.[1] ? [{ text: m[1], line: i + 1 }] : [];
    });
}

/** How far from the given line a quote may be found; models are often off by a line or two. */
export const LINE_SLACK = 2;

/**
 * Keeps only items that point at SKILL.md as it is: a section whose heading exists, an unclear item whose quote is on
 * or near its line (moved to the line it is really on). Duplicates are dropped too.
 */
export function checkReview(review: Review, skill: Skill): CheckedReview {
  let dropped = 0;
  const heads = headings(skill.skillMd);
  const seenHeads = new Set<number>();
  const sections: PlacedSection[] = [];
  for (const s of review.sections) {
    const h = heads.find((x) => normalize(x.text) === normalize(s.heading.replace(/^#+\s*/, '')));
    if (!h || seenHeads.has(h.line)) {
      dropped += 1;
      continue;
    }
    seenHeads.add(h.line);
    const { file, ...rest } = s;
    sections.push({ ...rest, ...(s.action === 'move' && file ? { file } : {}), heading: h.text, headingLine: h.line });
  }

  const lines = skill.skillMd.split('\n');
  const seenLines = new Set<string>();
  const unclear: UnclearReview[] = [];
  for (const u of review.unclear) {
    const quote = normalize(u.quote);
    let found: number | undefined;
    for (let d = 0; d <= LINE_SLACK && found === undefined; d++) {
      for (const at of d ? [u.line - d, u.line + d] : [u.line]) {
        if (at >= 1 && at <= lines.length && normalize(lines[at - 1] ?? '').includes(quote)) {
          found = at;
          break;
        }
      }
    }
    const key = `${found}:${quote}`;
    if (found === undefined || seenLines.has(key)) {
      dropped += 1;
      continue;
    }
    seenLines.add(key);
    unclear.push({ ...u, line: found });
  }

  const description = { ...review.description };
  if (description.verdict === 'keep') delete description.proposed;
  return { description, sections, unclear, dropped };
}
