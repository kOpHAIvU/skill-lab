# Spec: Skill Lab, an independent place to check, benchmark and improve Claude skills from GitHub

| | |
|---|---|
| Status | Draft v2 for review |
| Repo | `kOpHAIvU/skill-lab` |
| Design | [`docs/design/skill-lab`](../design/skill-lab/README.md) · live canvas: [Skill Lab linter wireframe](https://claude.ai/artifact/95vfDjYyChq5vAQhtTjAG2) (early screens) |
| Date | 2026-12-18 |
| History | v1 was first drafted in `notiq-backend` (branch `docs/skill-lab-spec`) with a backend on RabbitMQ and DynamoDB, then rewritten with **no backend**: GitHub stores the data and runs the jobs. **v2** (this version) adds check levels the author chooses (§6), a token budget with dry-run, shared baselines and early stopping (§10), a local private mode (§5.2), and turns every finding into a **fix list** for the author (§11). It also fixes the scoring rules (§9.2) and closes the deleted-run loophole (§9.3). |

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
- **What should the author change?** Even when a problem is found, the author is left to guess the fix.

Claude cannot answer these about a skill by reading it: it has not opened the repo the skill points at, cannot measure
its own trigger rate over many runs, and cannot grade its own work without bias. It takes an outside harness.

Measuring with Claude costs tokens, and a full benchmark costs a lot of them. Most authors do not need a full benchmark
to find their problems: in our pilot (§8.5) every finding came from free static checks. The tool must therefore be
**cheap by default** and let each author decide how much they want to spend.

We saw all of this in our own repos. 20 of the 27 Notiq skills were copied from GitHub, and a first scan (§8.5) found
broken links, a skill still teaching a UI library the app had dropped, references to skills that don't exist, and
skills too long to survive context compaction. None of it was visible without tooling.

## 2. Goals

1. **One independent place** where anyone can submit a GitHub skill and get a verdict.
2. **Free by default.** Static checks (lint + safety) run for every skill at zero token cost.
3. **The author chooses the depth and the budget** (§6): which questions to answer (fires correctly? helps? cheaper?),
   which level of checks, which cases, and a hard cap on runs and cost.
4. **Actionable output.** Every finding comes with where it is, why it matters, the evidence and a **suggested fix**
   (§11). We propose changes; the author decides.
5. **A published standard** (§7): the same gates, thresholds and test sets for every skill, so verdicts compare.
6. **Safe**: nothing from a skill runs in this repo; benchmarks run sandboxed with the author's own key; secrets never
   reach results (§15).
7. Tie every verdict to an exact **skill version (content hash) and model**, and re-check when either changes.
8. **Cost the operator nothing but hosting.** No servers to run, no Claude bill (§5, §10).
9. Let the operator **see traffic** to the site (§14).

## 3. Non-goals

- **A backend service** in v1: no API server, no queue, no database. GitHub is the backend (§5).
- **Changing skills automatically.** We suggest fixes and can produce a patch; we never commit to an author's repo or
  open pull requests on their behalf. The author (or skill-creator) applies them.
- **A marketplace.** We don't host, install or redistribute skills. We store hashes, findings and short excerpts.
- **A security guarantee.** The safety screen blocks obvious abuse. "Qualified" means "works and helps", not "audited".
- **Hidden test cases.** Without a server there is nowhere to keep them secret (§7.4).
- **Accounts and login.** Nobody signs in (§13).

## 4. What exists today

Checked on 2026-12-18 against Claude Code 2.1.352, its docs (`code.claude.com/docs/en/plugin-evals`, `/commands`,
`/skills`) and the skill-creator skill's scripts. All three are tools an author runs on their own skill. None gives an
independent, comparable verdict, and none turns results into a fix list.

| Need | `claude plugin eval` | `/skill-doctor` | skill-creator | Skill Lab |
|---|---|---|---|---|
| Frontmatter rules | – (`claude plugin validate`: schema only) | – | `quick_validate.py`: name ≤ 64 kebab-case, description ≤ 1024, allowed keys | Same, plus Claude Code's own (1,536-char listing cap, unknown keys and broken YAML ignored silently) |
| Referenced paths, scripts, packages, links exist | – | – | – | **Yes** |
| Safety screen | – | – | – | **Yes** |
| Context cost and usage | – | Yes, for your installed skills | – | Size and token estimate |
| Trigger rate | Indirect (`tool_used: Skill` grader) | – | `run_loop.py`, skill alone | **With competing skills**, confusion matrix |
| With vs without skill | Yes (Δ) | – | Yes, mean ± stddev | Yes, with significance |
| Graders that run commands | – ("There are no custom-code graders") | – | Agent-graded assertions | **Yes**, `command` check |
| Author-set budget, dry-run, early stop | – | – | – | **Yes** |
| Fix suggestions per finding | – | – | Rewrites on request | **Yes**, with evidence and patch |
| Shared test sets per kind of skill | – | – | – | **Yes** |
| History per skill version and model | – | – | – | **Yes** |
| Independent verdict, badge, public report | – | – | – | **Yes** |

## 5. How it works

Think of a vehicle inspection station. The paperwork check is free and done for every car. A road test costs fuel, so
the owner decides whether to take one, how long it lasts and what to test, and pays for the fuel.

- **Static checks** (lint + safety) read the skill's files and never run anything: is it dangerous, is it well formed,
  does everything it mentions still exist? Seconds, free, done for every skill.
- **Claude checks** give Claude prompts and jobs with and without the skill and measure the result. They cost tokens,
  so they run only when the author asks, at the level and budget the author sets (§6), with the author's Claude
  account.
- **Every finding becomes a fix suggestion** in the report (§11).

### 5.1 Official mode (public verdict)

```
                         kOpHAIvU/skill-lab (this repo)
 ┌───────────────────────────────────────────────────────────────────────────┐
 │ registry/sources.yaml ◄── issue form "Submit a skill" (Action adds it)    │
 │        │                                                                  │
 │        ▼  Action: validate (on submit + daily)  — L0, free                │
 │ registry/skills/<hash>.json   (findings, fixes, G0–G1 verdict)            │
 │        ▲                                                                  │
 │        │  Action: ingest (hourly) ── downloads artifacts + verifies       │
 │        │                             attestation from author repos        │
 │ registry/results/<hash>/…     (L1–L4 results, fixes, verdict)             │
 │ registry/baselines/…          (shared "without skill" runs)               │
 │        │                                                                  │
 │        ▼  Action: build site ── static export ── deploy to S3 + CloudFront│
 └───────────────────────────────────────────────────────────────────────────┘
          ▲
          │  public artifact + signed attestation
 ┌────────┴──────────────────────────────────────┐
 │ author/repo: .github/workflows/skill-lab.yml  │
 │   uses: kOpHAIvU/skill-lab/.github/workflows/ │
 │         qualify.yml@<pinned sha>              │
 │   config: .skill-lab.yml (level, budget…)     │
 │   secret: author's Anthropic API key          │
 └───────────────────────────────────────────────┘
```

| A backend would do | Here it is |
|---|---|
| Accept submissions | An issue form, or a pull request adding a URL to `registry/sources.yaml` |
| Run static checks | GitHub Actions in this repo, on submission and daily |
| Run Claude checks | The author's GitHub Actions, calling our reusable workflow with the author's config and budget |
| Verify results are genuine | GitHub artifact attestations (Sigstore), checked with `gh attestation verify` |
| Store results | JSON files in `registry/`; git history is the audit log |
| Serve the site | Static export of the Next.js app on S3 + CloudFront |
| Retry failed jobs | Re-run of the Action; jobs are idempotent on (skill hash, test-set version) |

Free for the operator: Actions minutes and storage are free for public repos, Claude usage is the author's, and S3 +
CloudFront for a small static site costs little (§14).

### 5.2 Local mode (private feedback)

The same checks run on the author's machine or in a private repo's CI:

```
npx skill-lab check .claude/skills/write-spec --level 2 --dry-run   # shows planned runs, spends nothing
npx skill-lab check .claude/skills/write-spec --level 2             # uses ANTHROPIC_API_KEY from the environment
```

Local results are **not signed and not published**. They give the author the same report and fix list for iterating
privately, but never produce a public verdict or badge. This is the recommended loop: fix locally until clean, then run
the official workflow once for a verdict.

## 6. Check levels

The author picks a level; each level includes the ones below it. Levels 0–2 are for feedback; levels 3–4 are the gates
that decide `Qualified`.

| Level | What it does | Claude calls (default test set) | What the author gets | Gate |
|---|---|---|---|---|
| **L0 Static** | Safety screen + lint (§8) | **0** | Findings with location and suggested fix; autofix patch where safe | G0, G1 |
| **L1 Review** | One Claude call reads the skill and the L0 findings and reviews description, structure and length | 1–2 | Proposed description rewrite, sections to cut or move to reference files | – (advice only) |
| **L2 Quick trigger** | 10 trigger prompts × 1 run, cheap model allowed, stop at the first skill choice | ~10 short runs | Which prompts missed, which competing skill fired instead | – (advice only) |
| **L3 Trigger** | Full trigger test (§9.1): ~30 prompts × 3 runs with the competition set | ~90 short runs | Recall, precision, confusion matrix, fix suggestions | G2 |
| **L4 Benchmark** | With vs without skill on the cases the author selects (§9.2), with shared baselines and early stopping (§10.3) | 2 × cases × runs, often fewer | Pass-rate delta per case, cost and time delta, why runs failed | G3 |

A "short run" stops at the first `Skill` call or first non-skill action, so it costs a small fraction of a benchmark run.
L1 and L2 never change a verdict: an LLM review is an opinion, and 10 single runs are too few to decide.

### 6.1 What the author declares

The official workflow and the CLI read `.skill-lab.yml` at the repo root (or next to the skill):

```yaml
# .skill-lab.yml
skills:
  - path: .claude/skills/write-spec
    category: write-spec          # optional; inferred from the description when missing
goals: [trigger, quality]         # any of: trigger, quality, cost — skips checks that answer nothing asked
level: 3                          # 0–4
models:
  trigger: <cheap model>          # used for L2 only; L3–L4 always use the reference model
budget:
  max_runs: 120                   # hard cap across all Claude runs in one workflow run
  max_cost_usd: 5                 # hard cap on the estimated cost
cases: [add-error-code, rename-field]   # L4: subset of the category's cases; omit = all
runs_per_case: 5                  # L4: maximum per arm; early stopping may use fewer
```

Rules:

- `goals` narrows the work: `[trigger]` never runs L4; `[cost]` runs L4 but reports only the cost/time delta.
- A verdict needs the gate's full test set. If the author limits `cases`, the report shows the results but the skill
  stays `Validated` for G3 and the report says which cases are missing.
- Settings that would bias a verdict (model, thresholds, test-set version, competition set) cannot be changed by the
  author; they come from the pinned workflow.

### 6.2 Dry-run and hard caps

- Every run starts with a **plan**: levels, prompts, cases, runs per arm, baseline runs reused, and an estimated token
  count and cost. `--dry-run` (CLI) or `dry_run: true` (workflow input) prints the plan and stops.
- When either cap in `budget` is about to be exceeded, the runner stops scheduling new runs, finishes the ones in
  flight, and writes partial results marked `budget_reached`. Partial results are reported but never produce a verdict.

## 7. The standard

### 7.1 Concepts

| Term | Meaning |
|---|---|
| **Source** | A public GitHub location: `owner/repo`, optionally a path to one skill folder or plugin. |
| **Skill version** | One skill folder at one commit, identified by the hash of its contents. Byte-identical copies share results. |
| **Category** | The kind of job a skill does (`git-commit`, `write-spec`, `spring-boot`, `react-ui`…). Each has a test set. |
| **Test set** | For a category: trigger prompts, benchmark cases and sample repos, all public, versioned (`write-spec@3`). |
| **Competition set** | Skills loaded next to the skill under test in trigger runs: popular skills plus same-category neighbours. Versioned. |
| **Baseline** | Pooled "without skill" runs for one (test-set version, case, reference model, workflow version). Shared by every skill of the category (§10.3). |
| **Reference model** | The model verdicts are given for. Set by the operator; one at a time in v1. |
| **Level** | How deep the author asked to check (§6). |
| **Fix** | A suggested change attached to a finding (§11). |
| **Verdict** | `Unsafe`, `Invalid`, `Validated`, `Qualified`, `Not qualified` or `Inconclusive` (§7.3). |

### 7.2 Gates

A skill version goes through four gates in order; failing one stops it there. G0–G1 always run; G2–G3 run only when the
author asks for L3–L4.

| Gate | Question | Runs where | Passes when (proposal) |
|---|---|---|---|
| **G0 Safety** | Is it dangerous? | This repo's Action | No blocking finding (§8.2) |
| **G1 Validate** | Is it well formed, does everything it names exist? | This repo's Action | 0 errors, at most 5 warnings (§8.3) |
| **G2 Trigger** | Does Claude pick it at the right time? | Author's Action (L3) | Recall ≥ 0.8 and precision ≥ 0.9 (§9.1) |
| **G3 Benchmark** | Does Claude do the job better with it? | Author's Action (L4) | See §9.2 |

### 7.3 Verdicts

| Verdict | Meaning |
|---|---|
| **Unsafe** | Failed G0. Nothing from the skill is ever run, and the official workflow refuses L1–L4 for it. |
| **Invalid** | Failed G1. L1–L2 are still allowed so the author can get fix advice; L3–L4 are refused. |
| **Validated** | Passed G0–G1. The author has not run G2–G3, ran them partially, or there is no test set for its category yet. |
| **Not qualified** | Failed G2 or G3. The report says which, shows the numbers and lists fixes. |
| **Inconclusive** | G3 could not decide either way (§9.2). The report shows how many more runs would likely settle it. |
| **Qualified** | Passed all four on the reference model. |

A verdict holds for **one skill version on one model with one test-set version**. A new commit that changes the skill,
a new reference model or a new test set makes the old verdict "outdated" on the report until the next run. Thresholds
are versioned with the test sets; changing them never rewrites old verdicts.

### 7.4 No hidden tests

All test sets are public, because there is no server to hand out secret ones. To keep authors from tuning a skill to
the published cases, test sets are rotated (new prompts and cases each version, old ones retired), and a skill that
scores much better on old cases than on new ones is flagged on its report.

## 8. Static checks (L0: G0 + G1)

### 8.1 Reference resolution

Every link and inline-code token is classified: path, glob, skill name, npm/Maven/PyPI package, command
(`npm run x`, `pnpm x`, `./mvnw x`, `make x`, `scripts/*.sh`), URL. Paths are looked up in the skill's folder, then the
repo root, then another skill's folder when the text names it. Not found: suggest the closest file by name (this becomes
the fix, §11). Paths in a git submodule, or clearly about the user's own project ("your `src/theme.ts`"), are
**unverifiable** (info). Globs and placeholders are skipped.

