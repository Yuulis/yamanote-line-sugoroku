# Issue #73 delegation prompts

Prompts for Codex runs: Luna xhigh implements (fast mode as needed), Sol low reviews.
Extract one section into a file under `.claude/logs/codex/` and run:

```bash
PATH="$HOME/.nvm/versions/node/v24.21.0/bin:$PATH" python3 .claude/skills/_shared/codex_consult.py \
  --prompt-file <extracted prompt> --model "${CODEX_MODEL_LUNA:-gpt-6-luna}" \
  --config model_reasoning_effort=xhigh --config service_tier=fast \
  --sandbox danger-full-access --timeout 2400 \
  --label issue73-s<step-with-dashes, e.g. 1-1> --caller claude-main
```

Reviews use Sol low:

```bash
PATH="$HOME/.nvm/versions/node/v24.21.0/bin:$PATH" python3 .claude/skills/_shared/codex_consult.py \
  --prompt-file <review prompt> --model gpt-6.2-sol --config model_reasoning_effort=low \
  --sandbox read-only --timeout 1800 --label issue73-s<step>-review --caller claude-main
```

## Common rules (append to every implementation prompt)

- Follow `.claude/rules/coding-principles.md` and `.claude/rules/testing.md`; match the
  conventions of the files you touch.
- Do not edit DESIGN.md, STATE.md, the plan, the handoff or this file. Add no dependencies.
- Do not commit or push. Leave the work uncommitted.
- Do not weaken, skip or delete unrelated tests. Do not swallow errors.
- Do not run the full Playwright suite; run only the specs the step lists, on
  `--project=desktop-chromium`. Use `--grep` while iterating.
- Reply with: `## Changes Made` (file: one line each), `## Tests` (what each new or changed
  test asserts), `## Validation Results` (each acceptance command with its pass/fail and, for
  the RED check, the failing assertion), `## Remaining Risks`.

## Step 1.1 — implement

Objective: implement Step 1.1 of `.claude/docs/plans/analytics-loading-reliability-plan.md`
(section "Step 1.1 — C map overlay clears after a later `load` (TDD)"), so that a successful
map `load` after an early basemap error clears the map failure overlay.

Scope:
- IN: exactly that section. Files: `src/features/map/RailwayMap.tsx` and
  `tests/unit/title-map-mode.test.ts`.
  - Write the new test case first and run it on the unchanged code; it must fail on the
    `.map-error` absence assertion. Record that failure.
  - Then fix `RailwayMap.tsx`: guard the `error` and `load` handlers by the current attempt;
    the current attempt's `load` calls `setStyleFailed(false)`; if the 再試行 button had focus
    when it disappears, move focus to `.game-panel` when present.
  - Extend the existing retry case for the stale-attempt rule: an old instance's `load`
    after 再試行 does not clear the new attempt's error.
- OUT: every other step. In particular do not touch `TitleMapPlaceholder`,
  `paintedAttempt`/`schedulePaintedState`, the loaders, `EditionApp.tsx` or styles —
  Step 1.2 removes the placeholder later.
- Hard constraints: a style failure that never reaches `load` stays fatal. `RailwayMap.tsx`
  must stay at 800 lines or fewer.

Inputs: the plan section above and its "Architecture", "Interfaces" and "Error handling"
sections; `.claude/docs/research/feature-analytics-loading-reliability-codebase.md` item C;
the existing `MapDouble.emit` harness in `tests/unit/title-map-mode.test.ts`.

Acceptance checks:
```bash
npx vitest run tests/unit/title-map-mode.test.ts -t 'recovers navigation and panel focus'   # RED before the fix, GREEN after
npm run typecheck
npx vitest run tests/unit/title-map-mode.test.ts
npm run build
npx playwright test tests/e2e/map-failure.spec.ts --project=desktop-chromium
git diff --check
test "$(wc -l < src/features/map/RailwayMap.tsx)" -le 800
```

Plus the common rules above.

## Step 1.2 — implement

Objective: implement Step 1.2 of `.claude/docs/plans/analytics-loading-reliability-plan.md`
(section "Step 1.2 — F remove the green loop placeholder; cream title backdrop (visible)"):
remove the green SVG loop placeholder (`TitleMapPlaceholder`) everywhere and give the title a
plain cream backdrop.

