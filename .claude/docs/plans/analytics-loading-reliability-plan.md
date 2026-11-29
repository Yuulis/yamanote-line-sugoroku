# Plan: loading reliability and progress analytics (issue #73)

Date: 2026-11-29. Base: `develop` @ 2cab8a0 (v0.22.0).
Brief: `.claude/docs/research/feature-analytics-loading-reliability-brief.md` (authoritative scope).
Scan: `.claude/docs/research/feature-analytics-loading-reliability-codebase.md`.
Codex (Sol, low effort, read-only): scope `.claude/logs/codex/20261129T083613Z-alr-scope.md`;
architecture `.claude/logs/codex/20261129T083828Z-alr-arch.md`;
plan `.claude/logs/codex/20261129T084118Z-alr-plan.md`; validation: section 9.
Complexity (Codex): COMPLEX for both PRs.

## 1. Summary

Two PRs to `develop`, each from a `feature/*` branch cut from `develop` after the previous PR
merges. Each PR body references #73; the release PR carries `Closes #73`.

- **PR1** `feature/loading-reliability` (items B, C, D, E, F): map failure overlay clears after a
  later successful `load` (C); the green SVG loop placeholder is removed everywhere and the title
  sits on a plain cream backdrop (F); data loading gets an abort signal, a 3 s slow-load notice,
  a 20 s timeout and a 「再読み込み」 full-page reload, also on required-data failure (B); README
  and the tokyo-suburban status page stop saying 未リリース / save v4 (D); DESIGN.md records the
  current product and the 2026-11-26 game-length baseline (E).
- **PR2** `feature/progress-analytics` (item A): `game_progress` milestones, a settings snapshot
  and a resume segments bucket on `game_start`, privacy page revised.

No rule, data, `SAVE_VERSION` or `dataVersion` change; no save migration. No sim re-run.

Out of scope (user 2026-11-29): deferred start with geometry pending; in-app re-fetch; automatic
retry; a `game_resume` event; exit/abandon signals; raw numbers, save, seed, route, station or
history data in events; GA4 console custom-dimension registration; refreshing README.md:9 E2E
counts (see section 8).

## 2. Architecture (per item)

