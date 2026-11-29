# Issue #73 current-status scan (analytics, loading reliability, small fixes)

Scan date: 2026-11-29, branch `develop` at `2cab8a0` (v0.22.0). The issue was
written at v0.12.0; every line reference below is from the current tree.
Read-only investigation; no source, test or config file was changed.

Owner comment on the issue (Yuulis): 「地図読み込み中の緑の円の表示はなくす」 (item F).

| Item | Status | One-line summary |
|------|--------|------------------|
| A. Analytics events | open | Still only `game_start` / `game_clear` / `result_share` (+ `exception`). Auto-roll no longer exists. |
| B. Loading timeout / retry | open | No timeout, no slow-load message, no retry; issue line numbers moved. |
| C. Map failure overlay never clears | open (bug still in code) | `setStyleFailed(true)` before `load`; `load` never resets it. Path in the issue was wrong. |
| D. README 「未リリース」 | open | `README.md:3` unchanged; `docs/manual/tokyo-suburban/implementation-status.md:3` has the same stale text. |
| E. Game-length numbers | partly done | Item-era baseline exists in the research doc (2026-11-26) and v0.21.0 release notes; DESIGN.md still carries pre-item numbers as "current". |
| F. Green loop placeholder | open | `TitleMapPlaceholder` (light-green SVG loop + 15 station circles); 3 states use it, many tests assert it. |

---

## A. Analytics: add privacy-safe progress events

**Status: open.**

### Evidence

- Event type is a closed union of three names: `src/features/analytics/analytics.ts:6`
  `type EventName = "game_start" | "game_clear" | "result_share";`
- Whitelist mechanism: `EVENT_KEYS` (allowed param keys per event,
  `analytics.ts:26-30`), `EVENT_VALUES` (enumerated string values per key,
  `analytics.ts:31-35`), `safeParams()` (`analytics.ts:37-47`) rejects the whole
  event if any key is unknown, an enumerated value is outside its list, or
  `turns`/`moves`/`transfers` are not non-negative integers. Numeric-key
  validation is hard-coded by key name (`analytics.ts:43-44`). Missing keys are
  not rejected (no "required" check).
- `trackException(description, fatal)` (`analytics.ts:119-123`) sends
  `exception` with a free string truncated to 100 chars; it is not whitelisted.
  Call sites: `src/app/EditionApp.tsx:53` (`data_load_<file>`),
  `src/features/map/RailwayMap.tsx:372` (`map_style_or_tile_failure`), and global
  `error` / `unhandledrejection` listeners (`analytics.ts:104-111`, error name only).
- Gating (DESIGN.md D3, `.claude/docs/DESIGN.md:220`): enabled only when
  `import.meta.env.PROD` and `VITE_GA_MEASUREMENT_ID` matches `^G-[A-Z0-9]{4,}$`
  (`analytics.ts:3,52,146-152`); opt-out key in localStorage
  (`analytics.ts:1,57-65,124-134`) toggled from the credits screen
  (`src/features/game/components/TitleScreen.tsx:118,172-179`);
  `allow_google_signals: false`, `allow_ad_personalization_signals: false`,
  `page_location` strips the query (`analytics.ts:91-95`).
- Current event emitters:
  - `game_start {mode: new|resume}`: `src/features/game/useGameApp.ts:155-162`.
    So "resume" is already counted, but without any progress bucket.
  - `game_clear {turns, moves, transfers}` (raw integers, not bucketed):
    `src/app/GameApp.tsx:676-682`, deduplicated per `session.sessionId` via
    `reportedClear` ref — the natural pattern for a once-per-session
    `game_progress` threshold emitter.
  - `result_share {method, outcome}`: `ClearScreen.tsx:295,303`,
    `useClearImageShare.ts:70,80,91,97`.