Scope:
- IN: exactly that section plus the F rows of section 5 "Intentional test changes".
  - Delete `src/features/map/components/TitleMapPlaceholder.tsx`.
  - `src/app/EditionApp.tsx`: remove the import and the loading-branch fragment.
  - `src/features/map/RailwayMap.tsx`: remove the import, `showTitlePlaceholder`, and the
    paint-gating state named in plan section 2 (`paintedAttempt`, `schedulePaintedState` —
    the definition and every call, including the one in `style.load` and the one in the
    `load` handler). Keep `layersReady` and the E2E `map-first-paint` metric. Keep the Step 1.1
    startup-failure logic (`startupBasemapFailed`, `sawBasemapTile`, `clearBasemapFailure`, the
    `sourcedata` handler) unchanged.
  - `src/styles.css`: delete every `.title-map-placeholder*` rule, including the phone media
    block; add `#root:has(.title-screen) { background-color: var(--color-cream); }`.
  - Tests: write the "placeholder absent + title visible" assertions first and confirm the
    loading case fails on the current DOM, then change the code. Update exactly the files in
    the F rows of section 5 (`tests/unit/edition-title-states.test.ts`,
    `tests/unit/title-map-mode.test.ts`, `tests/e2e/title-map.spec.ts`,
    `tests/e2e/rules-guide.spec.ts`). Keep every unrelated assertion listed there (attribution,
    disabled start, target count, focus, navigation mode, 再試行 recovery, 3 style requests,
    stale-callback isolation).
- OUT: every other step (no loaders, no slow notice/timeout/再読み込み — Step 1.4 adds those),
  no README/DESIGN edits, no other styling changes.
- Hard constraints: gameplay without a map must look the same as today (the backdrop applies
  only while `.title-screen` is present). `RailwayMap.tsx` must stay ≤ 800 lines.

Inputs: the plan sections 2 ("Module structure", "Interfaces"), Step 1.2 and 5;
`.claude/docs/research/feature-analytics-loading-reliability-codebase.md` item F.

Acceptance checks:
```bash
npm run typecheck
npx vitest run tests/unit/title-map-mode.test.ts tests/unit/edition-title-states.test.ts
npm run build
! grep -rn "TitleMapPlaceholder\|title-map-placeholder" src
npx playwright test tests/e2e/title-map.spec.ts tests/e2e/rules-guide.spec.ts --project=desktop-chromium
npx playwright test tests/e2e/title-map.spec.ts tests/e2e/rules-guide.spec.ts --project=phone-chromium --grep @layout
git diff --check
test "$(wc -l < src/features/map/RailwayMap.tsx)" -le 800
```
Do not take the screenshots; the lead does.

Plus the common rules above.

## Step 1.3 — implement

Objective: implement Step 1.3 of `.claude/docs/plans/analytics-loading-reliability-plan.md`
(section "Step 1.3 — B abort signal through the loaders (TDD)"): thread an optional
`AbortSignal` through the railway data loaders so a later step can abort hung requests.

Scope:
- IN: exactly that section. Files: `src/data/loaders.ts` and `tests/unit/loaders.test.ts`.
  - Write the new test "passes the same abort signal to all five requests" first and confirm
    it fails (or does not compile) on the current code; then implement.
  - `export type JsonFetcher = (url: string, signal?: AbortSignal) => Promise<unknown>`;
    `defaultJsonFetcher` passes `{ signal }` to `fetch`; `loadFile` forwards the signal;
    `loadRailwayData(..., options?: { signal?: AbortSignal })` (see the plan's "Interfaces"
    section for the exact signature).
- OUT: every other step. No timers, no timeout, no UI, no `EditionApp.tsx` changes (Step 1.4).
- Hard constraints: existing one-argument fetchers keep working unchanged; per-file failure
  aggregation and the existing missing / invalid test cases stay exactly as they are; callers
  that pass no options behave exactly as today.

Inputs: the plan's "Interfaces" and "Error handling" sections and Step 1.3;
`.claude/docs/research/feature-analytics-loading-reliability-codebase.md` item B.

Acceptance checks:
```bash
npm run typecheck
npx vitest run tests/unit/loaders.test.ts
npm run build
git diff --check
```
No Playwright run is needed for this step.

Plus the common rules above.

## Step 1.4 — implement

Objective: implement Step 1.4 of `.claude/docs/plans/analytics-loading-reliability-plan.md`
(section "Step 1.4 — B slow notice, 20 s timeout, 「再読み込み」 (visible)"), so a slow or
hung data load tells the player what is happening and offers a full page reload.

