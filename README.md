# Skill Lab

An independent place to check Claude skills published on GitHub. Every skill gets free static checks (is it safe, is
it well formed, does everything it mentions exist) with a fix list for the author. Authors who opt in run Claude
checks in their own GitHub Actions, at the level and budget they choose: does Claude pick the skill at the right time,
and does it do the job better with the skill than without it. The result is a public verdict per skill version and
model.

There is no backend: data lives in this repo, GitHub Actions run the jobs, Claude checks run with the author's own key,
and the site is a static export on S3 + CloudFront.

- Spec: [`docs/specs/skill-lab.md`](docs/specs/skill-lab.md)
- Design: [`docs/design/skill-lab`](docs/design/skill-lab/README.md)

Status: P0a in progress (static checks and CLI). Packages are placeholders until their PRs land.

## Layout

| Path                 | What                                                                  |
| -------------------- | --------------------------------------------------------------------- |
| `packages/lint-core` | G1 lint rules and reference resolution                                |
| `packages/safety`    | G0 safety screen                                                      |
| `packages/fixes`     | Findings and results to fixes and patches                             |
| `packages/planner`   | `.skill-lab.yml`, run plans, cost estimates, budget caps              |
| `packages/runner`    | `claude -p`, benchmark runs and checks, Docker sandbox, egress proxy  |
| `packages/scoring`   | G2/G3 statistics, baselines, verdicts                                 |
| `packages/ingest`    | Verifies signed qualify runs and pools their results                  |
| `apps/cli`           | `npx skill-lab lint \| check`                                         |
| `apps/site`          | Public site: Next.js 16 static export on `@vulh/dsys`, EN and VI      |
| `vendor`             | `@vulh/dsys` tarball until the package is on npm                      |
| `.github/workflows`  | `ci.yml` now; `validate`, `ingest`, `qualify`, `site` in later phases |

## Development

Node 22 (see `.nvmrc`).

```bash
npm install
npm run check   # lint (ESLint + Prettier), typecheck, tests
npm run build   # static export of the site to apps/site/out
npm run dev -w @skill-lab/site
```

## Checking a skill

Until the CLI is published as `npx skill-lab`, run it from a checkout:

```bash
npm run skill-lab -- lint path/to/skill                 # G1 lint rules
npm run skill-lab -- check path/to/repo --level 0       # G0 safety screen + G1, every skill under the path
npm run skill-lab -- check . --format sarif --out skill-lab.sarif --fix-patch fixes.diff
```

Exit codes: 0 every gate passed, 1 a gate failed, 2 usage error. The patch holds only `mechanical` fixes; apply it with
`git apply fixes.diff`.

`check --level 1-4 --dry-run` prints the plan for Claude checks from `.skill-lab.yml` (spec §6.1): which levels run,
how many runs, tokens and estimated cost against your budget, and why a level is skipped. It makes no model call.
The reference model, allowed L2 models, prices and per-run estimates are
the operator's settings in `operator.yaml`; the reference model is not chosen yet, so cost shows as unknown.

`check --level 1 --model <model>` also runs the L1 review (spec §8.1): one `claude -p` call per skill, with no tools,
using your own Claude Code login or `ANTHROPIC_API_KEY`. Claude gets the skill as text plus the L0 findings and answers
in a fixed JSON shape: a proposed description, sections to move to `references/` or cut, and unclear instructions. Each
becomes a fix labelled as Claude's advice; it never changes a verdict or the exit code. An answer that is not in the
shape is rejected whole, and items that point at headings or lines not in SKILL.md are left out. Unsafe skills are
never sent. Levels 2–4 still need `--dry-run`.

`--format github` prints GitHub Actions workflow commands, so each finding shows up as an annotation on the pull
request.

## GitHub Action

Run the same checks in a skill repo's pull requests. Findings show up as annotations on the changed lines, with the
suggested fix, and the full report goes in the job summary. Pin the action to a commit SHA:

```yaml
# .github/workflows/skill-lab.yml
name: Skill Lab
on: pull_request
permissions:
  contents: read
jobs:
  check:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
        with:
          persist-credentials: false
      - uses: kOpHAIvU/skill-lab@<sha>
        with:
          path: .claude/skills # a skill folder, or a folder to search; default .
          fail-on: error # or never, to annotate only
```

Inputs: `path`, `fail-on`, `sarif-file` (also write SARIF, e.g. for `github/codeql-action/upload-sarif`, which needs
`security-events: write` and code scanning on the repo) and `fix-patch` (also write the mechanical fixes as a patch).
Output: `result`, `pass` or `fail`. The action installs this repo's dependencies on each run (about a minute) until the
CLI is published to npm. `.github/workflows/action.yml` tests it on `fixtures/action/`.

