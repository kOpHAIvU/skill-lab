import type { Rule, Skill } from '../types.js';

export const LISTING_CAP = 1536;
export const UPLOAD_CAP = 1024;
export const MIN_LENGTH = 60;

/** Phrasings that say when to use a skill, in English and Vietnamese. */
const WHEN = [
  /\buse (this|it)?\s*(skill )?(when|whenever|for|to|if)\b/i,
  /\b(when|whenever) (the )?(user|you|someone|asked)\b/i,
  /\btrigger(s|ed)?\b/i,
  /\binvoke (when|for)\b/i,
  /\b(asks?|requests?) (to|for|about)\b/i,
  /(dùng|sử dụng) (khi|cho|để)/i,
  /khi (người dùng|bạn|cần)/i,
];

const skillMd = (s: Skill) => `${s.dir}/SKILL.md`;

function description(skill: Skill): string | undefined {
  const d = skill.frontmatter.data['description'];
  return typeof d === 'string' && d.trim() !== '' ? d.trim() : undefined;
}

const line = (s: Skill) => s.frontmatter.keyLines['description'];

export const descriptionMissing: Rule = {
  id: 'description/missing',
  severity: 'error',
  check(skill) {
    if (skill.frontmatter.error || description(skill)) return [];
    const firstParagraph = skill.body
      .split(/\n\s*\n/)
      .map((p) => p.replace(/^#+\s.*$/gm, '').trim())
      .find((p) => p !== '');
    return [
      {
        message: 'No description. Claude picks skills by their description and falls back to the first body line.',
        location: { file: skillMd(skill), line: 1 },
        data: firstParagraph ? { draft: firstParagraph.replace(/\s+/g, ' ').slice(0, 300) } : {},
      },
    ];
  },
};

export const overListingCap: Rule = {
  id: 'description/over-listing-cap',
  severity: 'error',
  check(skill) {
    const d = description(skill);
    if (!d) return [];
    const when = skill.frontmatter.data['when_to_use'];
    const total = d.length + (typeof when === 'string' ? when.length : 0);
    if (total <= LISTING_CAP) return [];
    return [
      {
        message: `Description${typeof when === 'string' ? ' and when_to_use' : ''} total ${total} characters; Claude Code cuts the listing at ${LISTING_CAP}.`,
        location: { file: skillMd(skill), line: line(skill) },
        data: { length: total, cap: LISTING_CAP, cutAfter: d.slice(Math.max(0, LISTING_CAP - 40), LISTING_CAP) },
      },
    ];
  },
};

export const overUploadCap: Rule = {
  id: 'description/over-upload-cap',
  severity: 'warning',
  check(skill) {
    const d = description(skill);
    if (!d || d.length <= UPLOAD_CAP) return [];
    return [
      {
        message: `Description is ${d.length} characters; claude.ai and the Skills API reject more than ${UPLOAD_CAP}.`,
        location: { file: skillMd(skill), line: line(skill) },
        data: { length: d.length, cap: UPLOAD_CAP },
      },
    ];
  },
};

export const tooShort: Rule = {
  id: 'description/too-short',
  severity: 'warning',
  check(skill) {
    const d = description(skill);
    if (!d || d.length >= MIN_LENGTH) return [];
    return [
      {
        message: `Description is ${d.length} characters; under ${MIN_LENGTH} rarely tells Claude when to pick the skill.`,
        location: { file: skillMd(skill), line: line(skill) },
        data: { length: d.length },
      },
    ];
  },
};

export const noWhen: Rule = {
  id: 'description/no-when',
  severity: 'warning',
  check(skill) {
    const d = description(skill);
    if (!d) return [];
    if (typeof skill.frontmatter.data['when_to_use'] === 'string') return [];
    if (WHEN.some((re) => re.test(d))) return [];
    return [
      {
        message: 'Description says what the skill does, not when to use it.',
        location: { file: skillMd(skill), line: line(skill) },
        data: { template: 'Use when the user asks to …' },
      },
    ];
  },
};
