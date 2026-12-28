# Operator-Coverage Goals (#239): Implementation Plan

Brief: `.claude/docs/research/feature-one-line-edition-brief.md`. Measurements:
`.claude/docs/research/feature-one-line-edition-codebase.md`. Status: approved 2026-12-27; PR 1 and PR 2 implemented the same day.

Each PR is based on the previous one. None merges into `develop` before v2.0.0 is released; the feature ships as v2.1.0.

## PR 1: engine

1. `GameConfig.coverServiceIds?: readonly ServiceId[]`; validation, copy, equality and save parsing of the optional key.
2. Goal module: coverage counted per undirected section, clear on the section that completes it, even mid-move.
3. Derive the Yamanote inner loop when the network is built for a coverage goal. Same geometry ids, no data change.
4. Lottery and guidance: the target share is split between lines at the station that still have uncovered sections; the
   direction draw favours the nearest uncovered section on every line; deadhead goes to the nearest station with an
   uncovered section; direction tickets work on every line.
5. Simulation runner for coverage goals; measure nine goals, skilled and casual; choose one lottery share for all of them.

Checks: unit tests for each rule, save round trips and replays; the loop goal's golden seeds and fixture saves unchanged.

Result: every operator goal uses a 3/4 share (the Yamanote loop keeps 1/2). Turns on the whole network, median / p90,
skilled then casual (`tests/simulation/coverage-lengths.test.ts`, 24 to 400 games per cell, so Metro is rough):

| Goal | Share 1/2 skilled | Share 1/2 casual | Share 3/4 skilled | Share 3/4 casual |
|---|---|---|---|---|
| Tokyo Metro | 262 / 347 | 407 / 568 | 204 / 270 | 297 / 403 |
| Toei | 189 / 268 | 281 / 378 | 135 / 206 | 197 / 296 |
| Tokyu | 187 / 239 | 283 / 394 | 156 / 232 | 217 / 291 |
| Keisei | 121 / 190 | 194 / 290 | 103 / 157 | 154 / 257 |
| Keikyu | 102 / 176 | 152 / 266 | 99 / 152 | 134 / 211 |
| Keio | 97 / 166 | 166 / 260 | 95 / 151 | 143 / 227 |
| Odakyu | 79 / 133 | 135 / 228 | 67 / 121 | 103 / 168 |
| Yokohama Subway | 56 / 116 | 84 / 153 | 45 / 89 | 62 / 126 |
| Sotetsu | 45 / 91 | 66 / 134 | 37 / 82 | 54 / 119 |

A save grows by about 1.2 KB per turn: a 956-turn Metro game (no items used) was 1.1 MB and took 0.5 s to restore in
Node. PR 3 keeps one save per goal, so it must check the total against the browser's storage limit.

## PR 2: progress and wording

6. One goal model (names, required count, progress per line, distance wording) used by HUD, turn result, milestones, item
   hints, rules guide, clear screen, share text and share image.
7. Remaining-section list grouped by line.

Checks: existing component tests keep today's Yamanote text; new cases cover an operator goal.

Result: `goalModel.ts` holds the counts and `goalCopy.ts` every sentence that names a goal. More than 30 sections draw one
continuous progress bar. `tests/unit/coverage-goal-screens.test.ts` plays Sotetsu on the shipped data and checks the
first hint, HUD, remaining list, clear screen, share text and picture. Nothing a player can reach has changed yet.

A game that never uses an item is much longer (60 games each, median / p90): Yamanote loop 146 / 358, Sotetsu 266 / 937.

## PR 3: screens (user reviews screenshots)

8. Map: highlight several target lines in their own colours, completed and pending; no goal ring while uncovered.
9. Title: goal picker with a length hint, ticket text per goal, a save and best turns per goal.
10. Clear screen and records: per-goal bests; the 一周 achievements count only the Yamanote loop.

Left over from PR 2, all still tied to the starting line (`targetServiceId`): the map control that zooms to the target
(its label is clipped: 「東京メトロ銀座線 各停」), the locked line in the line-visibility menu, and the `game_progress`
analytics event, which has to tell goals apart. Clearing an operator still awards the 一周 achievements until step 10.

Checks: `@layout` tests at 320x568 and up, accessibility tests, `npm run perf:map` against `develop`.

Result: the nine goals are registered (`editions/operatorGoals.ts`), because the picker needs them. What the code relies on:

- `Edition.goals` lists the goals, the lap first with the save key and records it always had. `editionForGoal` swaps the
  rules, ticket and save key. Changing the goal keeps the data and the map: `goalTrack` restyles four layers in place.
- Goal ids are part of save and record keys. `editions/goalIds.ts` holds them apart from the registry, which the browser
  tests cannot load (`import.meta.env`).
- Only transfer stations are marked at every zoom under an operator goal; on phones the marks hid Tokyo Metro's lines.
- A save can outgrow what the PR 1 figure suggests: a Tokyu game without items took 1,847 turns and 2.2 million characters.
  When a write fails, finished games of the other goals are removed one at a time and the write is tried again.
- Analytics events carry the goal; the 10/20/25/29 section steps are only sent for the lap.

## PR 4: release

11. One E2E clear per goal type, resume and goal switching. Set the revision date in `public/privacy.html` on release day.
12. Player rules under `docs/manual/`, in-app release notes, v2.1.0, close #239.

Result: `tests/e2e/operator-goals.spec.ts` covers a new game, resume, goal switching and the clear on the shipped data, from
saves, because a turn takes about a second in a software-rendered browser. A turn 900 turns into Tokyo Metro (1.1 million
characters) costs no more than an early one. The version bump and the in-app entry wait for v2.0.0's date: the release-notes
test wants a date on every version but the newest. Their text and the release steps are in
`docs/manual/public-launch/release-notes-2.1.0.md`.

Start stations: Shibuya (Metro, Tokyu), Shinjuku (Toei, Keio, Odakyu), Shinagawa (Keikyu), Ueno (Keisei), Yokohama
(Sotetsu, Yokohama Subway).
