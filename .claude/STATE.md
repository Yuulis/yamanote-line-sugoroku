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

## Current Work: announcing v1.0.0

- v1.0.0 is in production (2026-12-25). The checklist for the public launch is GitHub issue #180; the open item is #179: the material is ready (`docs/manual/public-launch/announcement.md`), and the trial play and the posts are the user's.
- v2.0.0 (Issues #237 and #239, items-4 and tokyo-operators-1, save v6) is in production since 2026-12-30 (PR #266). Record and open items: `docs/manual/public-launch/status.md`.
- Unchecked real-device items are listed in `docs/manual/public-launch/status.md`.
- Work blocks of finished features, plans, prompts and handoffs are in the git tag `archive/dev-docs-2026-12-24`; `docs/manual/dev-story/sources.md` indexes them for a later article.

---

## Current Feature: Personal records, coverage, achievements (Issue #236)
<!-- orchestra:block-id: personal-records-coverage-achievements-issue-236 -->

### Context

- Goal: keep personal bests, line coverage and 23 achievements across games, on this device only.
- Key files: `src/features/records/`, `src/app/GameApp.tsx`, `src/features/game/components/ClearScreen.tsx`, `src/features/game/toastQueue.ts`.
- Pull requests to `develop`, stacked: #240 (storage and bests), #241 (coverage), #242 (achievements).
- Complexity: COMPLEX

### Architecture

- Records live under their own localStorage key `yamanote-line-sugoroku:records:v1`; only a cleared game changes them, once per `rngSeed`.
- Achievements derive from the finished game plus the cumulative records; ids in `achievements.ts` are stored and must stay stable.
- A running game only announces achievements (`useTurnAchievements`); the clear confirms them.

### Decisions

- The first phone screen of the clear card has no spare height: on phones the record line replaces the summary, details go below the buttons.
- Released as v1.1.0 on 2026-12-27 (#243, #244); plan files removed after the release, the simulated difficulty of each achievement stays in Issue #236's pull requests and git history.

---

## Current Feature: Multiplayer room server (Issue #221)
<!-- orchestra:block-id: multiplayer-room-server-issue-221 -->

### Context

- Goal: create, join, resume and start multiplayer rooms on Cloudflare; turns follow in #222.
- Key files: `server/`, `src/features/multiplayer/protocol.ts`, `docs/manual/development/multiplayer-server.md`.
- Merge to `develop` only after v2.0.0 is released (2026-12-30).
- Complexity: COMPLEX

### Architecture

- See DESIGN.md decisions of 2026-12-29 and `docs/research/feature-multiplayer-rooms-brief.md`.
- The single alarm of a room is used for deletion; #222 has to share it with the turn limits.

### Decisions

- Not deployed yet. #229 confirms the rate limit binding on the Free plan and chooses the `workers.dev` name.

---

## Current Feature: Multiplayer turns (Issue #222)
<!-- orchestra:block-id: multiplayer-turns-issue-222 -->

### Context

- Goal: simultaneous turns, time limits and ranking on the room server.
- Key files: `server/src/match.ts`, `server/src/room.ts`, `src/features/multiplayer/gameProtocol.ts`, `docs/manual/multiplayer/rules.md`.
- Branch `feature/multiplayer-turns-222` is stacked on PR #264 (#221); open its PR to `develop` after that merge, which waits for v2.0.0.
- Complexity: COMPLEX

### Decisions

- See DESIGN.md of 2026-12-29. Leaving a running game and automatic play for idle players are #228.

---

## Current Feature: Multiplayer client (Issue #223)
<!-- orchestra:block-id: multiplayer-client-issue-223 -->

### Context

- Goal: play a server-decided game on the single-player screen, with reconnection; no new screens (#224-#227).
- Key files: `src/features/multiplayer/`, `src/features/game/gamePlay.ts`, `src/app/usePlayScreen.ts`, `docs/manual/development/multiplayer-client.md`.
- Two branches: `feature/game-source-223` (draft PR #265 to `develop`, refactoring only) and `feature/multiplayer-client-223`, stacked on `feature/multiplayer-turns-222` plus #265. Open the PR of the second one after #264, #222 and #265 are merged; all of them wait for v2.0.0.
- `VITE_ROOM_SERVER_URL` is not set anywhere yet; deployment is #229.

---

## Current Feature: Multiplayer room screens (Issue #224)
<!-- orchestra:block-id: multiplayer-lobby-issue-224 -->

### Context

- Goal: open, share, enter, start and leave a room from the title (design direction A, the title ticket becomes the lobby).
- Key files: `src/app/useMultiplayer.tsx`, `src/features/multiplayer/components/`, `tests/e2e/rooms.spec.ts`, `tests/e2e/support/rooms.ts`, `docs/manual/development/multiplayer-client.md`.
- Branch `feature/multiplayer-lobby-224`, stacked on `feature/multiplayer-client-223`; open its PR after that one is merged, after v2.0.0.
- Not included: other players' pieces (#225), ranking and time left (#226), result screen (#227), deployment (#229), so the button stays hidden in the public app.

---

## Current Feature: Other players on the map (Issue #225)
<!-- orchestra:block-id: multiplayer-pieces-issue-225 -->

### Context

- Goal: show the other players of a race on the map (design C, one tag per station) and move them together with the own piece.
- Key files: `src/features/multiplayer/pieces.ts`, `src/features/multiplayer/components/RivalPieces.tsx`, `tests/unit/multiplayer-pieces.test.ts`, `tests/e2e/room-pieces.spec.ts`, `docs/manual/development/multiplayer-client.md`.
- Branch `feature/multiplayer-pieces-225`, stacked on `feature/multiplayer-lobby-224`; open its PR after that one is merged, after v2.0.0.
- Not included: the list of players, ranking, time left and moving the map to a player (#226, through `onSharedMap`). Smoothness on a real phone is still to be checked by the user.

---

## Current Feature: Ranking and time left (Issue #226)
<!-- orchestra:block-id: multiplayer-hud-issue-226 -->

### Context

- Goal: show rank, players and the time left during a race (design A, a departure board over the map; one line on phones).
- Key files: `src/features/multiplayer/components/RaceBoard.tsx`, `AnswerClock.tsx`, `race.css`, `src/features/multiplayer/standings.ts`, `ranking.ts`, `tests/unit/multiplayer-race.test.ts`, `tests/e2e/race-board.spec.ts`, `docs/manual/development/multiplayer-client.md`.
- Branch `feature/multiplayer-hud-226`, stacked on `feature/multiplayer-pieces-225`; open its PR after that one is merged, after v2.0.0.
- Not included: stamps (only if the playtest asks for them), result screen (#227), players who are away (#228).

---

## Current Feature: Result of a race and playing again (Issue #227)
<!-- orchestra:block-id: multiplayer-result-issue-227 -->

### Context

- Goal: show the final ranking on the clear screen (design A) and let the same players start again.
- Key files: `src/features/multiplayer/raceResult.ts`, `src/features/multiplayer/components/RaceStandings.tsx`, `src/features/game/components/ClearScreen.tsx`, `src/features/game/resultCopy.ts`, `server/src/roomState.ts`, `server/src/room.ts`, `tests/unit/multiplayer-result.test.ts`, `tests/e2e/race-result.spec.ts`.
- Branch `feature/multiplayer-result-227`, stacked on `feature/multiplayer-hud-226`; open its PR after that one is merged, after v2.0.0.
- Not included: players who are away, leaving during a game, the last one left (#228); deployment (#229).

---

## Current Feature: Players who are away, idle or gone (Issue #228)
<!-- orchestra:block-id: multiplayer-away-issue-228 -->

### Context

- Goal: a race goes on to its end when players lose the line, do nothing or leave.
- Key files: `server/src/match.ts`, `server/src/room.ts`, `src/features/multiplayer/presence.ts`, `usePresenceNews.ts`, `roomConnection.ts`, `components/RaceBoard.tsx`, `src/app/GameApp.tsx`, `tests/e2e/race-away.spec.ts`, `docs/manual/multiplayer/rules.md`.
- Branch `feature/multiplayer-away-228`, stacked on `feature/multiplayer-result-227`; open its PR after that one is merged, after v2.0.0.
- Not included: deployment (#229); switching apps on a real phone is checked in the playtest (#231).
