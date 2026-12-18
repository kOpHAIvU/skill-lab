import { estimateTokens, g1 } from '@skill-lab/lint-core';
import type { Finding, Skill } from '@skill-lab/lint-core';
import type { Fix } from '@skill-lab/fixes';
import type { G0Result } from '@skill-lab/safety';
import { l0Verdict } from './verdict.js';
import type { IndexEntry, RecordFinding, RecordFix, Review, SeenAt, SkillRecord } from './types.js';

const MESSAGE_MAX = 1000;
const EXCERPT_MAX = 400;
const PATCH_MAX = 20000;

const cut = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);
const str = (v: unknown) => (typeof v === 'string' ? v : undefined);

function location(l: Finding['location']) {
  return l.line ? { file: l.file, line: l.line } : { file: l.file };
}

/** Finding as stored: message and excerpt only, never the skill's text beyond a few lines (spec §15). */
export function recordFinding(f: Finding): RecordFinding {
  const excerpt = str(f.data?.['excerpt']);
  return {
    rule: f.rule,
    severity: f.severity,
    message: cut(f.message, MESSAGE_MAX),
    location: location(f.location),
    ...(excerpt ? { excerpt: cut(excerpt, EXCERPT_MAX) } : {}),
  };
}

export function recordFix(f: Fix): RecordFix {
  return {
    rule: f.rule,
    problem: cut(f.problem, MESSAGE_MAX),
    where: location(f.where),
    evidence: cut(f.evidence, MESSAGE_MAX),
    impact: f.impact,
    suggestion: cut(f.suggestion, 2000),
    confidence: f.confidence,
    source: f.source,
  };
}

export interface RecordInput {
  skill: Skill;
  g0: G0Result;
  /** G1 findings only. */
  lint: Finding[];
  fixes: Fix[];
  patch: string;
  seen: Omit<SeenAt, 'first_seen' | 'last_seen'>;
  /** Today, YYYY-MM-DD, and now, ISO. Passed in so runs are reproducible. */
  today: string;
  now: string;
  reviews?: readonly Review[];
  /** The record already stored for this hash, whose locations are kept. */
  previous?: SkillRecord;
}

/** Builds or updates registry/skills/<hash>.json for one skill version. */
export function buildRecord(input: RecordInput): SkillRecord {
  const { skill, g0, lint, fixes, patch, seen, today, now, previous } = input;
  const reviews = (input.reviews ?? []).filter((r) => r.hash === skill.hash);
  const gate = g1(lint);
  const cleared = g0.status === 'review' ? reviews.find((r) => r.kind === 'safety' && r.decision === 'cleared') : undefined;
  const d = skill.frontmatter.data;
  const name = str(d['name']) ?? skill.folder;
  const license = str(d['license']);
  const category = str((d['metadata'] as Record<string, unknown> | undefined)?.['category']);

  const locations = [...(previous?.locations ?? [])];
  const same = locations.find((l) => l.owner === seen.owner && l.repo === seen.repo && l.path === seen.path);
  if (same) Object.assign(same, { sha: seen.sha, last_seen: today });
  else locations.push({ ...seen, first_seen: today, last_seen: today });
  locations.sort((a, b) => a.first_seen.localeCompare(b.first_seen) || `${a.owner}/${a.repo}`.localeCompare(`${b.owner}/${b.repo}`));

  return {
    version: 1,
    hash: skill.hash,
    name: cut(name, 200),
    description: cut(str(d['description']) ?? '', 2000),
    ...(category ? { category } : {}),
    ...(license ? { license: cut(license, 100) } : {}),
    size: {
      lines: skill.skillMd.split('\n').length,
      tokens: estimateTokens(skill.skillMd),
      files: skill.files.length,
    },
    locations,
    g0: { status: g0.status, ...(cleared ? { cleared_by: cleared.reviewer } : {}) },
    g1: { passed: gate.passed, errors: gate.errors, warnings: gate.warnings, infos: gate.infos },
    findings: [...g0.findings, ...lint].map(recordFinding),
    fixes: fixes.map(recordFix),
    ...(patch && patch.length <= PATCH_MAX ? { patch } : {}),
    verdict: l0Verdict(g0.status, gate.passed, reviews),
    checked_at: now,
  };
}

/** The small summary the catalog searches (registry/index.json). */
export function indexEntry(r: SkillRecord): IndexEntry {
  return {
    hash: r.hash,
    name: r.name,
    description: cut(r.description, 300),
    ...(r.category ? { category: r.category } : {}),
    ...(r.license ? { license: r.license } : {}),
    verdict: r.verdict,
    repos: [...new Set(r.locations.map((l) => `${l.owner}/${l.repo}`))],
    errors: r.g1.errors,
    warnings: r.g1.warnings,
    fixes: r.fixes.length,
    checked_at: r.checked_at,
  };
}
