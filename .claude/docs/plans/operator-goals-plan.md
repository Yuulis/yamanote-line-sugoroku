# Operator-Coverage Goals (#239): Implementation Plan

Brief: `.claude/docs/research/feature-one-line-edition-brief.md`. Measurements:
`.claude/docs/research/feature-one-line-edition-codebase.md`. Status: awaiting user approval (2026-12-27).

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

## PR 2: progress and wording

6. One goal model (names, required count, progress per line, distance wording) used by HUD, turn result, milestones, item
   hints, rules guide, clear screen, share text and share image.
7. Remaining-section list grouped by line.

Checks: existing component tests keep today's Yamanote text; new cases cover an operator goal.

## PR 3: screens (user reviews screenshots)

8. Map: highlight several target lines in their own colours, completed and pending; no goal ring while uncovered.
9. Title: goal picker with a length hint, ticket text per goal, a save and best turns per goal.
10. Clear screen and records: per-goal bests; the 一周 achievements count only the Yamanote loop.

Checks: `@layout` tests at 320x568 and up, accessibility tests, `npm run perf:map` against `develop`.

## PR 4: release

11. Register the nine goals with their start stations; one E2E clear per goal type, resume and goal switching.
12. Player rules under `docs/manual/`, in-app release notes, v2.1.0, close #239.

Start stations: Shibuya (Metro, Tokyu), Shinjuku (Toei, Keio, Odakyu), Shinagawa (Keikyu), Ueno (Keisei), Yokohama
(Sotetsu, Yokohama Subway).
