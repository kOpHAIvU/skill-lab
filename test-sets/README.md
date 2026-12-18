# Test sets

One folder per category and version (spec §7.4, §9.1, §12). Everything here is public: sets are rotated, not hidden.

```text
test-sets/<category>/v<n>/
  prompts.yaml        # trigger prompts for L2 (first 10, once each) and L3 (all, 3 runs each)
  competition.yaml    # skills installed next to the skill under test in trigger runs
  competition/<name>/ # those skills, each a normal skill folder
  thresholds.yaml     # G2 recall and precision needed to pass
  cases/*.yaml        # benchmark cases for L4 (from P1b; none yet)
```

Rules, checked by `npm run test-sets:check` in CI:

- At least 20 prompts (about 30 is the aim), exactly half `should: true`. The other half are near misses: requests a
  user might type that belong to another skill (`belongs: <competition skill>`) or to no skill at all.
- The first 10 prompts are the L2 quick check, so they hold at least 4 of each kind.
- Prompt ids and texts are unique, and a prompt never names the skill it tests.
- Every competition skill is listed in `competition.yaml` and passes G0 and G1.
- `sample_repo` is a public GitHub repo at a full commit hash, or `null` for an empty project.

Changing a published version would change old verdicts, so a fix to prompts, competitors or thresholds goes in a new
`v<n+1>` folder. The site and the planner always use the newest version.

## v1 status

- Prompts and competition skills are drafts for review; none has been run against Claude yet.
- `sample_repo` is `null` for all three categories, so trigger runs start in an empty project. `spring-boot` prompts in
  particular will read more naturally inside a Spring Boot project; the archived Notiq repos are candidates (spec §10.5).
- The competition sets hold same-category neighbours only. Popular skills from other repos come later, pinned by
  commit.
- Thresholds are the spec's proposals (recall ≥ 0.8, precision ≥ 0.9), not yet accepted (spec §19).