- Where the data lives:
  - Turn: `GameState.turn` (`src/types/network.ts:160`).
  - Segments: `GameState.completedSegmentIds` (`network.ts:161`); the target set
    is `requiredIds` (`GameApp.tsx:218-221`); the progress view is
    `presentationGame = sessionProgress(session)` (`GameApp.tsx:338`).
  - Existing segment-threshold logic to reuse for `segments_bucket`:
    `PROGRESS_THRESHOLDS = [10, 20, 25, 29, 30]` and `deriveProgressCrossings()`
    (`src/features/game/progressMilestones.ts:1-40`), used by toasts/announcements.
  - Resume: `useGameApp.ts:159-162` (`resume(game)` callback has the saved game,
    so turn/segments are available at that point).
  - Settings: `GameSettings {speedId, follow, presentationLevel}`
    (`src/features/game/gameSettings.ts:5-15`); speeds
    `slow|normal|fast|very-fast` (`src/features/game/gameConfig.ts:62-71`);
    persisted under `yamanote-line-sugoroku:settings:v1`
    (`src/features/game/store/settings.ts:9`); read in GameApp through
    `useGameSettings(storage)` (`GameApp.tsx:203`).
  - **The おまかせ auto-roll mode no longer exists**: removed in Issue #113
    (commit `2d36dc3`, DESIGN.md:296). `tests/unit/game-settings.test.ts:151-164`
    and `tests/unit/game-hud.test.ts:235` assert it is gone. The issue's
    "auto-roll on/off" snapshot field is therefore obsolete; the candidates are
    `speedId`, `follow`, `presentationLevel`.
- Privacy policy: `public/privacy.html:21` describes in prose (no event names)
  「ゲームの開始・クリア・共有・画像保存・エラーの件数」 and what is not sent;
  `public/privacy.html:35` 「制定日: 2026-10-21」 (no 改定日 line yet).
  Japanese manual mirror: `docs/manual/public-launch/analytics-and-credits.md:5`.
- No exit/abandon signal exists today (no `pagehide`/`visibilitychange` sender;
  only `useToastQueue.ts:42` and `clearReplayStore.ts:292` listen for visibility).

### Affected files

`src/features/analytics/analytics.ts` (165 lines), `src/app/GameApp.tsx`
(843 lines, already over the 800-line cap), `src/features/game/useGameApp.ts`
(192), possibly `src/features/game/useGameSettings.ts`, `public/privacy.html`,
`docs/manual/public-launch/analytics-and-credits.md`,
`tests/unit/analytics.test.ts` (110), `tests/unit/launch-metadata.test.ts`,
DESIGN.md (new decision row superseding/extending D3 row at :220).

### Existing patterns / tests

- `tests/unit/analytics.test.ts:42-109`: injectable `createAnalytics(config)` with
  fake storage; asserts on `window.dataLayer` `arguments` entries via `queued()`;
  cases for gating, opt-out, allowed keys/values, rejection of extra attributes
  (seed, route, history, text, url, image). New events should follow the same
  "allowed values + rejects extras" pair of tests.
- `tests/unit/launch-metadata.test.ts:179-191` asserts privacy.html content,
  including the exact substring 「共有・画像保存・エラーの件数」 (line 191) — the
  wording change must update this test, not weaken it.
- `tests/unit/game-app-turn-moments.test.ts`, `map-flash.test.ts`,
  `result-share.test.ts`, `tests/e2e/clear-image-share.spec.ts` mock/observe
  `trackEvent`; adding emitters in GameApp may change call counts there.

### Open questions for the user

1. Which events exactly: `game_progress` at turn buckets (10/25/50/100/150?) and/or
   segment buckets (reuse 10/20/25/29?), `game_resume` (or extend `game_start
   {mode: resume}` with `segments_bucket`), a settings snapshot (now only
   speed / follow / presentation level, since auto-roll was removed).
2. When the settings snapshot is sent: at game start, at clear, or on change.
3. Should the issue's `game_progress` carry both `turn_bucket` and
   `segments_bucket` in one event, or one event per threshold crossed?
4. Is GA4 actually configured in production (`VITE_GA_MEASUREMENT_ID` on
   Vercel)? New params also need GA4 custom-dimension registration to appear in
   reports — an operational step outside the repo.