Scope:
- IN: exactly that section. Files: `src/app/EditionApp.tsx`,
  `src/features/game/components/TitleScreen.tsx`, new `src/app/reloadPage.ts`
  (`export function reloadPage(): void { window.location.reload(); }`, its own module so tests
  can mock it), `src/styles.css` only if the button needs layout,
  `tests/unit/edition-title-states.test.ts`, `tests/e2e/title-map.spec.ts`.
  - `EditionApp` owns one `AbortController` and two timers per load-effect run, with named
    constants (3,000 ms slow notice, 20,000 ms timeout — no magic numbers). It passes
    `{ signal }` to `loadRailwayData` (Step 1.3 added the option). On the deadline: finish the
    run, clear timers, then abort; a late or partial result after the deadline is discarded.
    Effect cleanup uses the same order. The timed-out state takes precedence over the existing
    `!data` loading branch once the rules view is closed; while the rules view is open at the
    deadline nothing changes until it closes, and then focus goes to 遊び方 via the existing
    `initialTitleFocus` mechanism.
  - `TitleScreen`: `slowLoading?` swaps the role=status text to 「大きなデータを読み込んでいます…」;
    `onReload?` renders a 「再読み込み」 button next to the 「ゲームを開始できません」 alert,
    for both the timeout and the existing required-data failure.
  - Tests first (fake timers), the five cases listed in the plan; then the E2E rename/update
    from section 5: 「再読み込み」 is visible on network failure and clicking it re-requests
    `stations.json`.
- OUT: every other step, README/DESIGN, analytics, deferred start (geometry-only pending), any
  change to the loaders beyond using the Step 1.3 option.
- Hard constraints: no state leak across edition changes or React StrictMode double effects
  (each run cleans up its own controller and timers). Keep existing title states, attribution,
  disabled start and focus behaviour. `TitleScreen.tsx` and `EditionApp.tsx` follow the
  800-line cap.

Inputs: the plan's "Interfaces", "Data flow", "Error handling", Step 1.4 and section 5;
`.claude/docs/research/feature-analytics-loading-reliability-codebase.md` item B.

Acceptance checks:
```bash
npm run typecheck
npx vitest run tests/unit/edition-title-states.test.ts tests/unit/loaders.test.ts
npm run build
npx playwright test tests/e2e/title-map.spec.ts tests/e2e/rules-guide.spec.ts --project=desktop-chromium --grep 'network failure|loading title'
npx playwright test tests/e2e/accessibility.spec.ts --project=desktop-chromium
npx playwright test tests/e2e/title-map.spec.ts tests/e2e/rules-guide.spec.ts --project=phone-chromium --grep @layout
git diff --check
```
Do not take the screenshots; the lead does.

Plus the common rules above.

## Step 2.1 — implement

Objective: implement Step 2.1 of `.claude/docs/plans/analytics-loading-reliability-plan.md`
(section "Step 2.1 — Pure progress/bucket helpers and the whitelist (TDD)"): pure helpers that
turn game progress and settings into bucketed, whitelisted analytics values.

Scope:
- IN: exactly that section. Files: new `src/features/analytics/gameAnalytics.ts` (the
  interfaces in plan section 2 "Interfaces"), `src/features/analytics/analytics.ts`
  (`EventName` adds `game_progress`; `EVENT_KEYS` / `EVENT_VALUES` per the plan's whitelist,
  values derived from the threshold constants, not retyped), new
  `tests/unit/game-analytics.test.ts`, `tests/unit/analytics.test.ts`.
  - Tests first, exactly the cases the plan lists; confirm they fail before implementing.
  - Thresholds: turns 10/25/50/100/150; cleared target segments 10/20/25/29. Milestones are
    single enumerated strings (`turn_10` … `turn_150`, `segments_10` … `segments_29`).
- OUT: every other step — no `useGameApp.ts`, `GameApp.tsx`, hook, privacy page or DESIGN
  changes. Nothing calls the new helpers yet except tests.
- Hard constraints: no raw numbers, seeds, save data, routes or history can pass the whitelist;
  `safeParams` keeps rejecting unknown keys/values; existing analytics tests stay unchanged.

Inputs: plan sections 2 (Architecture A, "Interfaces", "Data flow") and Step 2.1;
`.claude/docs/research/feature-analytics-loading-reliability-codebase.md` item A.

Acceptance checks:
```bash
npm run typecheck
npx vitest run tests/unit/game-analytics.test.ts tests/unit/analytics.test.ts
npm run build
git diff --check
```
No Playwright run is needed for this step.

Plus the common rules above.

## Step 2.2 — implement

Objective: implement Step 2.2 of `.claude/docs/plans/analytics-loading-reliability-plan.md`
(section "Step 2.2 — Settings snapshot and resume segments bucket on `game_start`").

Scope:
- IN: exactly that section. Files: `src/app/GameApp.tsx` (move `useGameSettings` and the
  `requiredIds` memo above `useGameApp`; pass `{ settings, requiredIds }`),
  `src/features/game/useGameApp.ts` (optional 5th argument; `newGame` sends
  `{ mode: "new", ...settingsParams }`; `resume(game)` adds `segments_bucket` from the resumed
  game; without the argument the legacy `{ mode }` payload), `tests/unit/game-analytics.test.ts`
  (hook cases listed in the plan, tests first).
