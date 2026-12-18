# Skill Lab

An independent place to check Claude skills published on GitHub. Every skill gets a static check (is it safe, is it
well formed, does everything it mentions exist). Skills whose authors opt in are also benchmarked: does Claude pick
the skill at the right time, and does it do the job better with the skill than without it. The result is a public
verdict per skill version and model.

There is no backend: data lives in this repo, GitHub Actions run the jobs, benchmarks run in the author's own GitHub
Actions with their Claude account, and the site is a static export on S3 + CloudFront.

- Spec: [`docs/specs/skill-lab.md`](docs/specs/skill-lab.md)
- Design: [`docs/design/skill-lab`](docs/design/skill-lab/README.md)

Status: design. No code yet.