5. Privacy page: add a 改定日 line? Keep prose style (no event names)?

---

## B. Loading: slow-load notice, timeout, retry

**Status: open.** Nothing from the proposal is implemented.

### Evidence

- Loader: `src/data/loaders.ts:49-53` `defaultJsonFetcher` = bare `fetch(url)`,
  no `AbortSignal`, no timeout; `loadFile` (`:55-68`) converts throw/invalid shape
  into `{ok:false, file, reason}`; `loadRailwayData` (`:71-100`) awaits all five
  with `Promise.all` (each is individually caught, so one failure does not reject
  the others, but **one hanging request blocks the whole result forever**).
  Post-check rejects manifest on bad `uiPresentation` references (`:83-97`).
- Only fetch call site in src: `loaders.ts:50`. Only `loadRailwayData` caller:
  `src/app/EditionApp.tsx:39` inside `useEffect([edition])` with a `cancelled`
  flag (`:34-45`). No retry counter, no re-run trigger. `App.tsx:28-35` keys
  `EditionApp` by `edition.id`, so a remount would restart loading — a possible
  retry seam.
- Loading UI: `EditionApp.tsx:76-96` renders `TitleScreen loading` (+
  `TitleMapPlaceholder` when single-edition). `TitleScreen.tsx:268`
  `<p className="title-screen__loading" role="status">読み込み中…</p>`; start
  buttons are not rendered while loading (`:286-305`). Issue's
  `EditionApp.tsx:64` reference is now this pair.
- Required-data failure: `networkFromData` requires stations, services, segments
  **and manifest** (`src/features/game/networkFromData.ts:23-24`); geometry is
  optional, but if it loads it is cross-validated against the network
  (`:37-50`) and a mismatch fails the whole network ("路線データが不正です", `:86`).
  `EditionApp.tsx:98-117` shows `TitleScreen unavailableReason` + map + banner.
  `TitleScreen.tsx:276-280` 「ゲームを開始できません: …」 (`role="alert"`) and
  `:297-304` 「はじめから」 `disabled={!network}`. No retry button.
  `src/app/DataErrorBanner.tsx:7-16` lists failed files (`role="status"`), also no
  retry. Issue's `TitleScreen.tsx:220-224, 240-247` references moved to these lines.
- Edition structure: `src/features/editions/registry.ts:13-33` has exactly one
  edition (`tokyo-suburban`, `dataBaseUrl = BASE_URL + "data/"`). Single-edition
  is the live path; the multi-edition branch (`editions.length > 1`) exists only
  for tests/fixtures.
- Data sizes (`public/data/`, raw / gzip -9; Vercel serves brotli, likely smaller):

  | File | Raw | gzip |
  |------|----:|-----:|
  | segments.geojson | 1,288,259 | 265,544 |
  | segments.json | 743,811 | 60,051 |
  | services.json | 305,534 | 46,268 |
  | stations.json | 191,775 | 35,911 |
  | manifest.json | 47,976 | 6,438 |

  Total ≈ 2.58 MB raw / ≈ 414 KB gzip. Plus the ~1.4 MB main JS chunk noted in
  `README.md:7`. `vercel.json` sets long cache only for `/assets/*`; `/data/*`
  uses Vercel defaults. `index.html:47` preconnects only the tile host; no data
  preload.

### Affected files

`src/data/loaders.ts` (109), `src/app/EditionApp.tsx` (129),
`src/features/game/components/TitleScreen.tsx` (315),
`src/app/DataErrorBanner.tsx` (17), `src/styles.css` (3,894; CSS is a single
global file), `src/features/game/networkFromData.ts` (only if deferred start is
taken), tests listed below.

### Existing patterns / tests

- `tests/unit/loaders.test.ts:36-133`: injected `JsonFetcher`, missing/invalid
  file cases — a timeout can be tested by injecting a never-resolving fetcher
  with fake timers.
