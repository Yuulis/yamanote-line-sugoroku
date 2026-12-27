## Feature Brief: Operator-coverage goals (#239)

### Current State
- Architecture: one edition (`src/features/editions/registry.ts`) binds data, `GameConfig`, display copy and a save key.
  The engine assumes one circular target line ridden in one direction, with a return to the start station.
- Relevant files: see `feature-one-line-edition-codebase.md` (engine assumptions, data, UI strings, measured lengths).
- Patterns: pure engine functions, optional config keys with exact-key save parsing, presentation resolvers, seeded tests.

### Feature Goal
Let the player pick a goal other than the Yamanote loop: ride every section of one operator's lines, on the same whole
network, as an option of the same edition.

### Scope
- Include: goal option next to the Yamanote loop; nine operators (Tokyo Metro, Toei, Tokyu, Keio, Odakyu, Keikyu, Keisei,
  Sotetsu, Yokohama Subway); all lines of the current network stay playable; clear at 100 % on the last section ridden,
  either direction counts, no return to the start; title stays 山手線すごろく; saves and bests separate per goal.
- Exclude: single-line goals, JR East, Tobu, Seibu, single-line operators, new railway data, Kansai (#238).

### Complexity Classification
- Classification: COMPLEX
- Estimated files: 35-45
- Estimated LOC: 1,500-2,200 including tests
- Implementation route: lead direct
- Extra review: none

### Integration Points
- `GameConfig`: new optional key naming the services to cover; absent means today's loop goal.
- `networkFromData` / `buildRailwayNetwork`: derive the Yamanote inner loop only for coverage goals.
- Landing lottery, direction draw, proximity, deadhead, direction ticket: a set of target lines instead of one.
- HUD, map layers, rules guide, clear screen, share text, records and achievements: goal-driven wording and counts.
- Title screen: goal picker; save lookup per goal.

### Risks
- Existing saves or seeded results change: golden replays and fixture saves must stay byte-identical for the loop goal.
- Long games: Tokyo Metro was about 243 turns even for the skilled policy (5 games). Tune the lottery share in PR 1 and
  show a length hint in the picker.
- Map performance with many target lines: measure with `npm run perf:map` before merging the map change.
- Shipping early: `develop` currently holds v2.0.0. Nothing from this feature merges there before v2.0.0 is released.

### Success Criteria
- All nine goals can be started, saved, resumed and cleared; each clears at the moment its last section is ridden.
- The Tokyo suburban loop goal keeps its config, seeded results, save key and existing saves.
- Real-engine lengths for all nine goals (skilled and casual) are recorded, with no unfinished game.
- No text or map highlight names the Yamanote line as the goal while an operator goal is selected.
- `npm run typecheck`, `npm test`, `npm run build`, and the full E2E matrix in CI pass.