### 8.2 Safety screen (G0)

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

### 8.3 Lint rules (G1)

**error** fails G1, **warning** counts toward the budget of 5, **info** is shown only. The last column is the fix the
report proposes (§11).

| Rule | Default | Checks | Suggested fix |
|---|---|---|---|
| `frontmatter/missing` | error | No `---` on line 1, or YAML that does not parse (Claude Code then loads the skill with no fields, silently). | Show the parse error; propose a minimal valid block |
| `frontmatter/unknown-key` | warning | Key not in Claude Code's frontmatter table (ignored silently). | Nearest valid key, or remove |
| `frontmatter/name-mismatch` | warning | `name` differs from the folder, so `/<folder>` does not exist. | Rename field or folder (patch) |
| `frontmatter/name-invalid` | error | Not kebab-case, over 64 characters, or a character Claude Code refuses. | Kebab-case version (patch) |
| `description/missing` | error | No description; Claude falls back to the first body line. | Draft from the first paragraph (L1 improves it) |
| `description/over-listing-cap` | error | `description` + `when_to_use` over 1,536 characters; truncated in the listing. | Show the cut point; L1 proposes a shorter one |
| `description/over-upload-cap` | warning | Over 1,024 characters; claude.ai and the Skills API reject it. | As above |
| `description/too-short` | warning | Under 60 characters. | Add "Use when…" with user phrasings |
| `description/no-when` | warning | No "when to use" phrasing (`Use when…`, `Trigger…`, user phrasings, other languages too). | Template sentence to add |
| `size/too-long` | warning | `SKILL.md` over 500 lines (the docs' limit). | Largest sections to move to `references/` |
| `size/over-compaction-budget` | warning | Estimated over 5,000 tokens; after compaction only the first 5,000 are kept. | Same, plus what falls past the cut |
| `refs/broken-link` | error | Relative Markdown link to a file not in the repo. | Closest existing file (patch), or remove |
| `refs/missing-path` | warning | Path not found (§8.1). | Closest existing file |
| `refs/missing-script` | error | `npm run x` with no `x`, missing script file, unknown Make target. | Closest existing script/target |
| `refs/missing-skill` | warning | Names a skill not in the same repo or plugin. | Closest skill name, or state it is external |
| `refs/unverifiable` | info | Target outside what can be checked. | – |
| `refs/dead-url` | warning | External URL answering 4xx/5xx (checked in the daily run; 401, 403, 405 and 429 mean "refused", not "gone", and private addresses are never requested). | Remove or replace; archived URL if one exists |
| `meta/no-license` | warning | No license in frontmatter or repo. | Add `license:` |
| `meta/stale` | info | Skill untouched for over 12 months while the repo is active. | – |
| `dup/identical` | info | Same content hash as a skill already known; the report links the earliest copy. | Link to upstream |
| `dup/description-overlap` | info | Description close (TF-IDF cosine ≥ 0.6) to a skill in its competition set. | Words that overlap; L2–L3 confirm whether it steals prompts |

Token counts are an offline estimate, labelled as such.

### 8.4 Run it yourself

The same code ships as a CLI (`npx skill-lab lint <path>`, or `npx skill-lab check <path> --level 0`) and a GitHub
Action step, so authors can fix G0–G1 before submitting. Output: text, JSON, SARIF (annotations on pull requests), and
`--fix-patch out.diff` for the fixes that are safe to apply mechanically (§11.2).

### 8.5 Pilot set: the Notiq skills (prototype scan, 2026-12-18)

27 skills from `notiq-backend@0484a46` and `notiq-viewer@3e73be7`, 20 of them copied from public GitHub repos. They
become the first test fixtures and catalog entries. Every finding below came from L0, at zero token cost.

| Finding | Skill(s) | Rule | Suggested fix |
|---|---|---|---|
| `../../CONNECTORS.md` does not exist | `write-spec` ×2, `design-critique` | `refs/broken-link` | Remove link or add the file |
| `@mantine/core` not a dependency; `src/theme.ts` missing (real file `src/constants/theme.ts`) | `frontend-design`, `unslop` | `refs/missing-path` + dependency check | Path → `src/constants/theme.ts`; flag the library section as outdated |
| Skills `event-driven`, `code-quality`, `jpa-patterns` and `references/topology.md` do not exist | `spring-boot` | `refs/missing-skill`, `refs/missing-path` | Remove references or mark as external |
| `name:` differs from folder | `composition-patterns`, `react-best-practices` | `frontmatter/name-mismatch` | Rename (patch) |
| 579, 562, 528 lines | `test-quality`, `security-audit`, `logging-patterns` | `size/too-long` | Sections to move to `references/` |
| ~8.3k tokens | `unslop` | `size/over-compaction-budget` | Same |
| Description has no "when to use" | `frontend-design` | `description/no-when` | Add "Use when…" |
| Byte-identical copies | `write-spec`, `humanizer-vi` | `dup/identical` | Link upstream |

## 9. Scoring (L3–L4: G2 + G3)

### 9.1 G2 Trigger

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
The report also lists flaky prompts (1 or 2 of 3) and which competing skill fired instead on each miss; these drive the
description fixes in §11.

L2 runs the first 10 prompts of the same set, once each. Its numbers are shown as "quick check" and never decide G2.

### 9.2 G3 Benchmark

- **A run passes** when every check of the case passes. `llm` checks can fail a run but never pass one on their own;
  they have no weight.
- **Pass rate** per case and arm = passing runs / runs, with a 95 % interval.
- **Delta** = pass rate with the skill − without, per case, combined across cases with a stratified test
  (Cochran–Mantel–Haenszel), so easy and hard cases are not mixed into one pool.
- **No case significantly worse**: no single case drops with Fisher's exact test p < 0.1. Required for a pass.

Decision, applied in this order:

1. **Pass (helps)** when delta ≥ +10 points and CMH p < 0.1.
2. **Pass (cheaper)** when delta is within ±5 points and mean cost or time is at least 20 % lower (one-sided test,
   p < 0.1).
3. **Fail** when a case is significantly worse, or the upper bound of the 90 % interval of the delta is below +10 points
   and the cost condition in 2 is not met (the skill clearly does not help enough).
4. **Inconclusive** otherwise. The report shows how many more runs per arm would likely settle it.

Example: 6 cases × 5 runs per arm. With the skill 24/30 pass (80 %), without 15/30 (50 %): delta +30, p ≈ 0.03, pass.

Known limit: with about 30 runs per arm only deltas of roughly 25–30 points are reliably detected. A skill that truly
adds 10 points will usually come out `Inconclusive` unless the author runs more. Shared baselines (§10.3) make extra
runs cheaper because only the "with skill" arm has to grow.

### 9.3 All runs count

Every completed run of the official workflow for the same skill hash and test-set version is pooled, read from the
public run history of the author's repo, not only the run the author points to. Re-running until the numbers look good
therefore does not help. Runs that failed for infrastructure reasons (token quota, runner error) or stopped at the
budget cap are shown and left out of the score.

Deleted runs: a repo admin can delete workflow runs and artifacts. To keep §9.3 honest:

- `ingest` runs **hourly** and records every run ID it sees, including runs still in progress, in
  `registry/runs/<owner>/<repo>.json` as soon as it sees them.
- Each signed `results.json` is also recorded in the public Sigstore transparency log. `ingest` compares the log
  entries for our signer workflow and that repo against the artifacts it could download.
- A run that was seen (or logged) and later disappears is listed on the report as **deleted**. Two or more deleted runs
  for one skill version mark its verdict "disputed" until a maintainer reviews it.

## 10. Claude checks in the author's GitHub Actions (L1–L4)

### 10.1 What the author adds

```yaml
# author/repo/.github/workflows/skill-lab.yml
name: Skill Lab
on: workflow_dispatch
jobs:
  qualify:
    uses: kOpHAIvU/skill-lab/.github/workflows/qualify.yml@<pinned sha>
    with:
      config: .skill-lab.yml          # levels, goals, cases, budget (§6.1)
      dry_run: false                  # true = print the plan and cost estimate only
    secrets:
      ANTHROPIC_API_KEY: ${{ secrets.ANTHROPIC_API_KEY }}
      # or CLAUDE_CODE_OAUTH_TOKEN, if the author's plan terms allow CI use
    permissions:
      contents: read
      id-token: write
      attestations: write
```

The author pays with their own API key (recommended) or Claude plan. They should check that their plan's terms allow
use in CI.

### 10.2 What the official workflow does

1. Hashes the skill folder, reads `.skill-lab.yml`, downloads the category's current test set and the current
   baselines (§10.3) from this repo at the pinned commit.
2. **Refuses** L1–L4 if the skill is `Unsafe` (its own copy of the G0 rules), and L3–L4 if it is `Invalid`.
3. **Plans** the work (§6.2): prompts, cases, runs per arm, baseline runs reused, estimated tokens and cost. Prints the
   plan. Stops here on `dry_run`.
4. **L1:** one `claude -p` call with the skill files and the L0 findings, asking for a review in a fixed JSON shape
   (description proposal, sections to cut, unclear instructions). No tools, no repo access.
5. **L2/L3:** for each trigger prompt × runs, a clean checkout of the category's sample repo with the skill and the
   competition set installed as project skills, an isolated Claude config (no user skills or plugins),
   `claude -p --output-format stream-json --model <model>`. Stops at the first `Skill` call or the first non-skill
   action.
6. **L4:** for each selected case, a fresh container on the runner with the sample repo at its pinned commit, setup
   commands, the prompt, then the checks. Runs the "with skill" arm, and the "without skill" arm only for the runs the
   shared baseline does not cover. Applies early stopping (§10.3). Network inside the container: package registries and
   the model API only.
7. Enforces the budget caps throughout (§6.2).
8. Writes raw results (each check, tokens, turns, time, cost estimate, model actually served, short transcript summary
   of where the run went wrong) to `results.json` and uploads it as an artifact. No secrets, no environment variables,
   no files outside the sample repo are written.
9. Signs `results.json` with `actions/attest-build-provenance`. The signature (Sigstore, recorded in a public
   transparency log) names the repo, commit, run and the **workflow that signed it**: our `qualify.yml` at the pinned
   commit.
10. Writes a job summary on the run page: the plan, what was spent, and the fix list (§11), so the author sees results
    without waiting for `ingest`.

The author cannot change steps 1–9: they are our code, and any change makes the signature name a different workflow.
The reference model, thresholds and test-set version are chosen by the workflow, not the author.

### 10.3 Saving tokens

- **Shared baselines.** The "without skill" arm does not depend on the skill. `ingest` pools signed "without skill"
  runs from every author into `registry/baselines/<model>/<test-set@version>/<case>.json`. When a case already has at
  least 10 baseline runs for the same reference model and workflow version, recorded within the last 30 days, the
  workflow reuses them and runs only the "with skill" arm. Otherwise it runs the missing baseline runs, which then join
  the pool. This roughly halves the cost of L4 for every skill after the first in a category.
- **Early stopping per case.** Runs go in rounds of 3 per arm. After a round, a case stops early when the outcome is
  already one-sided (e.g. 3/3 with vs 0/3 without, or both 3/3). Stopping points are fixed in advance (3, 5, then the
  configured maximum) and the thresholds in §9.2 account for them, so stopping early does not inflate false passes.
  Early-stopped cases are marked on the report.
- **Short trigger runs.** Trigger runs stop at the first skill choice (§10.2 step 5).
- **Goals skip work.** Checks that answer no declared goal are not run (§6.1).
- **Cheap model for advice.** L2 may use a cheaper model; L3–L4 never do, since verdicts are for the reference model.

### 10.4 What this repo does with it

An hourly Action (`ingest`), for each source that has opted in:

1. Lists the source repo's runs of the Skill Lab workflow through the GitHub API (public repos) and records new run IDs
   (§9.3).
2. Downloads each new `results.json` artifact.
3. Verifies it: `gh attestation verify results.json --repo <author/repo> --signer-workflow kOpHAIvU/skill-lab/.github/workflows/qualify.yml`, and checks the pinned commit is one we still accept.
4. Adds valid "without skill" runs to the shared baselines (§10.3).
5. Pools all valid runs for the same skill hash, model and test-set version (§9.3), **computes the scores and fixes
   itself** (the runner never declares a verdict), and commits the result to `registry/results/`.

Artifacts expire after 90 days on GitHub, so the registry keeps the scores, fixes and short summaries, not full
transcripts.

### 10.5 Cases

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
  - { type: llm, criteria: "Error thrown from the service layer, not the resolver" }
runs: 5
timeout_seconds: 900
```

`claude plugin eval` case folders (`prompt.md` + `graders/*.md`) can be imported as cases; `command` is the check type
Skill Lab adds. The archived Notiq repos are candidate sample repos for `spring-boot` and `react-ui`.

## 11. Fix suggestions

The report is organised as a **list of things to change**, most important first, not only as a verdict.

### 11.1 Shape of a fix

Every fix has:

| Field | Example |
|---|---|
| **Problem** | Path `src/theme.ts` does not exist |
| **Where** | `SKILL.md:12` |
| **Evidence** | Lint: closest file is `src/constants/theme.ts` · or L3: missed 5 of 15 "should" prompts, `frontend-design` fired instead on 3 |
| **Impact** | Blocks G1 · costs ~2 warnings · lowers recall by 0.33 |
| **Suggestion** | Replace with `src/constants/theme.ts` · or proposed description text |
| **Confidence** | `mechanical` (safe to apply), `likely`, or `idea` (needs the author's judgement) |
| **Source** | Which level produced it (L0–L4) |

Priority: anything blocking a gate first, then fixes with the largest measured impact, then the rest.

### 11.2 Where fixes come from

| Level | Kind of fix |
|---|---|
| L0 | Mechanical: path and link corrections, renames, frontmatter keys, sections to move out (§8.3 last column) |
| L1 | Proposed description rewrite; unclear or contradictory instructions; content to move to `references/` |
| L2–L3 | Description changes driven by misses and stolen prompts: phrasings to add, scope to narrow, wording that overlaps a competing skill |
| L4 | Per failing case: which check failed, the step where runs with the skill went wrong, and the instruction in the skill that led there |

### 11.3 How fixes reach the author

- The report page and the job summary of the author's run (§10.2 step 10).
- SARIF annotations on the author's pull requests (CLI / Action step).
- A patch file (`--fix-patch`) containing **only** `mechanical` fixes. The author applies it; we never commit for them.
- `likely` and `idea` fixes are text only, with a hint to hand them to skill-creator if the author wants a rewrite.

Fixes from L1 are produced by Claude and labelled as such; they never change a verdict.

## 12. Data in git

```
registry/
  sources.yaml                  # submitted sources: owner/repo, path, added, opted_in_benchmark
  reviews.yaml                  # maintainer decisions on safety "review" findings and disputed verdicts
  skills/<hash>.json            # name, description, size, license, locations (repo@sha#path), G0–G1 findings, fixes, verdict
  results/<hash>/<model>/<test-set@version>.json   # pooled L1–L4 results, fixes, run ids, verdict
  baselines/<model>/<test-set@version>/<case>.json # shared "without skill" runs (§10.3)
  runs/<owner>/<repo>.json      # every run ID seen, with status, for deleted-run detection (§9.3)
  index.json                    # small summary of every skill, for search on the site
test-sets/<category>/v<n>/      # prompts.yaml, cases/*.yaml, competition.yaml, thresholds.yaml
```

Writes come only from this repo's Actions (bot commits) or from reviewed pull requests.

The JSON Schemas for these files live in `packages/registry/src/schemas/`; CI checks every file in `registry/`
against them (`npm run registry:check`). Skill records store findings with excerpts of at most 400 characters and the
mechanical patch, never a copy of the skill.

## 13. Site

Next.js 16 static export (`output: 'export'`), React 19, `@vulh/dsys`, English and Vietnamese. It reads
`registry/index.json` and the per-skill JSON at build time; search and filters run in the browser. No login, no
cookies.

| Page | Content | Phase |
|---|---|---|
| **Catalog** | Search and filter by category, verdict, model, repo, license | P0 |
| **Skill report** | Verdict, badge snippet, **fix list**, gate by gate results, findings with excerpts, trigger matrix, benchmark table, spend per run, history by version | P0 (L0), P1 (L1–L4) |
| **Submit** | Explains the issue form, the levels and budget, local mode, and the author workflow; links to them | P0 |
| **Compare** | Skills of one category side by side on the same test set | P1 |
| **Standard** | The rules, thresholds and test sets, rendered from `test-sets/` | P0 |

**Badge:** the build writes `badges/<owner>/<repo>/<skill>.svg` showing verdict and model, linking to the report.

**Opt-out:** a `skill-lab: false` key in the skill's frontmatter, or a `.skill-lab-ignore` file in the repo, removes it
from the registry on the next daily run.

## 14. Hosting and traffic (AWS)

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

## 15. Safety, privacy and abuse

- **Untrusted text in issues.** The submit Action reads the URL from the issue body with a strict pattern
  (`https://github.com/<owner>/<repo>[/tree/<ref>/<path>]`) and passes it through environment variables, never by
  interpolating `${{ github.event.issue.body }}` into a shell command.
- **Untrusted skills.** L0 only reads files; nothing from a skill runs in this repo. L1 gives Claude the skill as text
  with no tools. L2–L4 run on the author's runner, with their key, inside containers whose network reaches only package
  registries and the model API. `Unsafe` skills never reach L1–L4 (§10.2 step 2).
- **Author's secrets.** The API key lives in GitHub Secrets, is masked in logs, is passed only to the Claude process,
  and is never written to `results.json` or any artifact.
- **What is public about an author.** Only for repos that opted in: the Skill Lab workflow's runs (already public on
  any public repo), their scores, spend estimates and short summaries. Benchmarks run on **our public sample repos**,
  never on the author's own code, so transcripts contain no private code. Other workflows in the author's repo are never
  read. Authors who want nothing public use local mode (§5.2).
- **Runaway spend.** Dry-run, hard caps and partial results (§6.2).
- **Fake results.** Only artifacts whose attestation names our workflow at an accepted commit are ingested (§10.4).
- **Cherry-picking.** All runs are pooled; deleted runs are detected and shown (§9.3).
- **Poisoned baselines.** Only signed "without skill" runs from our workflow join a baseline; outliers more than 3
  standard deviations from the pool are held for maintainer review.
- **Spam submissions.** The issue form Action rate-limits per GitHub user (count of open submission issues) and closes
  duplicates; maintainers can lock or block.
- **Privacy of skills.** We store hashes, metadata, findings and excerpts of a few lines; no copies of skills. The site
  sets no cookies; RUM, if enabled, is anonymous.

## 16. Phases

| Phase | Ships | Exit criteria |
|---|---|---|
| **P0a** | `lint-core` + safety screen + CLI (`lint`, `check --level 0`, `--fix-patch`); fix suggestions for L0; Notiq skills as fixtures | Every finding in §8.5 reproduced by a test with its fix; under 10 s for 30 skills |
| **P0b** | Issue form, `validate` Action, registry, static site (catalog, report with fix list, standard), badges, S3 + CloudFront deploy with traffic reports | Submitting a URL gives a report with fixes within minutes; traffic visible in CloudFront reports |
| **P1a** | `.skill-lab.yml`, planner, dry-run and caps; L1 and L2 in CLI and `qualify.yml`; L3 (G2); test sets for `git-commit`, `write-spec`, `spring-boot`; hourly `ingest` with attestation checks and run-ID recording | A pilot skill gets trigger results and description fixes from its own repo's Actions within its budget |
| **P1b** | L4 (G3) with shared baselines and early stopping; scoring per §9.2; compare page | First `Qualified` / `Not qualified` verdicts; a deliberately broken skill fails; second skill in a category reuses the baseline |
| **P2** | More categories, test-set rotation, Sigstore log cross-check for deleted runs, crawler for unsubmitted skills (L0 only), CloudWatch RUM | 10 categories, 100 skills with a report |

## 17. Success metrics

| Metric | Target |
|---|---|
| Submission to L0 report with fixes | under 10 minutes |
| Lint findings authors report as wrong | under 10 % |
| `mechanical` fixes that are applied unchanged | 80 % or more |
| Skills whose G1 status improves after a report | tracked from P0b |
| Same verdict on a re-run (same skill, model, test set) | 90 % or more |
| Actual spend vs dry-run estimate | within ±25 % |
| L4 runs saved by shared baselines and early stopping | 40 % or more after P1b |
| Operator cost | hosting only; no Claude spend |
| Monthly visitors, top referrers | tracked in CloudFront reports from P0b |

## 18. Repository layout

```
.github/
  ISSUE_TEMPLATE/submit-skill.yml
  workflows/validate.yml        # on issue / daily: fetch sources, L0, commit registry
  workflows/ingest.yml          # hourly: record runs, pull author results, verify, update baselines, score, commit
  workflows/qualify.yml         # reusable: plan, L1–L4, called from author repos
  workflows/site.yml            # on registry change: build, deploy to S3 + CloudFront
packages/lint-core/             # G1 rules, reference resolution
packages/safety/                # G0 rules
packages/fixes/                 # turns findings and results into fixes and patches
packages/planner/               # reads .skill-lab.yml, plans runs, estimates cost, enforces caps
packages/runner/                # claude -p, containers, checks, early stopping (used by qualify.yml and the CLI)
packages/scoring/               # G2/G3 statistics, baselines, verdicts
apps/cli/                       # npx skill-lab lint | check
apps/site/                      # Next.js static export
registry/                       # data (§12)
test-sets/                      # categories (§10.5)
fixtures/notiq/                 # pilot skills with SOURCE.md
docs/specs, docs/design
```

## 19. Open questions

| Question | Owner | Blocking? |
|---|---|---|
| Reference model for verdicts; which cheaper model is allowed for L2 | Product owner | Yes, before P1a |
| Thresholds in §7.2 and §9.2: accept the proposals? | Product | Yes, before P1a |
| Early-stopping boundaries (§10.3): exact values per stopping point | Engineering | Yes, before P1b |
| Minimum baseline size and freshness (10 runs, 30 days)? | Engineering | Yes, before P1b |
| First categories beyond the three in P1a | Product | No |
| Can this repo's `GITHUB_TOKEN` list runs and download artifacts from other public repos, or do we need a read-only fine-grained token? Test in P0, not P1. | Engineering | Yes, before P1a |
| Hourly `ingest` within Actions limits once there are many sources? | Engineering | No (P2) |
| AWS account and region; custom domain? | Product owner | Yes, before P0b deploy |
| Turn on CloudWatch RUM from the start, or CloudFront reports only? | Product owner | No |
| Terms of use for publishing verdicts and fix lists about other people's skills | Product owner | Yes, before announcing |
| Add a small backend later for hidden tests and instant validation? | Product | No (P2+) |
