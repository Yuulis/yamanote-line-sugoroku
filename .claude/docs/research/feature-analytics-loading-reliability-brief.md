## Feature Brief: Issue #73 — progress analytics, loading reliability, map failure fix, stale docs, title backdrop

Date: 2026-11-29. Base: `develop` @ `2cab8a0` (v0.22.0). MODE=existing.
Codebase scan (primary evidence, file:line): `.claude/docs/research/feature-analytics-loading-reliability-codebase.md`.
User decisions: 2026-11-29 (binding; listed under Scope).

### Current State
- Architecture: React 19 + TypeScript + Vite SPA, MapLibre GL 6 map, Vitest (jsdom) unit
  tests, Playwright E2E (desktop-chromium, phone-chromium `@layout` only, desktop-firefox,
  desktop-webkit CI-only). One live edition (`tokyo-suburban`); `App.tsx` keys `EditionApp`
  by edition id. `EditionApp.tsx` loads five JSON files through `loadRailwayData`
  (`src/data/loaders.ts`, bare `fetch`, no signal, `Promise.all` of individually caught
  loads), then renders a loading title, a failure title (`networkFromData` fails) or
  `GameApp`. `RailwayMap.tsx` (771 lines) owns map lifecycle, a basemap failure overlay
  (`styleFailed`) and the title SVG placeholder (`TitleMapPlaceholder`). Analytics
  (`src/features/analytics/analytics.ts`) is GA4 with a whitelist (`EVENT_KEYS`,
  `EVENT_VALUES`, `safeParams`), production + measurement-id gating, opt-out.
- Relevant files:
  - Analytics: `src/features/analytics/analytics.ts` (165), `src/features/game/useGameApp.ts`
    (192; `game_start` at `:155-162`), `src/app/GameApp.tsx` (843, over the 800 cap;
    `game_clear` at `:676-682`; `useGameSettings` at `:203`; `requiredIds` at `:218-221`),
    `src/features/game/progressMilestones.ts` (`PROGRESS_THRESHOLDS = [10,20,25,29,30]`),
    `src/features/game/gameSettings.ts` (`speedId`, `follow`, `presentationLevel`),
    `public/privacy.html` (`:21` prose, `:35` 制定日), `tests/unit/analytics.test.ts`,
    `tests/unit/launch-metadata.test.ts:179-191`.
  - Loading: `src/data/loaders.ts` (109), `src/app/EditionApp.tsx` (129; load effect
    `:34-45`, loading title `:76-96`, failure title `:98-117`),
    `src/features/game/components/TitleScreen.tsx` (315; `loading` `:268`,
    `unavailableReason` `:276-280`), `src/app/DataErrorBanner.tsx`, `src/styles.css`,
    `tests/unit/loaders.test.ts`, `tests/unit/edition-title-states.test.ts`.
  - Map failure: `src/features/map/RailwayMap.tsx:236` (`styleFailed`), `:368-374` (error
    handler sets it before `load`), `:375-380` (`load` never clears it), `:696-700`
    (`retry`), `:761-768` (overlay); harness `tests/unit/helpers/railwayMapHarness.ts`
    (`MapDouble.emit`), `tests/unit/title-map-mode.test.ts` (741).
  - Placeholder: `src/features/map/components/TitleMapPlaceholder.tsx`, `src/styles.css:620-659`,
    `EditionApp.tsx:8,92-95`, `RailwayMap.tsx:73,703,751`; `paintedAttempt` /
    `schedulePaintedState` (`RailwayMap.tsx:243,352-388,442,462`) exist only to drive it.
    Tests: `tests/e2e/title-map.spec.ts:61-76,149-198`, `tests/e2e/rules-guide.spec.ts:99-160`,
    `tests/unit/title-map-mode.test.ts:455-592`, `tests/unit/edition-title-states.test.ts:13,98,108,147`.
  - Docs: `README.md:3` (「`feature/item-system` … 未リリース」), `README.md:7` (says save
    format v4; current `SAVE_VERSION = 5`), `README.md:9` (E2E record, self-labelled
    「従来ルールでの検証記録」), `docs/manual/tokyo-suburban/implementation-status.md:3`;
    `.claude/docs/DESIGN.md:25` "Current edition" paragraph (ruleset `tokyo-suburban-1`, save
    v3, dataVersion `n02-2025-8a0970069659`, 55/146/261 — all stale; current ruleset
    `tokyo-suburban-items-2`, save v5, dataVersion `n02-2025-7974da15af8e`).