- `tests/unit/edition-title-states.test.ts:8-147`: mounts `EditionApp` with
  stubbed `fetch` and a `deferred()` gate on stations.json; RailwayMap is mocked.
  Natural home for 3 s / 20 s state tests.
- E2E gating pattern: `tests/e2e/rules-guide.spec.ts:100-160` holds
  `**/data/stations.json` on a promise gate; `tests/e2e/title-map.spec.ts:61-76`
  fails stations with 500 (`@layout`); `tests/e2e/map-failure.spec.ts:24-38`
  invalid data. `tests/e2e/fixtures.ts:61-66` serves fixture data via
  `page.route(baseURL + "data/*")` for `dataset: "fixture"`.

### Open questions for the user

1. Thresholds and copy: 3 s → 「大きなデータを読み込んでいます」, 20 s →
   timeout with 「再読み込み」. Is 「再読み込み」 a full page reload or an
   in-app re-fetch (keeps state, testable without navigation)?
2. On timeout, abort the pending requests (AbortController) or let them finish
   in the background and use whichever wins?
3. Retry on the required-data failure title: same button as the timeout, placed
   in the title card next to 「ゲームを開始できません」, and/or in
   `DataErrorBanner` (which also shows for optional geometry failure while
   playable)?
4. Deferred start (issue says "後回しでよい"): out of scope for this round? Note
   manifest is currently *required* (dataVersion for saves), so only geometry
   could be deferred, and deferring it changes the geometry/network
   cross-validation in `networkFromData.ts:37-50`.
5. Should slow loads / timeouts be reported via `trackException` (e.g.
   `data_load_timeout`) — ties into item A and the privacy wording.

---

## C. Map failure overlay may never clear after a later successful load

**Status: open — the bug is still present in the code (not yet reproduced in a
browser).** The issue's path `src/features/map/components/RailwayMap.tsx` was
never correct; the file has always been `src/features/map/RailwayMap.tsx`
(771 lines). Only `TitleMapPlaceholder` lives in `components/`.

### Evidence

- `RailwayMap.tsx:236` `const [styleFailed, setStyleFailed] = useState(false);`
- `RailwayMap.tsx:350-352` comment: fatal until the basemap has rendered
  completely once (`load`).
- `RailwayMap.tsx:368-374`:
  `map.on("error", ...) { if (!basemapLoaded && isBasemapError(event)) { ...; setStyleFailed(true); trackException(...) } }`
- `RailwayMap.tsx:375-380`: `map.once("load", ...)` sets `basemapLoaded`/`sawLoad`
  and schedules the painted state, but **does not call `setStyleFailed(false)`**.
- Only reset: `retry()` at `RailwayMap.tsx:696-700` (user presses 再試行, which
  also recreates the map).
- Consequences while `styleFailed` stays true over a working map:
  `.map-error[role=alert]` 「地図の読み込みに失敗しました。」+ 再試行 stays
  (`:761-768`); navigation controls stay hidden in game mode (`:702`); on the
  title, `showTitlePlaceholder` stays true (`:703`), so the green loop (item F)
  also stays over the painted map; coach target goes to the error box
  (`:258-261`); focus may jump to 再試行 (`:712-725`).
- `isBasemapError` (`src/features/map/mapConfig.ts:43-47`) treats every error
  without a railway `sourceId` as basemap, including single tile errors.
- `tests/e2e/map-failure.spec.ts:90-91` notes MapLibre does not repaint after a
  network tile error, so *all* tiles failing means `load` never fires (the
  existing test). With only one tile failing, other tile loads and the railway
  GeoJSON sources should still drive renders, so `load` plausibly fires — the
  exact scenario of the bug. A deterministic repro is easiest in the unit harness.

### Affected files

`src/features/map/RailwayMap.tsx` (771, near the 800 cap — keep the fix small),
`tests/unit/title-map-mode.test.ts` (741), `tests/e2e/map-failure.spec.ts` or
`tests/e2e/title-map.spec.ts`, possibly `tests/e2e/support/mapStub.ts` (118).

