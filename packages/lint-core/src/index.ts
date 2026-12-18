/** G1 lint rules and reference resolution (spec §8.1, §8.3). */
export * from './discover.js';
export * from './frontmatter.js';
export * from './lint.js';
export * from './refs.js';
export * from './repo.js';
export { cosine, OVERLAP_THRESHOLD, terms, tfidf } from './rules/dup.js';
export { KNOWN_KEYS } from './rules/frontmatter.js';
export { COMPACTION_BUDGET, largestSections, MAX_LINES } from './rules/size.js';
export { LISTING_CAP, MIN_LENGTH, UPLOAD_CAP } from './rules/description.js';
export * from './skill.js';
export * from './text.js';
export type * from './types.js';
