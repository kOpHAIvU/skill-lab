export type Severity = 'error' | 'warning' | 'info';

export interface Location {
  /** Path relative to the repo root. */
  file: string;
  /** 1-based line, when the finding points at one. */
  line?: number | undefined;
}

export interface Finding {
  rule: string;
  severity: Severity;
  message: string;
  location: Location;
  /** Rule-specific values the fixes package turns into suggestions (spec §11). */
  data?: Record<string, unknown>;
}

export interface SkillFile {
  /** Path relative to the skill folder, with forward slashes. */
  path: string;
  /** Text of the file; empty for binary files, which no rule reads. */
  content: string;
  /** Set for images and other binary files; `digest` then stands in for the bytes in the skill hash. */
  binary?: boolean;
  /** sha256 of the raw bytes of a binary file. */
  digest?: string;
}

export interface Frontmatter {
  /** Parsed mapping; empty when the block is missing or invalid. */
  data: Record<string, unknown>;
  /** Why the block could not be used, when it could not. */
  error?: string;
  /** 1-based line of each top-level key. */
  keyLines: Record<string, number>;
  /** 1-based line where the body starts. */
  bodyStartLine: number;
}

export interface Skill {
  /** Folder name, which Claude Code uses for `/<name>`. */
  folder: string;
  /** Skill folder relative to the repo root (`.claude/skills/write-spec`). */
  dir: string;
  files: SkillFile[];
  skillMd: string;
  frontmatter: Frontmatter;
  body: string;
  /** sha256 of the folder's contents: byte-identical copies share it (spec §7.1). */
  hash: string;
}

/** A skill already in the catalog, for the duplicate rules. */
export interface KnownSkill {
  /** `owner/repo/path`, as the report links it. */
  id: string;
  hash: string;
  description: string;
  /** ISO date first seen; the earliest copy is the one a duplicate links to. */
  firstSeen?: string;
}

export interface RepoContext {
  /** True when the repo root has a LICENSE file (any extension). */
  hasLicense?: boolean;
  /** Every file in the repo, relative to its root with forward slashes. Without it, reference rules are skipped. */
  files?: ReadonlySet<string>;
  /** Scripts across every package.json; undefined when the repo has none. */
  npmScripts?: ReadonlySet<string>;
  /** Dependencies of every kind across every package.json; undefined when the repo has none. */
  dependencies?: ReadonlySet<string>;
  /** Targets in the root Makefile; undefined when there is none. */
  makeTargets?: ReadonlySet<string>;
  /** Names (folder names) of every skill in the repo or plugin. */
  skills?: readonly string[];
  /** Submodule paths from .gitmodules; references into them are unverifiable. */
  submodules?: readonly string[];
  /** Skills already in the catalog, without the skill being checked: the competition set for `dup/*`. */
  known?: readonly KnownSkill[];
}

export interface Rule {
  id: string;
  severity: Severity;
  check(skill: Skill, repo: RepoContext): Omit<Finding, 'rule' | 'severity'>[];
}