### Existing patterns / tests

- Unit: `tests/unit/helpers/railwayMapHarness.ts` provides a `MapDouble` with
  `emit(event, payload)` (`:68,237`); `title-map-mode.test.ts:388-416,573-588`
  already emit `error {sourceId: "basemap"}` and assert `.map-error` / placeholder.
  A test "error then load clears the overlay" is a 10-line addition there.
- E2E: `installMapStub` (`tests/e2e/support/mapStub.ts:103-118`) installs
  **context-level** routes (needed because MapLibre fetches tiles from Web
  Workers, which `page.route` does not see); switches are only all-or-nothing
  `failStyle` / `failTiles` (`:58-63,73,78`) with request counters
  (`counts.tiles`). Failing exactly one tile needs either a new
  `failNextTiles: number` (or predicate) field in `MapStub`, or a
  `context.route(`${MAP_HOST}/e2e-tiles/**`)` registered after the stub (later
  routes take precedence) with a counter — mirroring the style-gate pattern in
  `tests/e2e/title-map.spec.ts:149-198` (which uses `page.route` for the style
  request, fine because the style is fetched from the main thread).
- Existing related E2E: `map-failure.spec.ts:40-82` (style failure + retry),
  `:84-114` (all tiles fail before load), `:116-` (tiles fail after load, `@layout`).

### Open questions for the user

1. Fix semantics: on a successful `load` after an early basemap error, silently
   clear the error (and placeholder)? Or only when the error was a tile error,
   keeping a style-JSON failure fatal (a failed style can never `load`, so in
   practice the distinction may be moot)?
2. Accept a unit-test repro as the regression test, with the E2E single-tile
   test as an extra (E2E may be flaky across Chromium/Firefox/WebKit timing)?

---

## D. README 「未リリース」

**Status: open.**

### Evidence

- `README.md:3` unchanged: 「`feature/item-system` の現行ルールはアイテムありの
  **東京近郊版** です（未リリース）。…」 Items shipped in v0.10.0-v0.12.0 and
  the current ruleset is `tokyo-suburban-items-2` (`src/features/game/gameConfig.ts:46`).
  The rest of the line still describes the current rules correctly except the
  roll-adjust tickets (±1/±2/±3 since v0.21.0 are not mentioned; fine at
  README level).
- Same stale wording elsewhere: `docs/manual/tokyo-suburban/implementation-status.md:3`
  「`feature/item-system` ではアイテムありのルールを唯一のプレイルールとして実装
  しています。未リリースです。」
- Possibly stale too: `README.md:7` says the load/count records are 「従来ルール
  での検証記録」 (121 passed E2E, 2 workers); the suite has grown since.
  `README.md:5` bundle counts (1,586 / 135 / 3,988; 15 operators / 134 groups)
  match DESIGN.md:25 and the current bundle.

### Affected files

`README.md`, `docs/manual/tokyo-suburban/implementation-status.md`.

### Open questions for the user

1. Also refresh `README.md:7` (E2E counts / workers record) and the
   tokyo-suburban implementation-status page, or only line 3?

---

## E. Game-length numbers (post-item baseline)

**Status: partly done.** The measurement exists; the design memo and some manual
pages were never updated.

### Evidence

- Done: `.claude/docs/research/item-system-simulation.md:872-896` "Issue #61
  roll-range baseline (2026-11-26)": product `tokyo-suburban-items-2`, 5,000
  seeds `s1m-20261012-*` — greedy 65 / 144 / 245, random 109 / 234 / 374
  (median / p90 / p99), legacy items-1 65/143/241 and 113/234/373. Also Round 4
  (production engine, `:677-747`). Published in
  `docs/manual/public-launch/release-notes-0.21.0.md:34`. No gameplay/rules change
  since `a0e32c5` (`git log --since=2026-11-26` on engine/gameConfig/public/data
  is only that commit), so the baseline is current.
- Stale in DESIGN.md:
  - `.claude/docs/DESIGN.md:25` — the "Current edition" paragraph still says
    "S7 ... not yet released", ruleset `tokyo-suburban-1`, save v3, and
    "median 55 / p90 146 / p99 261" (classic, pre-item). Current product is
    items-2 / save v5.
  - `DESIGN.md:209` (D2 decision, 55/146/261) and `:223` (A6, round-2 67/157/285)
    are historical decision rows — correct as history, no edit needed.
  - DESIGN.md has no row/paragraph with the items-2 product baseline
    (`:317` #61 PR2 row has no numbers).
- Manual pages: `docs/manual/public-launch/release-notes-0.10.0.md:45`
  (「中央値で約65ターン」, still true); `docs/manual/development-roadmap/proposal.md:16,136`
  quote pre-item numbers (61; 61/148/258) as history of the proposal;
  `docs/manual/jr-east-capital-region/implementation-status.md:29` is a retired
  edition. `docs/manual/tokyo-suburban/rules.md` and `implementation-status.md`
  have no game-length numbers.
- How `npm run sim` works: `package.json` `"sim": "vitest run --config
  vitest.simulation.config.ts"`; config includes `tests/simulation/**/*.test.ts`,
  node env, no file parallelism (`vitest.simulation.config.ts`). Product run:
  `ITEM_ENGINE_SIM=1 ITEM_ENGINE_GAMES=5000 npm run sim -- tests/simulation/item-engine`
  (research doc `:877-878`). Raw outputs go to git-ignored `.claude/logs/item-engine/`.

### Affected files

`.claude/docs/DESIGN.md` (paragraph at :25, via the `design-tracker` workflow),
optionally `docs/manual/tokyo-suburban/implementation-status.md`.

### Open questions for the user

1. Is a re-run needed at all, or is the 2026-11-26 baseline (65/144/245 greedy,
   109/234/374 random) accepted as "the post-item numbers" and only DESIGN.md:25
   updated?
2. Which number is "the" game length to quote — greedy (skilled) or random
   (careless) policy, or both?

---

## F. Remove the green circle shown while the map loads

**Status: open.** The "green circle" is the title SVG loop placeholder.

### What it is

- Component: `src/features/map/components/TitleMapPlaceholder.tsx:3-36` — a
  `div.title-map-placeholder[aria-hidden]` with an SVG closed loop path and 15
  station `<circle>`s. Introduced in `0ec3cbd` (#68 step 12A).
- CSS: `src/styles.css:620-659` — fixed full-viewport, `z-index: 1`, centred,
  diameter `min(90vw, 90vh, 720px)` (phone `min(200vw, 110vh, 620px)`), opacity
  0.72, track stroke `#c9e5ca` (light green, 8 px), stations fill `#e5f1df`
  stroke `#718f72` (green).