- OUT: every other step — no `game_progress` sending, no `useGameAnalytics.ts`, no
  `game_clear` move, no privacy page.
- Hard constraints: `GameApp.tsx` must not grow beyond 843 lines (it is over the 800 cap
  already; moving lines is fine, adding net lines is not). Hook order changes must not alter
  behaviour (settings persistence, first-play guide, save attempts).

Inputs: plan sections 2 and Step 2.2; the Step 2.1 helpers in
`src/features/analytics/gameAnalytics.ts`.

Acceptance checks:
```bash
npm run typecheck
npx vitest run tests/unit/game-analytics.test.ts tests/unit/game-app-save-attempt.test.ts tests/unit/game-app-first-play-guide.test.ts
npm run build
npx playwright test tests/e2e/resume.spec.ts tests/e2e/game-settings.spec.ts --project=desktop-chromium
test "$(wc -l < src/app/GameApp.tsx)" -le 843
git diff --check
```

Plus the common rules above.

## Step 2.3 — implement

Objective: implement Step 2.3 of `.claude/docs/plans/analytics-loading-reliability-plan.md`
(section "Step 2.3 — Session progress events; `game_clear` moved into the hook").

Scope:
- IN: exactly that section. Files: new `src/features/game/useGameAnalytics.ts`;
  `src/app/GameApp.tsx` calls it and drops the inline `reportedClear` effect;
  `tests/unit/game-analytics.test.ts` (the three cases listed in the plan, tests first).
  - Progress reads only the committed `session.game`: `turn` counts completed turns; segments
    are `completedSegmentIds` ∩ `requiredIds`. The first observation of each session (by
    `sessionId`) is a baseline, so thresholds already passed before a resume are never sent;
    each axis keeps its maximum so a value moving back and forward does not re-send.
  - `game_clear`: the clear condition, summary source, payload and once-per-session behaviour
    stay exactly as today.
- OUT: privacy page, docs, DESIGN.
- Hard constraints: `GameApp.tsx` ≤ 843 lines. Existing turn-moment, map-flash and
  result-share tests run unchanged; if a `trackEvent` call-count assertion collides, change it
  to assert by event name and say so in the reply.

Inputs: plan sections 2 and Step 2.3; the Step 2.1 helpers; Step 2.2's `useGameApp` changes.

Acceptance checks:
```bash
npm run typecheck
npx vitest run tests/unit/game-analytics.test.ts tests/unit/game-app-turn-moments.test.ts tests/unit/map-flash.test.ts tests/unit/result-share.test.ts
npm run build
npx playwright test tests/e2e/clear-image-share.spec.ts tests/e2e/resume.spec.ts --project=desktop-chromium
test "$(wc -l < src/app/GameApp.tsx)" -le 843
git diff --check
```

Plus the common rules above.

## Step 2.4 — implement

Objective: implement the code-and-copy part of Step 2.4 of
`.claude/docs/plans/analytics-loading-reliability-plan.md` (section "Step 2.4 — Privacy page,
manual mirror, PR2 DESIGN record (docs)"), so the privacy policy discloses exactly what PR2 sends.

Scope:
- IN: `public/privacy.html`, `docs/manual/public-launch/analytics-and-credits.md`,
  `tests/unit/launch-metadata.test.ts`.
  - `privacy.html` (around line 21, the measured-events sentence): add, in natural Japanese
    matching the page's existing tone, (1) progress in steps — completed turns reaching
    10/25/50/100/150 and cleared target segments reaching 10/20/25/29 —, (2) on resume, the step
    of segments already cleared, (3) at game start, the speed, follow and presentation settings.
    Keep stating that save data, seeds, routes and move history are not sent. Update the
    端末内保存 sentence: settings are stored on the device, and the three setting values are
    included in the start measurement. Add `改定日: 2026年11月29日` under 制定日, in the same
    format as 制定日.
  - Mirror the same facts in `docs/manual/public-launch/analytics-and-credits.md` (Japanese).
  - `launch-metadata.test.ts` privacy case: assert the new progress/settings wording and the
    改定日 line; keep the share / image-save / error assertions; update the exact substring
    near `:191` to the new enumeration rather than removing it.
- OUT: DESIGN.md (the lead records it), any src/ change, README.
- Hard constraints: do not describe anything the code does not send (check
  `src/features/analytics/analytics.ts` EVENT_KEYS/EVENT_VALUES and
  `src/features/analytics/gameAnalytics.ts`). No raw numbers beyond the thresholds.

Acceptance checks:
```bash
npm run typecheck
npx vitest run tests/unit/launch-metadata.test.ts
npm run build
git diff --check
```

Plus the common rules above.
