# Agent State

## Main Agent

Claude Code

<!-- Default only: each session's main agent is decided by its entry point (`claude` or an interactive `codex`); see root AGENTS.md. -->

## Repository Identity

<!-- Managed by /start-project. Re-run /start-project to refresh. -->

Project identity, commands, and conventions: see the Project section of root AGENTS.md.

Macro requirements and design live in [docs/DESIGN.md](docs/DESIGN.md).

## Progress Tracker

Rolling progress summary (latest 5 checkpoints): [PROGRESS.md](../PROGRESS.md)

<!-- Working state below is maintained by workflow skills and manual notes. -->

---

## Current Work

- v2.0.0 (Issues #237 and #239, items-4 and tokyo-operators-1, save v6) is in production since 2026-12-30 (PR #266). Record and open items: `docs/manual/public-launch/status.md`.
- Work blocks of finished features, plans, prompts and handoffs up to v1.0.0 are in the git tag `archive/dev-docs-2026-12-24`, the plans of v2.0.0 in the tag `v2.0.0`; `docs/manual/dev-story/sources.md` indexes them for a later article.

---

## Current Feature: Multiplayer (Issue #218)
<!-- orchestra:block-id: multiplayer-issue-218 -->

### Context

- #219-#228 are on `develop` since 2026-12-30 (PRs #264, #271, #265, #272-#277): room server, simultaneous turns, client, room screens, pieces, race board, result, players who are away. Their issues stay open until the release PR to `master` closes them.
- Staging is deployed since 2026-12-31 (`develop`, `.github/workflows/deploy-rooms.yml`; runbook `docs/manual/development/multiplayer-operation.md`). Production has no server yet and no `VITE_ROOM_SERVER_URL`, so the public app shows no entrance.
- Key files: `server/`, `src/features/multiplayer/`, `src/app/useMultiplayer.tsx`, `src/app/usePlayScreen.ts`, `tests/e2e/rooms.spec.ts`, `tests/e2e/race-*.spec.ts`.
- Documents: `docs/manual/multiplayer/rules.md`, `docs/manual/development/multiplayer-client.md`, `docs/manual/development/multiplayer-server.md`, `docs/research/feature-multiplayer-*.md`, DESIGN.md from 2026-12-25 on.
- Complexity: COMPLEX

### Next

- #229: done on `develop` (deployment, two-browser test `tests/e2e-rooms/`). Tried on staging: the rate limit works on the Free plan but only approximately, closing new rooms and rolling back work. The first deployment of production happens with the release PR.
- #230 is done (PR #285: privacy policy, guide section, hint below the name; PR #286: analytics of races, `roomMeter.ts`). After the release, register the new GA4 dimensions (`docs/manual/public-launch/race-analytics.md`). It must be public no later than the entrance. On release day also change the description of the GitHub repository ("1人用").
- #231: playtested 2026-12-31 (two devices; four players, 13 minutes, 40-50 turns), results in `docs/manual/multiplayer/playtest.md`: time limits stay, fixes merged (#290-#292), usage within the estimate of #220. Next is the release. Do not merge into `develop` while a playtest runs: a server deployment cuts every connection. #232 (sabotage items) is the second stage.

---

## Current Feature: Kanto lines (Issue #261, v3.0.0)
<!-- orchestra:block-id: kanto-lines-issue-261-v3-0-0 -->

### Context

- Goal: every railway line of the seven prefectures, lines on to their real end, and split lines joined into one. Ships as v3.0.0; saves cannot be resumed.
- A stack of five draft PRs: #301 engine courses, #302 merged lines, #303 extensions, #304 additions, and `feature/261-finish` (docs, version, coverage check).
- Key files: `data/overrides/`, `data/overrides/branched_services.json`, `data/n02_left_out.csv`, `scripts/data_pipeline/line_coverage.py`, `src/features/game/engine/{network,landing,movement}.ts`, `src/features/editions/operatorGoals.ts`.
- Complexity: COMPLEX

### Decisions

- A line that parts is one line with one lottery slot; the destination is drawn at every landing, and a change of destination is no transfer.
- Left out: Shinkansen (#238), Disney Resort Line, the Kururi Line beyond Kururi, three cable cars without a railway station, seasonal stops, private railways outside the prefectures.
- `jr-tohoku` (Kuroiso to Shin-Shirakawa) was added because three stations of Tochigi were missing (2026-12-31).
- `uv run python -m scripts.data_pipeline.line_coverage` proves that nothing is forgotten; it needs the raw N02 data.

### Next

- The stack was merged into `develop` on 2027-01-01, after the release of v2.1.0.
- The release day of v3.0.0 and its announcement are open: `docs/manual/public-launch/release-notes-3.0.0.md`. Set the date in `releaseNotes.ts` on release day.

---

## Current Feature: Kansai on the same network (Issue #238, v3.0.0)
<!-- orchestra:block-id: kansai-on-the-same-network-issue-238-v3-0-0 -->

### Context

- Goal: Kansai joins the one network through the Tokaido Shinkansen, with goals of its own. Ships in v3.0.0 with #261.
- Brief and scan: `.claude/docs/research/feature-kansai-edition-238-{brief,codebase}.md`.
- Complexity: COMPLEX

### Decisions

- User, 2027-01-01: one network, no separate edition; every line through Keihanshin to its real terminus, trams and monorails included; goals are both loops, the Osaka Loop lap and the special rapid; rooms play Kansai goals from the first release.
- User, 2027-01-01: the stack of #261 (#301-#306) goes into `develop` once v2.1.0 is released. Until v3.0.0, fixes for the public version branch from `master`.

### Next

- Plan approved 2027-01-01 (Shinkansen: Kodama only, all 17 stations). Five PRs, with a stop and a report after each:
  1. trunk lines (Tokaido Shinkansen, JR West, Osaka Metro): merged into `develop` as #307 on 2027-01-01.
  2. the other lines on `feature/238-kansai-lines` (#309): 71 services, `line_coverage` for Kansai, GeoJSON gzip cap 563,200 (511,454 used), total 811,099 of 921,600.
  3. goals and screens: merged as #310 on 2027-01-01. `lineGoals.ts` (both loops, Osaka Loop lap, special rapid), goal copy by line, no new achievements. Median turns of casual / greedy play: 106 / 64, 42 / 22, 29 / 18.
  4. goals in rooms: merged as #311 on 2027-01-01. Staging, four players: start 128-182 ms, turns 30-46 ms (max 74). The host picks the lap, the Osaka Loop or the special rapid (`src/features/multiplayer/raceGoals.ts`); protocol 2, room schema 5. Casual play, first of 2 / 3 / 4 players: 74 / 58 / 49, 22 / 14 / 11, 18 / 14 / 11 turns.
  5. lengths, the name 「東京・関西版」 with logo and share image, guide, docs, README images, release notes: on `feature/238-kansai-finish`.
- After PR 5: the release of v3.0.0 (`docs/manual/public-launch/release-notes-3.0.0.md`): the user picks the day, then the announcement, then the PR to `master` with `Closes #238` and `Closes #261`.
- Yamanote lap, 1,000 games, median turns: greedy play 48 in v2.1.0, 50 now; random play 97, then 105 (+8%).