| Item | Decision |
|---|---|
| B | `EditionApp` load effect owns one `AbortController`, a 3 s slow timer and a 20 s deadline per run (named constants `SLOW_LOAD_NOTICE_MS = 3_000`, `LOAD_TIMEOUT_MS = 20_000`), all cleared in cleanup. The signal is passed `loadRailwayData` → `loadFile` → `fetch`. At the deadline the run is marked timed out first, timers are cleared, then the fetches are aborted; partial results and late completions are discarded (whole-load timeout, not per-file failures). The timeout title shows a reason plus 「再読み込み」; the required-data failure title (`networkFromData` not ok) shows the same button. The button calls `reloadPage()` (`src/app/reloadPage.ts`, `window.location.reload()`), mockable in jsdom. While the single-edition loading rules view is open, a timeout behaves like data arrival: the loading `TitleScreen` stays mounted until the rules close, then the timeout title shows with focus back on 遊び方 via the existing `initialTitleFocus`. Multi-edition failure titles keep the edition picker. Optional geometry failure keeps today's degraded play. |
| C | In `RailwayMap`, the `error` and `load` handlers are guarded by `active && attemptRef.current === effectAttempt`; the current attempt's `load` calls `setStyleFailed(false)`, restoring nav controls (game mode), the coach target and removing the overlay. A failed style never reaches `load`, so it stays fatal. If the vanishing 再試行 button still had focus, reuse the existing fallback (focus `.game-panel` when present, otherwise nothing). Reproduced first by a failing unit test. |
| D | `README.md:3` and `docs/manual/tokyo-suburban/implementation-status.md:3` describe the released item ruleset (no `feature/item-system`, no 未リリース); `README.md:7` save format v4 → v5. `README.md:9` unchanged (self-labelled historical record). |
| E | One `section_updates` append to DESIGN.md `## 背景・目的 (Background & Purpose)`: a "Current product (2026-11-29, v0.22.0; supersedes the 2026-10-19 Current edition paragraph)" paragraph with ruleset `tokyo-suburban-items-2`, save v5, `dataVersion` `n02-2025-7974da15af8e`, and the 2026-11-26 5,000-seed baseline (greedy 65/144/245, random 109/234/374 median/p90/p99), source `.claude/docs/research/item-system-simulation.md`. Append-only; the old paragraph stays as history. |
| F | Delete `src/features/map/components/TitleMapPlaceholder.tsx`, its CSS (`styles.css:620-659`), its uses in `EditionApp` and `RailwayMap`, and the paint-gating state that only fed it (`paintedAttempt`, `schedulePaintedState`, `sawLoad`, `sawRenderAfterLoad`, `paintFrame`, the paint-only `triggerRepaint()`); keep `layersReady` and the E2E `map-first-paint` metric. Backdrop: `#root:has(.title-screen) { background-color: var(--color-cream); }` (existing token #faf7ef), so only title states change; gameplay without a map keeps today's background. |
| A | Pure `src/features/analytics/gameAnalytics.ts` (thresholds, buckets, settings params, milestone crossing); thin hook `src/features/game/useGameAnalytics.ts` (progress per session + the moved `game_clear` effect). `game_start` stays in `useGameApp.newGame/resume`, which gain an optional 5th argument `{ settings, requiredIds }`; GameApp calls `useGameSettings` and computes `requiredIds` before `useGameApp`. Progress input is committed `session.game` only (`turn` = completed-turn count, starts at 0; segments = `completedSegmentIds ∩ requiredIds`, deduplicated), never `sessionProgress()` / pending positions. |

### Module structure

| PR | File | Change |
|---|---|---|
| 1 | `src/features/map/RailwayMap.tsx` | C fix; placeholder and paint-gating removed (file shrinks) |
| 1 | `src/features/map/components/TitleMapPlaceholder.tsx` | delete |
| 1 | `src/styles.css` | placeholder CSS removed; title backdrop rule; reload button / slow notice styling if needed |
| 1 | `src/data/loaders.ts` | `signal` plumbing |
| 1 | `src/app/EditionApp.tsx` | placeholder removed; slow / timeout state; reload wiring |
| 1 | `src/app/reloadPage.ts` | new, one function |
| 1 | `src/features/game/components/TitleScreen.tsx` | `slowLoading?`, `onReload?` |
| 1 | `README.md`, `docs/manual/tokyo-suburban/implementation-status.md` | stale status text |
| 2 | `src/features/analytics/gameAnalytics.ts` | new, pure |
| 2 | `src/features/analytics/analytics.ts` | whitelist: event name, keys, values |
| 2 | `src/features/game/useGameAnalytics.ts` | new hook |
| 2 | `src/features/game/useGameApp.ts` | optional analytics context in `newGame` / `resume` |
| 2 | `src/app/GameApp.tsx` | hook order; `game_clear` effect moved out (file must not grow) |
| 2 | `public/privacy.html`, `docs/manual/public-launch/analytics-and-credits.md` | prose, 端末内保存 sentence, 改定日 |

### Interfaces

```ts
// src/data/loaders.ts
export type JsonFetcher = (url: string, signal?: AbortSignal) => Promise<unknown>;
export async function loadRailwayData(
  baseUrl: string,
  fetchJson: JsonFetcher = defaultJsonFetcher,
  options?: { signal?: AbortSignal },
): Promise<RailwayData>;

// src/app/reloadPage.ts
export function reloadPage(): void; // window.location.reload()

// TitleScreenProps additions
slowLoading?: boolean;   // replaces 読み込み中… with the slow-load notice in the same role=status line
onReload?: () => void;   // 「再読み込み」 next to 「ゲームを開始できません」

// src/features/analytics/gameAnalytics.ts
export const TURN_PROGRESS_THRESHOLDS = [10, 25, 50, 100, 150] as const;
export const SEGMENT_PROGRESS_THRESHOLDS = [10, 20, 25, 29] as const;
export function settingsParams(settings: GameSettings): { speed: string; follow: "on" | "off"; presentation: string };
export function countCompletedSegments(completed: readonly string[], required: ReadonlySet<string>): number;
export function segmentsBucket(count: number): "0" | "10" | "20" | "25" | "29";
export function progressMilestonesBetween(
  previous: { turn: number; segments: number },
  next: { turn: number; segments: number },
): readonly ProgressMilestone[]; // every threshold with previous < t <= next, both axes

// src/features/game/useGameApp.ts
useGameApp(network, storage, config, saveKey, analytics?: { settings: GameSettings; requiredIds: ReadonlySet<string> });

// src/features/game/useGameAnalytics.ts
useGameAnalytics({ session, requiredIds, clearVisible, presentation }): void;
```

Event whitelist (keys and enumerated values; `safeParams` rejects the whole event on any unknown
key or value; no new required-key or cross-key rules, builders guarantee shape):

| Event | Allowed parameters |
|---|---|
| `game_progress` | `milestone`: `turn_10`, `turn_25`, `turn_50`, `turn_100`, `turn_150`, `segments_10`, `segments_20`, `segments_25`, `segments_29` |
| `game_start` | `mode`: `new`/`resume`; `speed`: `slow`/`normal`/`fast`/`very-fast`; `follow`: `on`/`off`; `presentation`: `all`/`important`/`none`; `segments_bucket` (resume only): `"0"`/`"10"`/`"20"`/`"25"`/`"29"` |
| `game_clear`, `result_share`, `exception` | unchanged |

Enumerated milestone and bucket values are derived from the threshold constants. `segmentsBucket`
returns the largest threshold ≤ count (`"0"` below 10, `"29"` at 29 or 30).

### Data flow

1. Loading: effect run → signal into five fetches → all settle within 20 s → timers cleared →
   `networkFromData` → game / failure title. Deadline → timed-out state → abort → timeout title.
2. Map: `style.load` prepares layers as today; the current attempt's `load` clears `styleFailed`;
   `render` keeps the E2E `map-first-paint` metric.
3. Start / resume: on the confirmed action, `game_start` carries the current settings and, on
   resume, the bucket of the saved game actually resumed.
4. Progress: first observation per `sessionId` is the baseline (thresholds already passed are not
   sent); afterwards per-axis maxima advance before sending, and every newly crossed threshold
   is sent once; re-renders, effect re-runs and a value moving backwards never re-send.

### Error handling

- Timeout ordering: finish the run, clear timers, then abort; cleanup uses the same order; a
  fetcher that ignores abort and resolves late is discarded.
- Required-data failure keeps the fetched map data, the per-file banner and exception reporting
  as today, plus 「再読み込み」. Timeout discards partial data and shows the plain title.
- Map `error`/`load` from a stale attempt never touch the current state; focus is moved only when
  the retry button itself still holds it.

## 3. PR1 steps (`feature/loading-reliability`)

Every step is one commit. The implementer runs the listed desktop Chromium specs; the lead
re-runs typecheck + touched vitest + full vitest + build + diff check + phone `@layout`
(desktop E2E left to branch CI). Firefox/WebKit run in PR CI.

| Step | Title | Visible | LOC (impl + test) |
|---|---|---|---|
| 1.1 | C map overlay clears after a later `load` (TDD) | **yes** | ~17 + 20 |
| 1.2 | F remove the green loop placeholder; cream title backdrop | **yes** | ~4 + 24 (≈ -100 deleted) |
| 1.3 | B abort signal through the loaders (TDD) | no | ~9 + 9 |
| 1.4 | B slow notice, 20 s timeout, 「再読み込み」 | **yes** | ~55 + 49 |
| 1.5 | D/E/F docs and PR1 DESIGN records (docs) | no (docs) | ~10 + 0 |

### Step 1.1 — C map overlay clears after a later `load` (TDD)
Files: `src/features/map/RailwayMap.tsx`: guard `error`/`load` by the current attempt; the
attempt's `load` calls `setStyleFailed(false)`; if the retry button still had focus, focus
`.game-panel` when present.
Tests (first): `tests/unit/title-map-mode.test.ts` new case "recovers navigation and panel focus
when load follows a basemap error": game mode, `style.load` → `error {sourceId: "basemap"}` →
assert `.map-error` and hidden nav → focus 再試行 → `load` → no `.map-error`, nav controls shown,
the passed `coachTargetRef.current` is the mounted `.map-container` element, focus on `.game-panel`. Must fail on `develop` (the
`.map-error` absence assertion). Stale-attempt case: an old instance's `load` after 再試行 does
not clear the new attempt's error (extend the existing retry case, no new file).
```bash
npx vitest run tests/unit/title-map-mode.test.ts -t 'recovers navigation and panel focus'   # before the fix: RED
npm run typecheck
npx vitest run tests/unit/title-map-mode.test.ts
npm run build
npx playwright test tests/e2e/map-failure.spec.ts --project=desktop-chromium
git diff --check
test "$(wc -l < src/features/map/RailwayMap.tsx)" -le 800
```

### Step 1.2 — F remove the green loop placeholder; cream title backdrop (visible)
Files: delete `src/features/map/components/TitleMapPlaceholder.tsx`; `src/app/EditionApp.tsx`
(import and loading-branch fragment); `src/features/map/RailwayMap.tsx` (import,
`showTitlePlaceholder`, paint-gating state listed in section 2 — remove the definition and every
`schedulePaintedState()` call, including the one in `style.load`; keep `layersReady` and
`map-first-paint`); `src/styles.css` (delete `.title-map-placeholder*` incl. the phone media
block; add `#root:has(.title-screen) { background-color: var(--color-cream); }`).
Tests: intentional updates in section 5 (F rows) — write the "absent + title visible"
assertions first and confirm the loading case fails on the current DOM.
```bash
npm run typecheck
npx vitest run tests/unit/title-map-mode.test.ts tests/unit/edition-title-states.test.ts
npm run build
! grep -rn "TitleMapPlaceholder\|title-map-placeholder" src   # tests may still name it in absence checks
npx playwright test tests/e2e/title-map.spec.ts tests/e2e/rules-guide.spec.ts --project=desktop-chromium
npx playwright test tests/e2e/title-map.spec.ts tests/e2e/rules-guide.spec.ts --project=phone-chromium --grep @layout
git diff --check
```
Screenshots (desktop + phone): loading title, failure title, title after paint →
`.claude/logs/screenshots/issue73-s12-*.png`.

### Step 1.3 — B abort signal through the loaders (TDD)
Files: `src/data/loaders.ts`: `JsonFetcher(url, signal?)`, `defaultJsonFetcher` passes
`{ signal }` to `fetch`, `loadFile` forwards it, `loadRailwayData(..., options?)`. One-argument
fetchers and per-file failure aggregation unchanged.
Tests (first): `tests/unit/loaders.test.ts` "passes the same abort signal to all five requests";
existing missing / invalid cases run unchanged.
```bash
npm run typecheck
npx vitest run tests/unit/loaders.test.ts
npm run build
git diff --check
```

### Step 1.4 — B slow notice, 20 s timeout, 「再読み込み」 (visible)
Files: `src/app/EditionApp.tsx` (controller, two timers, timed-out state, reload wiring, rules-open
deferral via the existing branch and `initialTitleFocus`); `src/features/game/components/TitleScreen.tsx`
(`slowLoading?` swaps the role=status text to 「大きなデータを読み込んでいます…」; `onReload?`
renders 「再読み込み」 next to the 「ゲームを開始できません」 alert); `src/app/reloadPage.ts` (new);
`src/styles.css` only if the button needs layout. The timed-out state must take precedence over
the existing `!data` loading branch once the rules view is closed (validation round 1).
Tests (first): `tests/unit/edition-title-states.test.ts` with fake timers:
1. at 2,999 ms still 読み込み中…, at 3,000 ms the slow notice;
2. at 19,999 ms still loading, at 20,000 ms the timeout reason and 「再読み込み」, the fetch
   signal is aborted, and a late resolve of the held fetch keeps the timeout title;
3. clicking 「再読み込み」 calls the mocked `reloadPage`;
4. the existing required-data failure case also shows 「再読み込み」;
5. single edition: rules open at the deadline stay open; after closing, the timeout title shows
   and focus is on 遊び方.
`tests/e2e/title-map.spec.ts` "network failure keeps decorative title and disabled play" (renamed,
see section 5): 「再読み込み」 is visible and clicking it re-requests `stations.json`.
```bash
npm run typecheck
npx vitest run tests/unit/edition-title-states.test.ts tests/unit/loaders.test.ts
npm run build
npx playwright test tests/e2e/title-map.spec.ts tests/e2e/rules-guide.spec.ts --project=desktop-chromium --grep 'network failure|loading title'
npx playwright test tests/e2e/title-map.spec.ts tests/e2e/rules-guide.spec.ts --project=phone-chromium --grep @layout
git diff --check
```
Screenshots: slow notice and timeout/failure title with 「再読み込み」, desktop + phone →
`issue73-s14-*.png`.

### Step 1.5 — D/E/F docs and PR1 DESIGN records (docs)
Files: `README.md:3` (released item ruleset, no branch name / 未リリース), `README.md:7`
(save v5); `docs/manual/tokyo-suburban/implementation-status.md:3`;
`.claude/docs/DESIGN.md` rows L1-L3 and the 背景・目的 append (section 6) recorded by the lead from
`.claude/logs/design-input-analytics-loading-reliability-pr1.json` (drafted at plan time; re-check
the wording against the shipped behaviour first). Figures checked against
`.claude/docs/research/item-system-simulation.md:872-896`.
```bash
python3 .claude/skills/_shared/update_design.py --input .claude/logs/design-input-analytics-loading-reliability-pr1.json
python3 .claude/skills/_shared/update_design.py --input .claude/logs/design-input-analytics-loading-reliability-pr1.json --apply --require-change
git diff --check
! grep -n "未リリース\|feature/item-system\|セーブ形式はv4" README.md docs/manual/tokyo-suburban/implementation-status.md
npm run typecheck && npm test && npm run build
npx playwright test --project=phone-chromium --grep @layout
```

## 4. PR2 steps (`feature/progress-analytics`, from post-PR1 `develop`)

| Step | Title | Visible | LOC (impl + test) |
|---|---|---|---|
| 2.1 | Pure progress/bucket helpers and the whitelist (TDD) | no | ~52 + 29 |
| 2.2 | Settings snapshot and resume segments bucket on `game_start` | no | ~17 + 20 |
| 2.3 | Session progress events; `game_clear` moved into the hook | no | ~43 + 35 |
| 2.4 | Privacy page, manual mirror, PR2 DESIGN record (docs) | yes (static page) | ~8 + 6 |

### Step 2.1 — Pure progress/bucket helpers and the whitelist (TDD)
Files: `src/features/analytics/gameAnalytics.ts` (new; section 2 interfaces);
`src/features/analytics/analytics.ts` (`EventName` adds `game_progress`; `EVENT_KEYS` /
`EVENT_VALUES` per the whitelist table, values derived from the threshold constants).
Tests (first): `tests/unit/game-analytics.test.ts` (new): non-target and duplicate segment ids
are not counted; bucket boundaries (9 → "0", 10 → "10", 28 → "25", 29 and 30 → "29");
`progressMilestonesBetween` returns every crossed threshold on both axes in one step (e.g. turn
9→26 gives turn_10 and turn_25) and nothing when equal or moving backwards; `settingsParams`
maps follow to on/off. `tests/unit/analytics.test.ts`: `game_progress {milestone}` and the
extended `game_start` are queued; raw numbers (`milestone: 10`, `segments_bucket: 12`),
unknown values and extra keys reject the event; existing cases unchanged.
```bash
npm run typecheck
npx vitest run tests/unit/game-analytics.test.ts tests/unit/analytics.test.ts
npm run build
git diff --check
```

### Step 2.2 — Settings snapshot and resume segments bucket on `game_start`
Files: `src/app/GameApp.tsx` (move `useGameSettings` and the `requiredIds` memo above
`useGameApp`; pass `{ settings, requiredIds }`); `src/features/game/useGameApp.ts` (optional 5th
argument; `newGame` sends `{mode:"new", ...settingsParams}`; `resume(game)` adds
`segments_bucket` from the resumed game; without the argument the legacy `{ mode }` payload).
Tests (first): `tests/unit/game-analytics.test.ts` hook cases (renderHook with mocked
`trackEvent`): after a settings change `newGame` sends the latest settings and no bucket;
`resume(saved)` sends the settings and the saved game's bucket; the 4-argument call sends
`{ mode }` only.
```bash
npm run typecheck
npx vitest run tests/unit/game-analytics.test.ts tests/unit/game-app-save-attempt.test.ts tests/unit/game-app-first-play-guide.test.ts
npm run build
npx playwright test tests/e2e/resume.spec.ts tests/e2e/game-settings.spec.ts --project=desktop-chromium
git diff --check
```

### Step 2.3 — Session progress events; `game_clear` moved into the hook
Files: `src/features/game/useGameAnalytics.ts` (new); `src/app/GameApp.tsx` calls it and drops
the inline `reportedClear` effect (`:676-682`). The clear condition, summary source, payload and
once-per-session behaviour are unchanged.
Tests (first): `tests/unit/game-analytics.test.ts`:
1. a resumed session at turn 60 / 21 segments sends nothing on entry; the next committed update
   to turn 100 / 25 sends `turn_100` and `segments_25` once each;
2. a pending item-discard position, a re-render, and a value moving back and forward again do
   not re-send; a new `sessionId` measures again from its own baseline;
3. clear visible sends the existing `{turns, moves, transfers}` once.
Existing turn-moment, map-flash and result-share tests run unchanged (assert by event name if a
count assertion collides; record any such change in section 5).
```bash
npm run typecheck
npx vitest run tests/unit/game-analytics.test.ts tests/unit/game-app-turn-moments.test.ts tests/unit/map-flash.test.ts tests/unit/result-share.test.ts
npm run build
npx playwright test tests/e2e/clear-image-share.spec.ts tests/e2e/resume.spec.ts --project=desktop-chromium
test "$(wc -l < src/app/GameApp.tsx)" -le 843
git diff --check
```

### Step 2.4 — Privacy page, manual mirror, PR2 DESIGN record (docs)
Files: `public/privacy.html:21` (adds bucketed progress — turns and cleared segments in steps —,
the resume segments step, and the start-time speed / follow / presentation settings; still no
save, seed, route or history), the 端末内保存 sentence (settings are stored locally; the three
setting values are included in the start measurement), `改定日: <PR2 date>` under 制定日;
`docs/manual/public-launch/analytics-and-credits.md` mirror; DESIGN.md row A1 (section 6) by the
lead from `.claude/logs/design-input-analytics-loading-reliability-pr2.json`.
Tests: `tests/unit/launch-metadata.test.ts` privacy case: new progress / settings wording and the
改定日 line asserted; the share / image-save / error assertions kept (the exact substring at
`:191` is updated to the new enumeration, not removed).
```bash
python3 .claude/skills/_shared/update_design.py --input .claude/logs/design-input-analytics-loading-reliability-pr2.json
python3 .claude/skills/_shared/update_design.py --input .claude/logs/design-input-analytics-loading-reliability-pr2.json --apply --require-change
git diff --check
npm run typecheck
npx vitest run tests/unit/launch-metadata.test.ts
npm test
npm run build
npx playwright test --project=phone-chromium --grep @layout
test "$(wc -l < src/app/GameApp.tsx)" -le 843
```

## 5. Intentional test changes

| Existing test | New assertion |
|---|---|
| `tests/unit/edition-title-states.test.ts:13,98,108,147` | The RailwayMap mock no longer renders a fake `.title-map-placeholder`. Loading, required-data failure and rules-open states assert zero `.title-map-placeholder` and a visible title or rules heading; attribution, disabled start, target count and focus assertions kept. Step 1.4 adds 「再読み込み」 to the failure case. |
| `tests/unit/title-map-mode.test.ts:455-592` | The paint-gating RAF cases become "no placeholder before or after paint" plus map container presence; style-failure and WebGL2-unsupported cases assert no placeholder and keep their existing alert / notice checks; retry and stale-callback isolation kept. |
| `tests/e2e/title-map.spec.ts:61` "network failure keeps decorative title and disabled play" | Renamed "network failure keeps the title, disabled play and reload"; asserts zero placeholder and a visible title; disabled start and attribution kept; Step 1.4 adds 「再読み込み」. |
| `tests/e2e/title-map.spec.ts:95` | Placeholder visibility check replaced by a zero-count check; navigation-mode assertions kept. |
| `tests/e2e/title-map.spec.ts:149` "title placeholder survives delayed paint and failure" | Renamed "title stays readable through delayed paint and map failure"; SVG-specific attribute checks removed; zero placeholder and visible title on desktop and narrow viewport; map recovery after 再試行 and the 3 style requests kept; screenshot names `rgts-12a-*` renamed to match. |
| `tests/e2e/rules-guide.spec.ts:115,127,157` | Zero placeholder and a visible title or open rules; post-load rules content, compact readability and focus return kept. |
| `tests/unit/launch-metadata.test.ts:179-191` | Updated enumeration including progress and settings; 改定日 asserted; share / image-save / error wording still asserted. |

## 6. DESIGN.md Key Decisions rows (proposed; the lead records them)

Inputs (written at plan time; dry-run only, never applied yet):
`.claude/logs/design-input-analytics-loading-reliability.json` (all rows, for review),
`.claude/logs/design-input-analytics-loading-reliability-pr1.json` (L1-L3 + the 背景・目的 append,
applied in Step 1.5) and `.claude/logs/design-input-analytics-loading-reliability-pr2.json` (A1,
applied in Step 2.4).

| # | Decision | Rationale | Rejected alternatives |
|---|---|---|---|
| L1 (PR1) | Issue #73 loading: after 3 s the title says 「大きなデータを読み込んでいます…」; at 20 s the whole load times out (fetches aborted, partial results discarded); timeout and required-data failure titles offer 「再読み込み」 = full page reload; open rules defer the switch as on data arrival (2026-11-29) | A hung request no longer leaves the title loading forever; reload is the simplest reliable recovery | In-app re-fetch; per-file timeouts feeding the failure path; deferred start with geometry pending; automatic retry |
| L2 (PR1) | Issue #73 title backdrop supersedes the placeholder part of the 2026-11-17 title-background row: no SVG loop placeholder in any state; title states use a cream backdrop (`--color-cream`) until or without the map (2026-11-29) | The green loop looked like a loading artefact (owner comment on #73) | Keep it on map failure only; a loading spinner; the stub land colour |
| L3 (PR1) | Issue #73 map failure: a basemap error before the first `load` is cleared when the same attempt reaches `load`; style failures never load and stay fatal; stale attempts cannot clear it (2026-11-29) | A single failed tile no longer leaves the error box over a working map | Clear only tile errors; ignore basemap errors before load |
| A1 (PR2) | Issue #73 progress analytics extends D3 (2026-10-21): `game_progress {milestone}` once per session at committed turns 10/25/50/100/150 and cleared target segments 10/20/25/29, thresholds passed before a resume not sent; `game_start` adds speed / follow / presentation and, on resume, `segments_bucket`; enumerated whitelist only; privacy page revised (2026-11-29) | Shows how far players get without raw numbers, saves, seeds or routes | A `game_resume` event; raw counts; settings-change events; exit signals; a separate settings event |

背景・目的 append (E, `section_updates`, PR1): "Current product (2026-11-29, v0.22.0; supersedes
the 2026-10-19 Current edition paragraph above): ruleset `tokyo-suburban-items-2`, save format v5,
`dataVersion` `n02-2025-7974da15af8e`; bundle and goal unchanged. Game length from the 2026-11-26
Issue #61 baseline (5,000 seeds `s1m-20261012-*`, production engine): greedy median 65 / p90 144 /
p99 245 turns, random 109 / 234 / 374 (`.claude/docs/research/item-system-simulation.md`)."

