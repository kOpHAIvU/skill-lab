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
| `packages/runner`    | `claude -p`, containers, checks, early stopping                       |
| `packages/scoring`   | G2/G3 statistics, baselines, verdicts                                 |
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
