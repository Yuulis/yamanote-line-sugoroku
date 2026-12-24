# Codebase scan: v1 visual redesign (#166 #167 #168 #181 #182)

Scanned 2026-12-23 on `feature/v1-launch-decisions` (develop `93f090e` + 3 commits).
Approved boards: `.claude/logs/design/v1/{F,R}*.dc.html` (exact px and colours, new
icon SVG in `F15-icons`), PNG in `.claude/logs/screenshots/v1-design/`. Both are
local and gitignored; the canvas is the shared source.

## Styles
- One stylesheet, `src/styles.css` (4128 lines). Panel rules at `:769` (desktop),
  `:2654` (phone portrait), `:3167` (short landscape), `:3443` (narrow landscape).
  Title `:1601`, delete button `:1643`, toast `:107`, hint `:177`, arrival `:538`,
  item card `:2218`, rules dialog `:3944`.
- Breakpoints are duplicated in `src/features/map/mapConfig.ts:8-20`
  (`PHONE_PORTRAIT`, `NARROW_LANDSCAPE`, `SHORT_SIDE_PANEL`).
- Desktop panel is bottom-left with a fixed height (`calc(100% - 120px)`) so the
  dice never move. Phone panel is `min(312px, 45%)`;
  `PHONE_PANEL_MAX_HEIGHT_SHARE = 0.45` mirrors it.

## HUD
- `GameHud.tsx` (162 lines): `<dl class="game-panel__stats">` with `data-stat`
  spans (station, ride, direction, turn, progress, roll-compact, proximity,
  goal-guidance). `rideTargetRef` / `directionTargetRef` are lottery-flight
  targets; `coachDiceTargetRef` / `coachProgressTargetRef` are spotlight targets.
- `GamePanel.tsx` (843 lines) composes HUD, `InventoryPanel`, staged summary,
  `TurnLogDrawer`, `GameMenu`, `PhoneGameMenu`, `TurnResultCard` / `Pill`. It
  scrolls `panelRef` itself in the log-reveal effect; `TurnLogDrawer.tsx:31` does
  the same through `closest(".game-panel")`.
- `nextStationId(network, serviceId, stationId, direction)` is pure and already
  used for the 「乗車中の次の駅」 list; the rail can reuse it in both directions.
- `targetProximity.ts` returns `hops`, `trend`, and `text` (with the words).
- `lineBadge.ts` returns `color` and a contrast-safe `textColor`. All 134 groups
  have a colour in `manifest.json` `uiPresentation.lineGroups`.

## Text extremes (real data)
- 11 of 134 service names exceed 246px at 16px; the parenthesised part moves to
  the strip's second row. 10 of 135 services collide on the one-row phone strip.
- 59 of 1586 station names exceed 216px at 32px; the longest is
  「御徒町・上野広小路・仲御徒町・上野御徒町」 (20 characters).

## Map and overlays that measure the panel
- `.game-panel` rect is read by `railwayMapCamera.ts:53-112,279,335`,
  `RailwayMap.tsx:373,759`, `TurnMomentHost.tsx:61`, `FirstPlayHint.tsx:40`,
  `ItemCard.tsx:15`, `useTurnResultPillLayout`.
- The title fit is symmetric: `fitTitleService` (`railwayMapCamera.ts:321`) with
  `titleFitPadding` (`camera.ts:40`). `adjustmentPreviewPadding` already solves
  the largest free rectangle around obstructions.

## Title, rules, credits
- `TitleScreen.tsx` (331 lines) holds title / credits / rules views and the save
  states none / unavailable / invalid / valid / completed, loading, slow-loading,
  load error, notice. Copy comes from `editions/registry.ts` `ruleParagraphs`.
- `RulesGuide.tsx` is shared by the title view and `RulesDialog.tsx`; it already
  has a section nav (hidden on phones).

## Tests bound to the current layout
- E2E: `hud-layout`, `text-wrapping`, `turn-result-card`, `ui-pop`,
  `ui-pop-turn-moments`, `hud-progress-feedback`, `accessibility`, `save-status`,
  `save-errors`, `first-play-coach`, `first-play-hints`, `title-map`,
  `title-save-ux`, `rules-guide`, `layout`, `items`; helpers
  `tests/e2e/support/{app,layout}.ts` (`PHONE_PANEL_MAX_HEIGHT_PX = 312`).
- Unit: `game-hud`, `hud-progress-components`, `item-controls`, `item-icon`,
  `item-card`, `resume-presentation`, `turn-moment-components`,
  `phone-game-menu`, `edition-registry`, camera tests.
- Assertions that contradict the approved design and must be re-specified:
  equal-width 56px action buttons with visible 「演出をスキップ」; transparent,
  underlined delete button; `.title-screen__resume` with exactly two buttons;
  symmetric title loop; the title sentences; the 312px phone panel; the visible
  words 「（近づく）」「（遠ざかる）」.

## Conventions
- Pure models next to the component (`turnResultCard.ts`, `lineBadge.ts`) with
  Vitest tests; components stay presentational. `PhraseText` controls wrapping.
- `@layout` marks tests that depend on viewport; the phone project runs only those.
