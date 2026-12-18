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
  content: string;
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

export interface RepoContext {
  /** True when the repo root has a LICENSE file (any extension). */
  hasLicense?: boolean;
}

export interface Rule {
  id: string;
  severity: Severity;
  check(skill: Skill, repo: RepoContext): Omit<Finding, 'rule' | 'severity'>[];
}
