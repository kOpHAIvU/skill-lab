# Design: Skill Lab

Wireframes for the Skill Lab dashboard, built to look like `@vulh/dsys` components and tokens. The behaviour behind
them is in [the spec](../../specs/skill-lab.md).

- **Live canvas (clickable prototype):** [Skill Lab linter wireframe](https://claude.ai/artifact/95vfDjYyChq5vAQhtTjAG2)
- **Snapshot of the canvas source:** [`canvas/`](canvas): `canvas.json` plus one `.dc.html` per artboard. They need
  the canvas runtime to render; open the live canvas to view them, and use this folder to diff changes.
- **Screenshots:** [`screenshots/`](screenshots), taken 2026-12-18.

The two screens drawn so far date from the first, internal scope (linting our own repos). The spec now describes
Skill Lab as an independent place that qualifies skills from any GitHub repo, so they will be reworked into the skill
report below. They were moved here from `notiq-backend` (branch `docs/skill-lab-spec`). The sample data is the real first scan of the Notiq skills (spec §9.5); run numbers, history rows and
the suppressed finding are made up to show the layout.

## Layout

A dashboard for desktop first (designed at 1280). Content sits in a `max-w` container; the findings table scrolls
sideways below 960 px and the skill detail's side column drops under the main column on narrow screens.

## Screens

| # | Screen | Status |
|---|---|---|
| 1 | Lint overview (internal scope) | Drawn; to be reworked |
| 2 | Skill detail with findings and "Suppress…" (internal scope) | Drawn; becomes the skill report |
| – | Catalog: search and filter by category, verdict, model | To do |
| – | Skill report: verdict, badge, gates G0–G3, findings, trigger matrix, benchmark, history | To do |
| – | Submit a GitHub URL and follow progress | To do |
| – | Compare skills of one category | To do (P1) |
| – | Review queue and blind review | To do (P1–P2) |
| – | How it works (GitHub Actions, no backend) | Described in spec §5 |

![Lint overview](screenshots/1-lint-overview.png)
![Skill detail](screenshots/2-skill-detail.png)

## Keeping this in sync

The canvas is the working copy. After changing it, refresh `canvas/` and the screenshots in the same commit, and
update the spec if behaviour changed.
