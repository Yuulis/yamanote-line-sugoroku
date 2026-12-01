## Feature Brief: phone layout and map follow (issue #71)

Date: 2026-11-30. Base: `develop` @ 98255b5 (v0.23.0). MODE=existing.
Codebase scan (authoritative file:line refs, measurements, test impact):
`.claude/docs/research/feature-phone-layout-and-map-follow-codebase.md`.
Issue: GitHub #71 「スマホのレイアウト・地図操作」 (body + 4 owner comments: #66 hand-off,
short-landscape slot clipping, 568x320 findings, PC popup width).

### Current State
- Architecture: React 19 + MapLibre GL 6 single-page game. Three CSS layouts in
  `src/styles.css` (3,857 lines): phone portrait strip `(max-width: 600px)`, short landscape
  `(min-width: 601px) and (max-height: 500px)` (2-column side panel), desktop default. TS mirrors:
  `PHONE_MEDIA_QUERY` / `isPhoneWidth()` (`src/features/map/mapConfig.ts:12-15`),
  `GamePanel.tsx:181-185` `phoneMediaQuery()` (PhoneGameMenu vs log+menu),
  `COMPACT_VIEWPORT_QUERY` / `usesBottomPanelCameraPadding()` (`railwayMapCamera.ts:262, 310-316`),
  `resultImageShareActions.ts:9`.
- Follow state: `useGameSettings` (`src/features/game/useGameSettings.ts`) owns persisted
  `preferences.follow` (`yamanote-line-sugoroku:settings:v1`) plus transient `followStopped`;
  `toggleFollow` (persists), `stopFollowing` (transient), adjustment-preview snapshot/restore.
  `GameApp.tsx:407-418` builds `MapFollow` (`enabled: follow && game && game.turn > 0`,
  `onUserCameraMove: stopFollowing`). `RailwayMap.tsx` owns gestures (`userMovedRef`), follow
  effects (:668-696) and the `.map-overview` 全体 / 目標路線 buttons (:731-746), which stop follow.
- Phone panel: bottom-anchored, fixed `height: 45%` (`styles.css:2540-2566`), content top-aligned
  (252px HUD budget + 44px メニュー trigger) leaving ~84px dead space at 390x844. Inventory always
  renders 3 slots (`InventoryPanel.tsx:222-245`); stats grid rows 18/34/34/18 with the 出目 cell
  hidden by #66 (row 3 cols 3-4 visibly empty when `proximity === null`).
- Discard: `DiscardChoice.tsx` mandatory native modal, 4 `ItemCard`s each with an immediate
  「このアイテムを捨てる」 action; `ItemCard` already supports `selected` and `isNew`.
- Landscape/PC: 568x320 matches the phone strip (144px panel needs 296px → dice cut off, panel
  scrolls, `.map-overview` overlaps panel by 80px); short-landscape slots are 48px so labels clip
  (8 of 14px visible); lottery card scales to 0.566 at 568x320 / 0.77 at 640x360; all item dialogs
  share `.dialog { width: min(380px, …) }` (route dialog 380px at 1280x800).
- Relevant files: `src/app/GameApp.tsx` (835 lines, over 800 — must not grow),
  `src/features/game/components/GamePanel.tsx` (843 — must not grow),
  `src/features/map/RailwayMap.tsx` (770, ≤ 800 gate), `src/features/map/railwayMapCamera.ts`,
  `src/features/map/mapConfig.ts`, `src/features/game/useGameSettings.ts`,
  `src/features/game/components/{GameHud,InventoryPanel,DiscardChoice,ItemCard,ItemUseDialog,
  TurnMomentHost,LotteryReveal,PhoneGameMenu,GameMenu}.tsx`, `src/styles.css`,
  `tests/e2e/support/app.ts` (shared `rollOnce` discard helper :264-269).
- Patterns: CSS-first layout with TS media-query mirrors; obstacles measured from the DOM
  (`PREVIEW_LAYOUT_SELECTORS`, `PREVIEW_OBSTRUCTION_SELECTORS`, `TurnMomentHost` control
  clearance, `FirstPlayHint` obstacle list); camera padding measured from the panel
  (`phonePanelBottomPadding`) with `useCameraLayoutObserver`; reveal-gated `turnDisplay`
  publication; settings via injected `StorageLike`; phone E2E tagged `@layout`
  (`phone-chromium` project, Pixel 7 412x839); WebKit only in CI.

### Feature Goal
On phones the map gets more visible space and the dice button never moves or clips; after
touching the map the player can return to their position in one tap; discarding an item needs a
deliberate select-then-confirm; landscape phones and PC dialogs stop clipping or cramping content.

### Scope
- Include:
  - 1. 現在地 button beside 全体 / 目標路線 in `.map-overview`, desktop and phone. Press =
    recenter on the player AND resume follow, including the persisted setting
    (`preferences.follow` back to ON, `followStopped` cleared). Recenters even at turn 0 and
    during the roll-adjustment preview (lead default). Menu 追尾 toggle kept unchanged.
  - 2. Phone portrait panel: FIXED height (dice stays still, keeps the DESIGN.md dice-stability
    decision) but smaller: remove the ~84px dead space; empty inventory collapses to one line
    「持ち物 0/3」 and expands on first pickup (pickup flight to `slots[inventory.length]` keeps
    working); trim phone HUD items; reclaim the empty 出目 stats slot so stats use fewer rows.
  - 3. Discard dialog: select a card, then one confirm button 「○○を捨てる」; nothing
    preselected, confirm disabled until a selection; Escape still blocked; update the shared E2E
    helper `rollOnce` and the discard-driving specs.
  - 4. Landscape/PC: narrow landscape phones (e.g. 568x320, width ≤ 600 and landscape/short)
    use the LANDSCAPE side-panel layout (fixes cut-off dice, 80px overview/panel overlap); fix
    48px short-landscape slot label clipping (667x375, 640x360); readable lottery reveal card at
    low heights (Codex designs the approach; a 3rd overview button must also fit); on PC widen
    choice dialogs (route / direction / item choice) to a device-appropriate width while yes/no
    `ConfirmDialog` stays 380px; update `text-wrapping.spec.ts:617` accordingly.