## 7. Risks

- **PR1**: timer / abort leaks across edition changes or StrictMode double effects (one controller
  and timer pair per run, cleared in cleanup, fake-timer tests). Very slow but progressing links
  hit the 20 s timeout (named constant; reload always available). Placeholder removal changes
  `@layout` screenshots and several E2E assertions (positive rewrites only). Clearing
  `styleFailed` must not steal focus (only when the retry button holds it).
- **PR2**: double counting on resume / re-render (baseline at session entry, per-axis maxima,
  per-`sessionId` dedupe). Existing tests that mock `trackEvent` may see extra calls (assert by
  event name). Moving `useGameSettings` above `useGameApp` must not change hook semantics.
  GA4 needs custom dimensions registered for the new params to appear in reports (operational).
- Blast radius: title/loading screens, the map error overlay and analytics payloads only; no
  data, save or rule change.

## 8. Open points for the user

- README.md:9 (E2E counts "従来ルールでの検証記録", 121 passed) is left unchanged: it is labelled
  as a historical record and refreshing it needs a full local E2E run. The scan's "README.md:7"
  turned out to be the save-format line (v4, stale), which is fixed.
- Privacy page gets a 改定日 line (lead default; drop it if unwanted).

## 9. Validation

Codex Sol (low effort, read-only), two rounds; static review only (no Playwright/Vitest run).