- Patterns:
  - Once-per-session emitters keyed by `session.sessionId` in a ref (`reportedClear`).
  - Pure derivation modules + thin hooks (`progressMilestones.ts`, `turnMomentPresentation.ts`).
  - Named constants for thresholds; early return; immutable updates; files 200-400 lines
    (800 max).
  - Tests: Vitest `it("descriptive sentence")`, `// @vitest-environment jsdom`, injected
    fetchers/fake storage, `vi.useFakeTimers()`; analytics tests assert `window.dataLayer`
    entries via `queued()` with "allowed values" + "rejects extras" pairs; E2E route gates
    (`page.route("**/data/stations.json")` held on a promise), `installMapStub` context routes.
  - UI copy Japanese, code/comments English. DESIGN.md is written only through
    `.claude/skills/_shared/update_design.py` (append-only: `decisions` rows and
    `section_updates` appends; no in-place edits).

### Feature Goal
Ship GitHub issue #73 in two PRs: PR1 makes data loading and title/map failure states
reliable and honest (slow-load notice, timeout, reload, map overlay bug, no green loop,
fresh docs); PR2 adds privacy-safe progress analytics so the operator can see how far
players get, with the privacy page updated to match.

### Scope
- Include:
  - PR1 `feature/loading-reliability`:
    - B: after ~3 s of loading show a 「大きなデータを読み込んでいます」-style notice; time
      out at ~20 s; on timeout **or** on required-data failure show a 「再読み込み」 button
      that calls `location.reload()`. Hung fetches are aborted/ignored. Thresholds are named
      constants.
    - C: a successful MapLibre `load` after an early basemap error clears `styleFailed`
      (overlay, hidden nav controls, coach target). Reproduced first by a failing unit test in
      the `MapDouble.emit` harness; E2E optional.
    - D: fix `README.md:3`, `docs/manual/tokyo-suburban/implementation-status.md:3`, and the
      stale save version on `README.md:7`.
    - E: no sim re-run; record the 2026-11-26 items-2 baseline (greedy 65/144/245, random
      109/234/374, median/p90/p99, 5,000 seeds) in DESIGN.md by appending a superseding
      "current product" paragraph to the 背景・目的 section via `update_design.py`.
    - F: remove `TitleMapPlaceholder` everywhere (single-edition loading, title before map
      paint, map failure and no-WebGL2 title); delete the component, its CSS and the
      paint-gating state used only by it; give the page a plain backdrop from existing tokens;
      rewrite placeholder tests into "placeholder absent, title still renders" assertions;
      DESIGN.md row superseding the 2026-11-17 title-background row (`DESIGN.md:289`).
  - PR2 `feature/progress-analytics`:
    - A: new `game_progress` event sent once per session when the committed turn reaches
      10/25/50/100/150 and when cleared target segments reach 10/20/25/29 (bucketed values
      only); a segments bucket on the existing `game_start {mode:"resume"}`; a settings
      snapshot (speed, follow, presentation level) on `game_start`. Whitelist approach kept
      (`EVENT_KEYS` / `EVENT_VALUES` / `safeParams`). New event logic lives in its own
      module/hook; `GameApp.tsx` does not grow. `public/privacy.html` prose and
      `tests/unit/launch-metadata.test.ts` updated; Japanese manual mirror
      `docs/manual/public-launch/analytics-and-credits.md` updated.
- Exclude:
  - Deferred start with geometry pending; in-app re-fetch (reload is a full page reload).
  - A `game_resume` event; exit/abandon (`pagehide`) signals; raw turn/segment numbers in
    new events; save, seed, route, station or history data in any event.
  - Re-running `npm run sim`; changes to game rules, data, `SAVE_VERSION`, `dataVersion`.
  - Refreshing README.md:9 E2E counts (requires a full suite run; see open point).
  - GA4 console custom-dimension registration (operational, outside the repo).