- Design decision: `.claude/docs/DESIGN.md:289` ("...with an SVG loop
  placeholder until the map has painted", user 2026-11-17). Removing it needs a
  superseding DESIGN row.

### Where it renders (three states)

1. Single-edition data loading (before `RailwayMap` is mounted at all):
   `src/app/EditionApp.tsx:8,92-95`.
2. Title mode until the map has painted, or while `styleFailed`, or WebGL2
   unsupported: `src/features/map/RailwayMap.tsx:73,703,751`
   (`showTitlePlaceholder = mode === "title" && (paintedAttempt !== attempt || styleFailed || unsupported)`).
3. Therefore it also serves as the decorative background on the map-failure and
   no-WebGL2 title (asserted by `tests/e2e/title-map.spec.ts:61-76`, test name
   "network failure keeps decorative title and disabled play").

### What shows instead if removed

- The page has no background colour (`src/styles.css:1-10` sets only margin/height;
  `index.html` has none), and `.title-screen` paints `rgb(0 0 0 / 35%)` over
  everything (`styles.css:1608-1618`). So during loading and before first paint
  the title card would sit on a plain grey (dimmed white) backdrop; after paint
  the real map appears as today. Under map failure / no WebGL2 the title would
  also be on plain grey.

### Tests that reference it

- Unit: `tests/unit/edition-title-states.test.ts:13,98,108,147` (mocked RailwayMap
  even renders a fake `.title-map-placeholder`), `tests/unit/title-map-mode.test.ts:455-592`
  (paint-gating, failure-only-in-title, unsupported-only-in-title).
- E2E: `tests/e2e/rules-guide.spec.ts:115,127,157`,
  `tests/e2e/title-map.spec.ts:70,95,149-198` (the whole "title placeholder
  survives delayed paint and failure" `@layout` test, with screenshots
  `rgts-12a-*`).
- Interaction with C: today a stuck `styleFailed` also keeps the green loop on
  top of a working title map; removing the placeholder removes that symptom but
  not the error box.

### Open questions for the user

1. Remove it everywhere (loading, pre-paint, map failure, no WebGL2), or only
   while loading / before paint and keep a decorative fallback on failure?
2. Replacement: nothing (plain dimmed background), a neutral background colour
   (e.g. the stub/basemap land colour), or a non-map loading indicator?
3. Delete the component and CSS, and rewrite (not just delete) the tests into
   "no placeholder is shown" assertions?

---

## Conventions

- Rules: `.claude/rules/coding-principles.md` (early return, type hints, no magic
  numbers — thresholds like 3 s / 20 s / turn buckets go in named constants,
  e.g. alongside `PROGRESS_THRESHOLDS`; immutability; 200-400 lines target,
  800 max) and `.claude/rules/testing.md` (AAA, happy/boundary/error cases,
  mocks for external deps, fast unit tests). The repo is TypeScript/React; the
  Python uv/ruff rules apply only to `scripts/` / data pipeline.
- Test layout: Vitest unit tests in `tests/unit/*.test.ts` (jsdom via
  `// @vitest-environment jsdom`, helpers in `tests/unit/helpers/`, fixtures in
  `tests/unit/fixtures/`); simulations in `tests/simulation/**` (`npm run sim`);
  Playwright in `tests/e2e/*.spec.ts` with fixtures in `tests/e2e/fixtures.ts`
  (`dataset: "fixture" | "real"`, `mapStub`, `railwayBundle`) and helpers in
  `tests/e2e/support/` (`app.ts`, `mapStub.ts`). Test names are descriptive
  sentences (`it("rejects unknown result_share values, ...")`), not
  `test_x_y_z`.
- E2E tags: `{ tag: "@layout" }` (105 uses) — the `phone-chromium` project runs
  only `@layout` (`playwright.config.ts:76-80`); projects desktop-chromium,
  phone-chromium, desktop-firefox, desktop-webkit (CI-only). Feature-branch
  pushes run Chromium only; PRs run the full matrix (project memory).
- Commands: `npm run typecheck`, `npm test` (vitest), `npm run build`,
  `npm run test:e2e`, `npm run sim`.
- File size vs the 800-line cap for affected files:

  | File | Lines | Note |
  |------|------:|------|
  | `src/app/GameApp.tsx` | 843 | already over; new analytics emitters should go in a hook/module, not inline |
  | `src/features/game/components/GamePanel.tsx` | 843 | over (only if settings UI touched) |
  | `src/features/map/RailwayMap.tsx` | 771 | near cap; C fix must be minimal |
  | `tests/unit/title-map-mode.test.ts` | 741 | near cap |
  | `tests/e2e/title-map.spec.ts` | ~200 | fine |
  | `src/features/game/components/TitleScreen.tsx` | 315 | fine |
  | `src/features/analytics/analytics.ts` | 165 | fine |
  | `src/app/EditionApp.tsx` | 129 | fine |
  | `src/data/loaders.ts` | 109 | fine |
  | `src/styles.css` | 3,894 | single global stylesheet (existing exception) |
- UI copy is Japanese; code/comments English. DESIGN.md rows record user
  decisions with date; superseding rows reference the row they replace.
