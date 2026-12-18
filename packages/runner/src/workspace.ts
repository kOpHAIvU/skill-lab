import { cp, mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export interface WorkspaceOptions {
  /** A clean checkout of the category's sample repo; copied, never changed. Empty project when absent. */
  sampleRepo?: string | undefined;
  /** Skills to install as project skills: the one under test and its competition set. */
  skills: { name: string; dir: string }[];
  /** Environment to take credentials and PATH from; defaults to process.env. */
  from?: NodeJS.ProcessEnv;
}

export interface Workspace {
  /** Folder holding repo/, home/ and claude-config/; removed by cleanup. */
  root: string;
  cwd: string;
  env: NodeJS.ProcessEnv;
  cleanup(): Promise<void>;
}

/** The only variables a run sees (spec §10.2 step 8: no other environment reaches Claude or the results). */
export const PASSED_ENV = ['PATH', 'LANG', 'ANTHROPIC_API_KEY', 'CLAUDE_CODE_OAUTH_TOKEN'] as const;

const SKILL_NAME = /^[a-z0-9]+(?:[-_.][a-z0-9]+)*$/i;

/**
 * A throwaway project with the skills under `.claude/skills/`, and an empty Claude config directory and home, so no
 * user skills, plugins, settings, memory or sessions take part in the run (spec §10.2 step 5).
 */
export async function prepareWorkspace(o: WorkspaceOptions): Promise<Workspace> {
  const root = await mkdtemp(join(tmpdir(), 'skill-lab-run-'));
  const cwd = join(root, 'repo');
  const home = join(root, 'home');
  const config = join(root, 'claude-config');
  try {
    if (o.sampleRepo) await cp(o.sampleRepo, cwd, { recursive: true, verbatimSymlinks: true });
    else await mkdir(cwd);
    await mkdir(home);
    await mkdir(config);
    for (const s of o.skills) {
      if (!SKILL_NAME.test(s.name)) throw new Error(`Not a skill folder name: ${JSON.stringify(s.name)}`);
      await cp(s.dir, join(cwd, '.claude', 'skills', s.name), { recursive: true, verbatimSymlinks: true });
    }
  } catch (e) {
    await rm(root, { recursive: true, force: true });
    throw e;
  }
  const from = o.from ?? process.env;
  const env: NodeJS.ProcessEnv = { HOME: home, CLAUDE_CONFIG_DIR: config, DISABLE_AUTOUPDATER: '1' };
  for (const k of PASSED_ENV) if (from[k] !== undefined) env[k] = from[k];
  return { root, cwd, env, cleanup: () => rm(root, { recursive: true, force: true }) };
}
