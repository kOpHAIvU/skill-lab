import { execFile } from 'node:child_process';
import { access } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';

/** The parts of a workflow run ingest reads (GitHub REST `actions/runs`). */
export interface ApiRun {
  id: number;
  run_attempt: number;
  status: string;
  conclusion: string | null;
  head_sha: string;
  created_at: string;
  /** Reusable workflows the run called, as `owner/repo/.github/workflows/file.yml@ref`. */
  referenced_workflows?: { path: string; sha: string; ref?: string }[];
}

/** Everything ingest asks of GitHub, so tests can stand in for it. */
export interface GitHubApi {
  /** Newest runs first; at most a few pages. `complete` is false when older runs were not listed. */
  listRuns(owner: string, repo: string): Promise<{ runs: ApiRun[]; complete: boolean }>;
  /** False only when GitHub answers that the run does not exist. */
  runExists(owner: string, repo: string, id: number): Promise<boolean>;
  /** Downloads the run's `skill-lab-results` artifact into dir; the path of results.json, or null when it has none. */
  downloadResults(owner: string, repo: string, id: number, dir: string): Promise<string | null>;
  /** Null when the file's attestation names the signer workflow and the repo; otherwise why not. */
  verify(file: string, owner: string, repo: string, signerWorkflow: string): Promise<string | null>;
}

const exec = promisify(execFile);
const PAGES = 3;

const stderrOf = (e: unknown) => String((e as { stderr?: string }).stderr ?? (e as Error).message);

/** GitHubApi through the `gh` CLI, which Actions runners have; GH_TOKEN authorizes it. */
export function ghCli(): GitHubApi {
  return {
    async listRuns(owner, repo) {
      const runs: ApiRun[] = [];
      for (let page = 1; page <= PAGES; page++) {
        const { stdout } = await exec('gh', ['api', `repos/${owner}/${repo}/actions/runs?per_page=100&page=${page}`], {
          maxBuffer: 64 * 1024 * 1024,
        });
        const batch = (JSON.parse(stdout) as { workflow_runs: ApiRun[] }).workflow_runs;
        runs.push(...batch);
        if (batch.length < 100) return { runs, complete: true };
      }
      return { runs, complete: false };
    },
    async runExists(owner, repo, id) {
      try {
        await exec('gh', ['api', `repos/${owner}/${repo}/actions/runs/${id}`, '--jq', '.id']);
        return true;
      } catch (e) {
        if (/HTTP 404|Not Found/.test(stderrOf(e))) return false;
        throw e;
      }
    },
    async downloadResults(owner, repo, id, dir) {
      try {
        await exec('gh', [
          'run',
          'download',
          String(id),
          '-R',
          `${owner}/${repo}`,
          '-n',
          'skill-lab-results',
          '-D',
          dir,
        ]);
      } catch (e) {
        if (/no valid artifacts|no artifact|not found/i.test(stderrOf(e))) return null;
        throw e;
      }
      const file = join(dir, 'results.json');
      return access(file).then(
        () => file,
        () => null,
      );
    },
    async verify(file, owner, repo, signerWorkflow) {
      try {
        await exec('gh', [
          'attestation',
          'verify',
          file,
          '--repo',
          `${owner}/${repo}`,
          '--signer-workflow',
          signerWorkflow,
        ]);
        return null;
      } catch (e) {
        return stderrOf(e).trim().split('\n').slice(-3).join(' ').slice(0, 400) || 'attestation did not verify';
      }
    },
  };
}