## Claude checks in your own Actions (L1–L3)

Add `.skill-lab.yml` to your repo and call the reusable workflow, pinned to a commit (spec §10.1):

```yaml
# .github/workflows/skill-lab.yml
name: Skill Lab
on: workflow_dispatch
jobs:
  qualify:
    uses: kOpHAIvU/skill-lab/.github/workflows/qualify.yml@<pinned sha>
    with:
      config: .skill-lab.yml
      dry_run: true # print the plan and its cost estimate first; set to false to run
    secrets:
      ANTHROPIC_API_KEY: ${{ secrets.ANTHROPIC_API_KEY }}
    permissions:
      contents: read
      id-token: write
      attestations: write
```

It runs L0 on every listed skill, refuses L1–L4 for Unsafe skills and L3–L4 for Invalid ones, plans the calls, runs
them within your budget, and writes the plan, spend, scores and fix list to the job summary. The raw results are
uploaded as `results.json` and signed with `actions/attest-build-provenance`; the signature names this workflow at the
commit you pinned. Skill Lab's code is checked out at exactly that commit (read from the job's OIDC token), and nothing
from your repo runs: skills are read as files and copied into throwaway workspaces for each Claude run.

`npm run skill-lab -- qualify --root path/to/repo [--dry-run]` runs the same thing locally with your own credentials.
Until the reference model is chosen (spec §19), plans skip L1 and L3, and L2 runs only with a model the operator allows.

### Publishing results (ingest)

`ingest.yml` runs hourly in this repo. For every source that has opted in to Claude checks it lists the source's
recent Actions runs, keeps those that called `qualify.yml`, and records each in `registry/runs/<owner>/<repo>.json`.
A finished run is published only when:

- `qualify.yml` ran at a commit listed in `accepted_workflows` in `operator.yaml` (others wait, with the reason);
- the run uploaded `skill-lab-results` and `gh attestation verify` confirms it was signed by that workflow;
- `results.json` matches its schema and its skill hashes match the source.

Accepted runs are pooled per skill version, model and test set in `registry/results/`, and G2 is scored over the pool.
Runs the author later deletes are marked; a pool that loses runs is marked disputed instead of silently changing.

### Benchmark cases (L4)

Each category can have benchmark cases in `test-sets/<category>/v<n>/cases/<name>.yaml` (spec §10.5): a prompt,
setup commands, and checks (`command`, `file_exists`, `regex` on the diff, output or a file, and `llm`). A run passes
when every check passes; an `llm` check is judged last and can only fail a run. Run one case with your own
credentials:

```bash
npm run skill-lab -- bench path/to/skill --case test-sets/write-spec/v1/cases/rate-limit-spec.yaml --model <model>
```

In `qualify`, L4 runs per case in rounds and stops at 3 or 5 runs per arm once the outcome is one-sided (both arms
all pass or all fail). The "without skill" arm is shared: ingest pools those runs from every author into
`registry/baselines/<model>/<test-set>/<case>.json`, and a case with at least 10 usable runs for the same model and
workflow version from the last 30 days runs only the "with skill" arm. Baseline runs more than 3 standard deviations
from the pool in cost or time are held for review.

Ingest scores G3 for each skill version from its own runs plus those shared baselines (spec §9.2): pass rate per case
and arm with a 95 % interval, a Cochran–Mantel–Haenszel test across cases, and a one-sided Fisher test per case. It
passes when the delta is at least +10 points with p < 0.1, or when results stay within ±5 points at 20 % lower cost or
time; it fails when any case gets significantly worse or the 90 % interval of the delta stays below +10; otherwise it
is Inconclusive, with an estimate of how many more runs per arm would settle it. The result is stored as
`bench_score` in the skill's results file.

If a skill already has a `claude plugin eval` suite, `skill-lab import-evals <eval-dir> --out
test-sets/<category>/v<n>/cases` turns its cases into L4 cases. Prompts, runs, timeouts, regex graders on the final
message or a workspace file, `file_exists` and `llm` graders carry over; tool, baseline and count graders, weights,
scaffold scripts and resumed transcripts do not, and each file starts with a comment listing what was left out.
Without `--out` it only lists what it would import.

`--sandbox docker` runs each run in a fresh container from `docker/bench.Dockerfile`, as your uid with all capabilities
dropped, on an internal network whose only way out is an egress proxy allowing the model API and package registries.