### Complexity Classification (from Codex)
- Classification: COMPLEX (both PRs; Codex scope consult
  `.claude/logs/codex/20261129T083613Z-alr-scope.md`)
- Estimated files: PR1 13 (5 src modify, 1 src delete, 3 docs, 4 tests); PR2 9 (3 src modify,
  1 src new, 2 docs, 2 tests modify, 1 test new); 22 distinct paths
- Estimated LOC: PR1 impl+docs 65-100, tests 65-105, plus ~100 deleted placeholder lines;
  PR2 impl+docs 95-140, tests 60-95
- Implementation route: team-execute (implement + review), executed step by step as in
  issue #72 (Codex Sol low implements, Codex Sol low reviews each step, lead re-verifies)

### Integration Points
- `loadRailwayData` ↔ `EditionApp` load effect: a caller-owned `AbortSignal` and the 20 s
  deadline; aborted/late results ignored through the existing `cancelled` flag.
- `TitleScreen` props: a slow-load notice while `loading`, and a reload action rendered next
  to 「ゲームを開始できません」 for timeout and required-data failure.
- `RailwayMap` `map.once("load")` handler: clears `styleFailed` for the current attempt.
- `RailwayMap` / `EditionApp` render trees: placeholder removed; backdrop via CSS tokens.
- `useGameApp.newGame/resume` → `game_start`: the settings snapshot and resume segments
  bucket need settings (owned by `useGameSettings` in GameApp) and `requiredIds`.
- `session.game` (`turn`, `completedSegmentIds`) per `sessionId` → `game_progress`.
- `analytics.ts` whitelist: new event name, keys and enumerated values.
- `public/privacy.html` ↔ `tests/unit/launch-metadata.test.ts:191` exact substring.
- DESIGN.md through `update_design.py` (`decisions` rows + one `section_updates` append).

### Risks
- A 20 s abort could fail a slow-but-progressing download on very slow links: the reload
  path is always available and the deadline is a named constant; only the in-flight load is
  aborted, never retried automatically.
- Timers/abort in `EditionApp` leaking across edition changes or StrictMode double effects:
  one controller and timer set per effect run, cleared in cleanup; fake-timer unit tests.
- Removing the placeholder changes `@layout` screenshots and several E2E assertions: rewrite
  them as positive "absent + title visible" checks, never delete unrelated assertions.
- Clearing `styleFailed` on `load` must not hide a real style failure (style failure never
  reaches `load`) nor move focus unexpectedly; scoped to the current attempt.
- Progress analytics double-counting on resume or re-render: baseline thresholds at session
  entry, emit only crossings after entry, dedupe per `sessionId`.
- Existing tests that mock `trackEvent` (`game-app-turn-moments`, `map-flash`,
  `result-share`) may see extra calls: assert by event name, not call count.
- GameApp.tsx over the 800 cap: analytics hook replaces inline code so the file shrinks.

### Success Criteria
- PR1: after 3 s of pending data the title shows the slow-load notice; at 20 s pending
  fetches are aborted and the title shows the timeout reason with 「再読み込み」; a
  required-data failure shows the same button; clicking it calls `location.reload()`.
- PR1: a unit test emitting `error {sourceId:"basemap"}` then `load` fails on `develop` and
  passes after the fix (no `.map-error`, nav controls shown in game mode).
- PR1: no `.title-map-placeholder` in the DOM in any state; `TitleMapPlaceholder.tsx` and its
  CSS deleted; title remains readable on the plain backdrop (phone `@layout` green).
- PR1: README / implementation-status no longer say 未リリース or save v4; DESIGN.md has the
  superseding title-background row and the current-product paragraph with 65/144/245 and
  109/234/374.
- PR2: `game_progress` is sent exactly once per threshold per session with bucketed params
  only, never for thresholds already passed at resume; `game_start` carries the settings
  snapshot and (resume) segments bucket; `safeParams` rejects unknown keys/values;
  privacy.html describes progress and settings counting; `GameApp.tsx` line count does not
  increase.
- Both PRs: `npm run typecheck`, `npm test`, `npm run build`, targeted Playwright specs and
  phone `@layout` green; branch CI green.