| Round | Verdict | Response | Changes applied |
|---|---|---|---|
| 1 | NEEDS_REVISION | `.claude/logs/codex/20261129T084538Z-alr-validate-1.md` | 1.1 executable `RailwayMap.tsx` ≤ 800 gate; 1.1 asserts `coachTargetRef.current` is the mounted `.map-container`; 1.5 / 2.4 per-PR design-input files written and dry-run, apply commands added; notes from its integration risks added to 1.2 (all `schedulePaintedState()` calls) and 1.4 (timeout precedence over `!data`) |
| 2 | **PASS** | `.claude/logs/codex/20261129T084830Z-alr-validate-2.md` | none |

Final verdict (round 2): PASS — all three round-1 blockers resolved, new blocking issues: none.
Non-blocking, not applied: the two `! grep` gates also invert grep's error exit code 2 (accepted:
paths are fixed and existing). Codex's dry-run re-check could not write a preview in its
read-only sandbox; the lead ran all three dry-runs (exit 0: 4 / 3 / 1 decisions, 背景・目的 append
placed before `## スコープ`).

Scope pushback recorded: Codex's architecture proposed extracting `useFirstPlayCoachLifecycle.ts`
to bring `GameApp.tsx` under 800 lines; rejected (the user only requires that it does not grow).
Its rules-view failure display, `.game-panel`/全体 focus choice and `safeParams` required/cross-key
rules were simplified as listed in section 2.