- Exclude: game engine, RNG, rules, save format (`SAVE_VERSION`), settings key/format, public
  data, `dataVersion`; a 追尾OFF indicator; removing the menu 追尾 toggle; a draggable
  two-state bottom sheet; preselecting / emphasising the new item in discard; #62 roll-adjust HUD
  overlap (separate issue); desktop HUD redesign.

### Complexity Classification (from Codex)
- Classification: COMPLEX (Codex Sol low, `.claude/logs/codex/20261130T031231Z-plmf-scope-arch.md`)
- Estimated files: ~20-27 (src ~13, tests and docs the rest)
- Estimated LOC: ~450-750 including tests and design notes
- Implementation route: Codex implements per step + Sol low review, 4 sequential PRs with lead
  verification per step (team-execute not used: the steps share `styles.css` and the layout
  contract, so they cannot run in parallel). Main risks: the CSS/React breakpoint contract,
  camera ownership during the adjustment preview, and the hidden slot-0 flight target.

### Integration Points
- `useGameSettings` → new `resumeFollowing` action → `GameApp` `MapFollow` → `RailwayMap`
  overview button; follow effects and `recentre(..., force)` in `railwayMapCamera.ts`.
- `.map-overview` is a measured obstacle: `PREVIEW_LAYOUT_SELECTORS` /
  `PREVIEW_OBSTRUCTION_SELECTORS` (`railwayMapCamera.ts`), `TurnMomentHost` card placement and
  `MAP_CONTROL_CLEARANCE_PX`, `FirstPlayHint`, `navigationControlsContainFocus`, fixed 84px
  right-column reservations (toast, hint, pill).
- Layout media queries in `styles.css` and their TS mirrors (`isPhone` in `GamePanel`,
  `usesBottomPanelCameraPadding`, attribution position `RailwayMap.tsx:335`,
  `resultImageShareActions.ts`).
- Panel height ↔ camera bottom padding (`phonePanelBottomPadding`), turn-result pill layout,
  `useCameraLayoutObserver` re-pan.
- Inventory collapse ↔ pickup flight targets (`GameApp.tsx:196-206, 517-527`,
  `TurnMomentHost.chooseSettleMotion`), reveal-gated `itemView`.
- Discard UI ↔ `guardedDiscardItem` → `item-discard` dispatch (unchanged) and E2E `rollOnce`.

### Risks
- 252px HUD budget asserted in five E2E specs (`toBe(252)` in three) and DESIGN.md Issue #70
  row: supersede with a new constant and a design-tracker row; keep dice ±1px checks.
- Moving 568x320 to the landscape layout touches every phone-width mirror (PhoneGameMenu vs
  log+menu, pill, toast/hint rules, camera padding): define one shared query constant and
  update mirrors together; re-run `turn-result-card.spec.ts` FOLLOW_VIEWPORTS.
- A third overview button grows a measured obstacle (lottery card, preview fit, hints): verify
  placements at 390x844, 667x375, 640x360, 568x320.
- Collapsed inventory could drop the slot-0 flight target: keep the slot list mounted (or
  target a stable element) and test the first-pickup flight.
- `rollOnce` is used across the suite: change helper and dialog in the same step.
- Persisting follow=ON from 現在地 changes the DESIGN.md 2026-11-08 "manual OFF is per-play only"
  semantics for users with a stored OFF: user-approved (2026-11-30), record in DESIGN.md.
- Widening dialogs breaks `text-wrapping.spec.ts:617` (`rawLineCount > 1` at 1280x800):
  intentional assertion update.
- `GameApp.tsx` / `GamePanel.tsx` already exceed 800 lines: changes must not grow them.

### Success Criteria
- 390x844 phone: panel shorter than today's 379.8px with no dead space below the last row at
  turn 0; dice button viewport Y identical (±1px) across idle, first pickup, 3 items, staged,
  save-warning states; empty inventory shows one 「持ち物 0/3」 line; first pickup flies to slot 0.
- 現在地 visible on desktop and phone; after a pan it recenters and the menu shows 追尾: ON, and
  the stored setting is ON; works at turn 0 and during the adjustment preview.
- Discard: no card preselected, confirm disabled, select → 「<name>を捨てる」 enabled → discards
  that item; Escape still blocked; `rollOnce` passes the full suite.
- 568x320: side-panel layout, dice fully visible, no panel scroll at turn 0, overview column
  does not overlap the panel; 667x375 / 640x360 slot labels not clipped (clientHeight ≥
  scrollHeight); lottery smallest text ≥ ~11px at 568x320 and 640x360.
- 1280x800: route / direction / item-choice dialogs wider than 380px; ConfirmDialog 380px.
- typecheck, vitest, build, targeted desktop E2E, phone `@layout` and full CI matrix green;
  engine, save, settings format and public data unchanged.
