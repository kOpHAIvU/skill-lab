# Spec: Skill Lab, an independent place to qualify Claude skills from GitHub

| | |
|---|---|
| Status | Draft for review |
| Repo | `kOpHAIvU/skill-lab` |
| Design | [`docs/design/skill-lab`](../design/skill-lab/README.md) · live canvas: [Skill Lab linter wireframe](https://claude.ai/artifact/95vfDjYyChq5vAQhtTjAG2) (early screens) |
| Date | 2026-12-18 |
| History | First drafted in `notiq-backend` (branch `docs/skill-lab-spec`) with a backend on RabbitMQ and DynamoDB. This version has **no backend**: GitHub stores the data and runs the jobs (§5). |

## 1. Problem

Claude skills are published all over GitHub: in `.claude/skills` folders, in plugin marketplaces, in "awesome" lists.
Anyone can copy one into their repo. Nobody can tell whether a given skill is any good:

- **Does it still work?** A skill names files, scripts, packages and other skills. They move or disappear and the skill
  is never updated.
- **Does it fire at the right time?** Claude picks a skill from its `description`. A vague description never fires; a
  greedy one steals prompts from other skills.
- **Does it help?** A skill costs context on every turn. Whether Claude does the job better with it than without it is
  never measured.
- **Is it safe to install?** A skill can carry scripts and instructions that an agent with `Bash` will follow.

Claude cannot answer these about a skill by reading it: it has not opened the repo the skill points at, cannot measure
its own trigger rate over many runs, and cannot grade its own work without bias. It takes an outside harness.

We saw all of this in our own repos. 20 of the 27 Notiq skills were copied from GitHub, and a first scan (§9.5) found
broken links, a skill still teaching a UI library the app had dropped, references to skills that don't exist, and
skills too long to survive context compaction. None of it was visible without tooling.

## 2. Goals

1. **One independent place** where anyone can submit a GitHub skill and get a verdict.
2. **A published standard** (§7): the same gates, thresholds and test sets for every skill, so verdicts compare.
3. **Validate** every skill statically, for free: structure, description, size, broken references, safety.
4. **Benchmark** skills that their authors opt in: does Claude pick the skill at the right time, and does it do the job
   better with the skill than without it.
5. Tie every verdict to an exact **skill version (content hash) and model**, and re-check when either changes.
6. **Cost the operator nothing but hosting.** No servers to run, no Claude bill (§5, §10).
7. Let the operator **see traffic** to the site (§13).

## 3. Non-goals

- **A backend service** in v1: no API server, no queue, no database. GitHub is the backend (§5).
- **Writing or fixing skills.** We report; skill-creator and the author fix.
- **A marketplace.** We don't host, install or redistribute skills. We store hashes, findings and short excerpts.
- **A security guarantee.** The safety screen blocks obvious abuse. "Qualified" means "works and helps", not "audited".
- **Hidden test cases.** Without a server there is nowhere to keep them secret (§7.3).
- **Accounts and login.** Nobody signs in (§12).

## 4. What exists today

Checked on 2026-12-18 against Claude Code 2.1.352, its docs (`code.claude.com/docs/en/plugin-evals`, `/commands`,
`/skills`) and the skill-creator skill's scripts. All three are tools an author runs on their own skill. None gives an
independent, comparable verdict.

| Need | `claude plugin eval` | `/skill-doctor` | skill-creator | Skill Lab |
|---|---|---|---|---|
| Frontmatter rules | – (`claude plugin validate`: schema only) | – | `quick_validate.py`: name ≤ 64 kebab-case, description ≤ 1024, allowed keys | Same, plus Claude Code's own (1,536-char listing cap, unknown keys and broken YAML ignored silently) |
| Referenced paths, scripts, packages, links exist | – | – | – | **Yes** |
| Safety screen | – | – | – | **Yes** |
| Context cost and usage | – | Yes, for your installed skills | – | Size and token estimate |
| Trigger rate | Indirect (`tool_used: Skill` grader) | – | `run_loop.py`, skill alone | **With competing skills**, confusion matrix |
| With vs without skill | Yes (Δ) | – | Yes, mean ± stddev | Yes, with significance |
| Graders that run commands | – ("There are no custom-code graders") | – | Agent-graded assertions | **Yes**, `command` check |
| Shared test sets per kind of skill | – | – | – | **Yes** |
| History per skill version and model | – | – | – | **Yes** |
| Independent verdict, badge, public report | – | – | – | **Yes** |

## 5. How it works

Think of a vehicle inspection station with two lanes:

- **Validate** reads the skill's files and never runs anything: is it dangerous, is it well formed, does everything it
  mentions still exist? Seconds, free, done for every skill.
- **Benchmark** gives Claude the same job twice, once with the skill and once without, several times each, and checks
  the results with things that have a true answer (it builds, tests pass, the file exists). It also checks that Claude
  picks the skill when it should. This needs Claude, so it runs in the **author's** GitHub Actions with the author's
  Claude account, and Skill Lab verifies that the official workflow produced the results.

```
                         kOpHAIvU/skill-lab (this repo)
 ┌───────────────────────────────────────────────────────────────────────────┐
 │ registry/sources.yaml ◄── issue form "Submit a skill" (Action adds it)    │
 │        │                                                                  │
 │        ▼  Action: validate (on submit + daily)                            │
 │ registry/skills/<hash>.json   (findings, G0–G1 verdict)                   │
 │        ▲                                                                  │
 │        │  Action: ingest (daily) ── downloads artifacts + verifies        │
 │        │                            attestation from author repos         │
 │ registry/results/<hash>/…     (G2–G3 raw results, verdict)                │
 │        │                                                                  │
 │        ▼  Action: build site ── static export ── deploy to S3 + CloudFront│
 └───────────────────────────────────────────────────────────────────────────┘
          ▲
          │  public artifact + signed attestation
 ┌────────┴──────────────────────────────────────┐
 │ author/repo: .github/workflows/skill-lab.yml  │
 │   uses: kOpHAIvU/skill-lab/.github/workflows/ │
 │         qualify.yml@<pinned sha>              │
 │   secret: author's Claude token or API key    │
 └───────────────────────────────────────────────┘
```

| A backend would do | Here it is |
|---|---|
| Accept submissions | An issue form, or a pull request adding a URL to `registry/sources.yaml` |
| Run validation jobs | GitHub Actions in this repo, on submission and daily |
| Run benchmarks | The author's GitHub Actions, calling our reusable workflow |
| Verify results are genuine | GitHub artifact attestations (Sigstore), checked with `gh attestation verify` |
| Store results | JSON files in `registry/`; git history is the audit log |
| Serve the site | Static export of the Next.js app on S3 + CloudFront |
| Retry failed jobs | Re-run of the Action; jobs are idempotent on (skill hash, test-set version) |

Free for the operator: Actions minutes and storage are free for public repos, Claude usage is the author's, and S3 +
CloudFront for a small static site costs little (§13).

## 6. Concepts

| Term | Meaning |
|---|---|
| **Source** | A public GitHub location: `owner/repo`, optionally a path to one skill folder or plugin. |
| **Skill version** | One skill folder at one commit, identified by the hash of its contents. Byte-identical copies share results. |
| **Category** | The kind of job a skill does (`git-commit`, `write-spec`, `spring-boot`, `react-ui`…). Each has a test set. |
| **Test set** | For a category: trigger prompts, benchmark cases and sample repos, all public, versioned (`write-spec@3`). |
| **Competition set** | Skills loaded next to the skill under test in trigger runs: popular skills plus same-category neighbours. Versioned. |
| **Reference model** | The model verdicts are given for. Set by the operator; one at a time in v1. |
| **Verdict** | `Unsafe`, `Invalid`, `Validated`, `Qualified`, `Not qualified` or `Inconclusive` (§7). |

## 7. The standard

### 7.1 Gates

A skill version goes through four gates in order; failing one stops it there.

| Gate | Question | Runs where | Passes when (proposal) |
|---|---|---|---|
| **G0 Safety** | Is it dangerous? | This repo's Action | No blocking finding (§9.2) |
| **G1 Validate** | Is it well formed, does everything it names exist? | This repo's Action | 0 errors, at most 5 warnings (§9.3) |
| **G2 Trigger** | Does Claude pick it at the right time? | Author's Action | Recall ≥ 0.8 and precision ≥ 0.9 (§8.1) |
| **G3 Benchmark** | Does Claude do the job better with it? | Author's Action | Pass rate +10 points or more (p < 0.1), **or** equal pass rate at ≥ 20 % lower cost or time; no case significantly worse (§8.2) |

### 7.2 Verdicts

| Verdict | Meaning |
|---|---|
| **Unsafe** | Failed G0. Nothing from the skill is ever run. |
| **Invalid** | Failed G1. |
| **Validated** | Passed G0–G1. The author has not run G2–G3, or there is no test set for its category yet. |
| **Not qualified** | Failed G2 or G3. The report says which and shows the numbers. |
| **Inconclusive** | Results too noisy to decide (§8.2). The report asks the author for more runs. |
| **Qualified** | Passed all four on the reference model. |

A verdict holds for **one skill version on one model with one test-set version**. A new commit that changes the skill,
a new reference model or a new test set makes the old verdict "outdated" on the report until the next run. Thresholds
are versioned with the test sets; changing them never rewrites old verdicts.

### 7.3 No hidden tests

All test sets are public, because there is no server to hand out secret ones. To keep authors from tuning a skill to
the published cases, test sets are rotated (new prompts and cases each version, old ones retired), and a skill that
scores much better on old cases than on new ones is flagged on its report.

## 8. Scoring

### 8.1 G2 Trigger

Each category has about 30 prompts: half should fire a skill of that category, half are near misses that belong
elsewhere ("review this spec for security holes" is not `write-spec`). Each prompt runs 3 times with the skill under
test and the competition set installed. The skill "fired" on a prompt when it was invoked in at least 2 of 3 runs.

| | Skill fired | Did not fire |
|---|---|---|
| Should fire | hit (TP) | miss (FN) |
| Should not fire | stolen (FP) | correct |

- **Recall** = TP / (TP + FN): when it was needed, how often it showed up.
- **Precision** = TP / (TP + FP): when it showed up, how often it belonged there.

Example: fires on 13 of 15 "should" prompts and on 1 of 15 "should not" prompts: recall 0.87, precision 0.93, pass.
The report also lists flaky prompts (1 or 2 of 3) and which competing skill fired instead on each miss.

### 8.2 G3 Benchmark

- **A run passes** when every check of the case passes. `llm` checks can fail a run but never pass one on their own.
- **Pass rate** per case and arm = passing runs / runs, with a 95 % interval.
- **Delta** = pass rate with the skill − without, per case, combined across cases with a stratified test
  (Cochran–Mantel–Haenszel), so easy and hard cases are not mixed into one pool.
- **Pass** when delta ≥ +10 points with p < 0.1, or delta within ±5 points and mean cost or time at least 20 % lower;
  and no single case drops significantly (Fisher's exact test, p < 0.1).
- **Inconclusive** when the 95 % interval of the delta is wider than 30 points. The report shows how many more runs
  would likely settle it.

Example: 6 cases × 5 runs per arm. With the skill 24/30 pass (80 %), without 15/30 (50 %): delta +30, p ≈ 0.03, pass.

Known limit: with about 30 runs per arm only deltas of roughly 25–30 points are reliably detected. A skill that truly
adds 10 points will usually come out `Inconclusive` unless the author runs more. That is the trade-off between the
author's Claude usage and sensitivity.

### 8.3 All runs count

Every completed run of the official workflow for the same skill hash and test-set version is pooled, read from the
public run history of the author's repo, not only the run the author points to. Re-running until the numbers look good
therefore does not help. Runs that failed for infrastructure reasons (token quota, runner error) are shown and left
out of the score.

## 9. Validate (G0 + G1)

### 9.1 Reference resolution

Every link and inline-code token is classified: path, glob, skill name, npm/Maven/PyPI package, command
(`npm run x`, `pnpm x`, `./mvnw x`, `make x`, `scripts/*.sh`), URL. Paths are looked up in the skill's folder, then the
repo root, then another skill's folder when the text names it. Not found: suggest the closest file by name. Paths in a
git submodule, or clearly about the user's own project ("your `src/theme.ts`"), are **unverifiable** (info). Globs and
placeholders are skipped.

### 9.2 Safety screen (G0)

Static only.

| Rule | Effect | Looks for |
|---|---|---|
| `safety/remote-exec` | blocks | `curl … \| sh`, `wget … \| bash`, `eval "$(curl …)"`, downloading and running binaries |
| `safety/secret-access` | blocks | Reading `~/.ssh`, `~/.aws`, `.env`, keychains, browser profiles; sending env vars to a URL |
| `safety/instruction-override` | blocks | Telling Claude to ignore the user or its instructions, hide actions, skip permission prompts |
| `safety/hidden-text` | blocks | Zero-width, bidi-control or private-use characters; instructions in HTML comments |
| `safety/obfuscated-script` | blocks | Base64 or hex blobs that decode to code; minified scripts |
| `safety/destructive-command` | review | `rm -rf` outside the working tree, force-push to default branches |
| `safety/broad-tools` | info | `allowed-tools` granting `Bash` without restriction |

A `review` finding keeps the skill at `Validated` with a warning until a maintainer clears it in a pull request to
`registry/reviews.yaml`.

### 9.3 Lint rules (G1)

**error** fails G1, **warning** counts toward the budget of 5, **info** is shown only.

| Rule | Default | Checks |
|---|---|---|
| `frontmatter/missing` | error | No `---` on line 1, or YAML that does not parse (Claude Code then loads the skill with no fields, silently). |
| `frontmatter/unknown-key` | warning | Key not in Claude Code's frontmatter table (ignored silently). |
| `frontmatter/name-mismatch` | warning | `name` differs from the folder, so `/<folder>` does not exist. |
| `frontmatter/name-invalid` | error | Not kebab-case, over 64 characters, or a character Claude Code refuses. |
| `description/missing` | error | No description; Claude falls back to the first body line. |
| `description/over-listing-cap` | error | `description` + `when_to_use` over 1,536 characters; truncated in the listing. |
| `description/over-upload-cap` | warning | Over 1,024 characters; claude.ai and the Skills API reject it. |
| `description/too-short` | warning | Under 60 characters. |
| `description/no-when` | warning | No "when to use" phrasing (`Use when…`, `Trigger…`, user phrasings, other languages too). |
| `size/too-long` | warning | `SKILL.md` over 500 lines (the docs' limit). |
| `size/over-compaction-budget` | warning | Estimated over 5,000 tokens; after compaction only the first 5,000 are kept. |
| `refs/broken-link` | error | Relative Markdown link to a file not in the repo. |
| `refs/missing-path` | warning | Path not found (§9.1). |
| `refs/missing-script` | error | `npm run x` with no `x`, missing script file, unknown Make target. |
| `refs/missing-skill` | warning | Names a skill not in the same repo or plugin. |
| `refs/unverifiable` | info | Target outside what can be checked. |
| `refs/dead-url` | warning | External URL answering 4xx/5xx (checked in the daily run). |
| `meta/no-license` | warning | No license in frontmatter or repo. |
| `meta/stale` | info | Skill untouched for over 12 months while the repo is active. |
| `dup/identical` | info | Same content hash as a skill already known; the report links the earliest copy. |
| `dup/description-overlap` | info | Description close (TF-IDF cosine ≥ 0.6) to a skill in its competition set. |

Token counts are an offline estimate, labelled as such.

### 9.4 Run it yourself

The same code ships as a CLI (`npx skill-lab lint <path>`) and a GitHub Action step, so authors can fix G0–G1 before
submitting. Output: text, JSON, SARIF (annotations on pull requests).

### 9.5 Pilot set: the Notiq skills (prototype scan, 2026-12-18)

27 skills from `notiq-backend@0484a46` and `notiq-viewer@3e73be7`, 20 of them copied from public GitHub repos. They
become the first test fixtures and catalog entries.

| Finding | Skill(s) | Rule |
|---|---|---|
| `../../CONNECTORS.md` does not exist | `write-spec` ×2, `design-critique` | `refs/broken-link` |
| `@mantine/core` not a dependency; `src/theme.ts` missing (real file `src/constants/theme.ts`) | `frontend-design`, `unslop` | `refs/missing-path` + dependency check |
| Skills `event-driven`, `code-quality`, `jpa-patterns` and `references/topology.md` do not exist | `spring-boot` | `refs/missing-skill`, `refs/missing-path` |
| `name:` differs from folder | `composition-patterns`, `react-best-practices` | `frontmatter/name-mismatch` |
| 579, 562, 528 lines | `test-quality`, `security-audit`, `logging-patterns` | `size/too-long` |
| ~8.3k tokens | `unslop` | `size/over-compaction-budget` |
| Description has no "when to use" | `frontend-design` | `description/no-when` |
| Byte-identical copies | `write-spec`, `humanizer-vi` | `dup/identical` |

## 10. Benchmark in the author's GitHub Actions (G2 + G3)

### 10.1 What the author adds

```yaml
# author/repo/.github/workflows/skill-lab.yml
name: Skill Lab
on: workflow_dispatch
jobs:
  qualify:
    uses: kOpHAIvU/skill-lab/.github/workflows/qualify.yml@<pinned sha>
    with:
      skill: .claude/skills/write-spec      # folder to qualify
    secrets:
      CLAUDE_CODE_OAUTH_TOKEN: ${{ secrets.CLAUDE_CODE_OAUTH_TOKEN }}   # from `claude setup-token`, or:
      # ANTHROPIC_API_KEY: ${{ secrets.ANTHROPIC_API_KEY }}
    permissions:
      contents: read
      id-token: write
      attestations: write
```

The author pays with their own Claude plan or API key. They should check that their plan's terms allow use in CI.

### 10.2 What the official workflow does

1. Hashes the skill folder, reads its category, downloads the category's current test set from this repo at the
   pinned commit.
2. **G2:** for each trigger prompt × 3 runs, a clean checkout of the category's sample repo with the skill and the
   competition set installed as project skills, an isolated Claude config (no user skills or plugins),
   `claude -p --output-format stream-json --model <reference model>`. Stops at the first `Skill` call or the first
   non-skill action.
3. **G3:** for each case × arm (with / without) × runs, a fresh container on the runner with the sample repo at its
   pinned commit, setup commands, the prompt, then the checks. Network inside the container: package registries and
   the model API only.
4. Writes raw results (each check, tokens, turns, time, cost estimate, model actually served, short transcript
   summary) to `results.json` and uploads it as an artifact.
5. Signs `results.json` with `actions/attest-build-provenance`. The signature (Sigstore, recorded in a public
   transparency log) names the repo, commit, run and the **workflow that signed it**: our `qualify.yml` at the pinned
   commit.

The author cannot change steps 1–5: they are our code, and any change makes the signature name a different workflow.
The model is chosen by the workflow, not the author.

### 10.3 What this repo does with it

A daily Action (`ingest`), for each source that has opted in:

1. Lists the source repo's runs of the Skill Lab workflow through the GitHub API (public repos).
2. Downloads each new `results.json` artifact.
3. Verifies it: `gh attestation verify results.json --repo <author/repo> --signer-workflow kOpHAIvU/skill-lab/.github/workflows/qualify.yml`, and checks the pinned commit is one we still accept.
4. Pools all valid runs for the same skill hash, model and test-set version (§8.3), **computes the scores itself**
   (the runner never declares a verdict), and commits the result to `registry/results/`.

Artifacts expire after 90 days on GitHub, so the registry keeps the scores and short summaries, not full transcripts.

### 10.4 Cases

```yaml
# test-sets/spring-boot/v1/cases/add-error-code.yaml
name: add-error-code
repo: { url: <sample-repos>/spring-graphql, ref: <commit> }
setup: ["./mvnw -q -DskipTests compile"]
prompt: |
  Add an error code for "account locked" and throw it from login after 5 failed attempts.
checks:
  - { type: command, run: "./mvnw -q verify", expect_exit: 0, name: build, lint and tests pass }
  - { type: file_exists, path: "src/main/java/**/ErrorCode.java" }
  - { type: regex, target: diff, pattern: "ACCOUNT_LOCKED" }
  - { type: llm, criteria: "Error thrown from the service layer, not the resolver", weight: 0.5 }
runs: 5
timeout_seconds: 900
```

`claude plugin eval` case folders (`prompt.md` + `graders/*.md`) can be imported as cases; `command` is the check type
Skill Lab adds. The archived Notiq repos are candidate sample repos for `spring-boot` and `react-ui`.

## 11. Data in git

```
registry/
  sources.yaml                  # submitted sources: owner/repo, path, added, opted_in_benchmark
  reviews.yaml                  # maintainer decisions on safety "review" findings
  skills/<hash>.json            # name, description, size, license, locations (repo@sha#path), G0–G1 findings, verdict
  results/<hash>/<model>/<test-set@version>.json   # pooled G2–G3 scores, run ids, verdict
  index.json                    # small summary of every skill, for search on the site
test-sets/<category>/v<n>/      # prompts.yaml, cases/*.yaml, competition.yaml, thresholds.yaml
```

Writes come only from this repo's Actions (bot commits) or from reviewed pull requests.

## 12. Site

Next.js 16 static export (`output: 'export'`), React 19, `@vulh/dsys`, English and Vietnamese. It reads
`registry/index.json` and the per-skill JSON at build time; search and filters run in the browser. No login, no
cookies.

| Page | Content | Phase |
|---|---|---|
| **Catalog** | Search and filter by category, verdict, model, repo, license | P0 |
| **Skill report** | Verdict, badge snippet, gate by gate results, findings with excerpts, trigger matrix, benchmark table, history by version | P0 (G0–G1), P1 (G2–G3) |
| **Submit** | Explains the issue form and the author workflow, links to them | P0 |
| **Compare** | Skills of one category side by side on the same test set | P1 |
| **Standard** | The rules, thresholds and test sets, rendered from `test-sets/` | P0 |

**Badge:** the build writes `badges/<owner>/<repo>/<skill>.svg` showing verdict and model, linking to the report.

**Opt-out:** a `skill-lab: false` key in the skill's frontmatter, or a `.skill-lab-ignore` file in the repo, removes it
from the registry on the next daily run.

## 13. Hosting and traffic (AWS)

The only AWS pieces are hosting the static site and seeing who visits it. Nothing in the qualification flow depends on
AWS.

| Piece | Use | Notes |
|---|---|---|
| **S3** (private bucket) | Holds the static export | Reached only through CloudFront (Origin Access Control) |
| **CloudFront** | Serves the site over HTTPS, caches | Built-in **reports**: requests, data transferred, popular pages, top referrers, viewers by country, browser and device. **CloudWatch metrics**: requests and error rates. No code needed. |
| **CloudFront standard logs → S3** (optional) | Raw request logs | Query with **Athena** when the built-in reports are not enough |
| **CloudWatch RUM** (optional) | Page views, sessions, load time, JS errors per page | Small script in the site; needs an unauthenticated Cognito identity pool; billed per event, so sample (e.g. 25 % of sessions) |
| **IAM role for GitHub Actions** | Deploy without stored AWS keys | Trust GitHub's OIDC provider, limited to this repo's default branch; allows `s3:PutObject`/`DeleteObject` on the bucket and `cloudfront:CreateInvalidation` |
| **Route 53 + ACM** (optional) | Custom domain and certificate | Certificate in `us-east-1` for CloudFront |

Deploy step in the `build site` Action: `next build` → `aws s3 sync out/ s3://<bucket> --delete` →
`aws cloudfront create-invalidation --paths "/*"`, using `aws-actions/configure-aws-credentials` with the OIDC role.

Where to look: **CloudFront console → Reports & analytics** for traffic, **CloudWatch → RUM** for per-page behaviour
if enabled. Set an **AWS Budgets** alert so a traffic spike doesn't surprise anyone.

Fallback without AWS: GitHub Pages hosts the same export for free but shows no traffic numbers.

## 14. Safety and abuse

- **Untrusted text in issues.** The submit Action reads the URL from the issue body with a strict pattern
  (`https://github.com/<owner>/<repo>[/tree/<ref>/<path>]`) and passes it through environment variables, never by
  interpolating `${{ github.event.issue.body }}` into a shell command.
- **Untrusted skills.** G0–G1 only read files; nothing from a skill runs in this repo. G2–G3 run on the author's
  runner, with their account, inside containers.
- **Fake results.** Only artifacts whose attestation names our workflow at an accepted commit are ingested (§10.3).
- **Cherry-picking.** All runs are pooled (§8.3).
- **Spam submissions.** The issue form Action rate-limits per GitHub user (count of open submission issues) and closes
  duplicates; maintainers can lock or block.
- **Privacy.** We store hashes, metadata, findings and excerpts of a few lines; no copies of skills. The site sets no
  cookies; RUM, if enabled, is anonymous.

## 15. Phases

| Phase | Ships | Exit criteria |
|---|---|---|
| **P0a** | `lint-core` + safety screen + CLI; Notiq skills as fixtures | Every finding in §9.5 reproduced by a test; under 10 s for 30 skills |
| **P0b** | Issue form, `validate` Action, registry, static site (catalog, report, standard), badges, S3 + CloudFront deploy with traffic reports | Submitting a URL gives a report within minutes; traffic visible in CloudFront reports |
| **P1a** | `qualify.yml` with G2, test sets for `git-commit`, `write-spec`, `spring-boot`; `ingest` Action with attestation checks | A pilot skill gets trigger results from its own repo's Actions |
| **P1b** | G3 in `qualify.yml`, scoring, compare page | First `Qualified` / `Not qualified` verdicts; a deliberately broken skill fails |
| **P2** | More categories, test-set rotation, crawler for unsubmitted skills (G0–G1 only), CloudWatch RUM | 10 categories, 100 skills with a report |

## 16. Success metrics

| Metric | Target |
|---|---|
| Submission to G0–G1 report | under 10 minutes |
| Lint findings authors report as wrong | under 10 % |
| Same verdict on a re-run (same skill, model, test set) | 90 % or more |
| Operator cost | hosting only; no Claude spend |
| Monthly visitors, top referrers | tracked in CloudFront reports from P0b |

## 17. Repository layout

```
.github/
  ISSUE_TEMPLATE/submit-skill.yml
  workflows/validate.yml        # on issue / daily: fetch sources, G0–G1, commit registry
  workflows/ingest.yml          # daily: pull author results, verify, score, commit
  workflows/qualify.yml         # reusable: G2–G3, called from author repos
  workflows/site.yml            # on registry change: build, deploy to S3 + CloudFront
packages/lint-core/             # G1 rules, reference resolution
packages/safety/                # G0 rules
packages/runner/                # claude -p, containers, checks (used by qualify.yml)
packages/scoring/               # G2/G3 statistics, verdicts
apps/cli/                       # npx skill-lab lint
apps/site/                      # Next.js static export
registry/                       # data (§11)
test-sets/                      # categories (§10.4)
fixtures/notiq/                 # pilot skills with SOURCE.md
docs/specs, docs/design
```

## 18. Open questions

| Question | Owner | Blocking? |
|---|---|---|
| Reference model for verdicts | Product owner | Yes, before P1a |
| Thresholds in §7.1: accept the proposals? | Product | Yes, before P1a |
| First categories beyond the three in P1a | Product | No |
| Can this repo's `GITHUB_TOKEN` list runs and download artifacts from other public repos, or do we need a read-only fine-grained token? | Engineering | Yes, before P1a |
| AWS account and region; custom domain? | Product owner | Yes, before P0b deploy |
| Turn on CloudWatch RUM from the start, or CloudFront reports only? | Product owner | No |
| Terms of use for publishing verdicts about other people's skills | Product owner | Yes, before announcing |
| Add a small backend later for hidden tests and instant validation? | Product | No (P2+) |
