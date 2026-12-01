# Issue #71 — Phone layout, map follow, discard confirm: affected-area codebase scan

MODE=existing. Read-only scan of `develop` @ 98255b5 (2026-11-30). All line numbers are current
(the issue's `GameApp.tsx:270` and `GameMenu.tsx:321-323` are stale; see item 1).

Approved scope (user, 2026-11-30): (1) on-map 現在地 button, no 追尾OFF indicator; (2) phone panel
"collapse + trim whitespace only"; (3) discard = select a card, then one confirm button; (4) landscape/PC
fixes (a) low-landscape slot label clipping, (b) 568x320 overview/panel overlap, (c) 568x320 lottery card
scale, (d) PC popup width.

---

## 0. Cross-cutting layout model (read first)

### Breakpoints (three layouts, all CSS media queries in `src/styles.css`, mirrored in TS)

| Layout | Query | TS mirror |
|---|---|---|
| Phone (portrait strip) | `(max-width: 600px)` | `PHONE_MEDIA_QUERY` `src/features/map/mapConfig.ts:12`, `isPhoneWidth()` :15; `GamePanel.tsx:181-185` `phoneMediaQuery()` → `isPhone` (:338) switches `PhoneGameMenu` vs log+menu; `resultImageShareActions.ts:9` |
| Short landscape | `(min-width: 601px) and (max-height: 500px)` | `COMPACT_VIEWPORT_QUERY = "(max-height: 500px)"` `src/features/map/railwayMapCamera.ts:262`; `usesBottomPanelCameraPadding()` :310-316 |
| Desktop | `(min-width: 601px) and (min-height: 501px)` (only used for one rule, :957) / default | — |

Key consequence: **568x320 (phone held landscape) is width ≤ 600, so it gets the *portrait phone* layout**
(full-width bottom strip, `height: 45%` = 144px), not the short-landscape layout. That is the root of
items 4(b) and 4(c) and an additional finding (dice button cut off, see measurements).

Combined query used for HUD progress hiding: `@media (max-width: 600px), (min-width: 601px) and (max-height: 500px)` `styles.css:1030`.

### Panel geometry rules

- Base/desktop `.game-panel` `styles.css:751-777`: fixed, left 12px, bottom 28px, width 310px,
  **fixed** `height: calc(100% - 120px)` (comment :766-767: fixed height keeps the dice button still).
- Phone `.game-panel` `styles.css:2540-2566`: grid areas `stats / actions / inventory / staged / chips /
  save / disclosures`, rows `repeat(7, max-content)`, `align-content: start`, left/right 8px, bottom 8px,
  **`height: 45%; max-height: 45%`** (:2560-2561). Content is top-aligned, so everything below the
  disclosures is the "~80px empty space".
- Short landscape `.game-panel` `styles.css:2963-2994`: 2-column grid with 12 areas, left column panel
  `width: min(440px, calc(100vw - 192px))`, `height: min(75vh, calc(100% - 16px))`.
- Phone stats grid `styles.css:2597-2700`: rows `18px 34px 34px 18px` (= 104px). Placement
  :2667-2678: row1 現在駅|ターン数, row2 乗車中 (full), row3 進行方向 (col 2) + 出目 (col 3-4, **hidden**
  :2622-2625 by #66) + 山手線まで proximity (col 3/5 row 3, :2680-2699), row4 踏破区間.
  The "empty slot left by hiding 出目" is row 3 cols 3-4, and it is only *visibly* empty when
  `proximity === null` — i.e. while riding the target service or after target completion
  (`src/features/game/targetProximity.ts` `deriveTargetProximity`, `return null` at the
  `ride.serviceId === targetServiceId || targetComplete` and `hops === TARGET_DISTANCE` guards). At turn 0
  (riding 山手線) it is always empty (see `issue71-idle-390x844.png`).
- Phone actions `styles.css:2708-2735`: 56px row + 2px margin. Phone inventory `:2735-2736`: margin 0,
  label line-height 16px + 2px margin; slots 56px (`.item-slot__button, .item-slot--empty` `:1867-1875`).
- Phone HUD "budget" 252px = padding 16 + stats 104 + actions 56 + action margin 2 + inventory 74
  (label 18 + slots 56). DESIGN.md line 258 records this as a user decision (Issue #70): constant height,
  dice stable ±1px, 320x568 panel at 252px within the 45% cap (255.6px).

### Disclosures (log/menu)

- Phone: `PhoneGameMenu` `src/features/game/components/PhoneGameMenu.tsx:24-67`, one 44px
  `.phone-menu__trigger` (メニュー) whose content has ログ/設定 sections; settings section embeds `GameMenu`
  with `embedded` (`GamePanel.tsx:714-735`, :792-795). CSS `styles.css:1348-1361`.
- Desktop / short landscape: separate log trigger + `GameMenu` trigger (`GameMenu.tsx:103-118`).

### Map controls stacking (right edge)

- MapLibre zoom group top-right (10px margin, 2x44px on phone `styles.css:2526-2529`; 29px wide on
  non-phone).
- `.map-overview` `styles.css:2809-2823`: `position: fixed; top: calc(156px + safe-top); right: 10px`,
  `display: grid; gap: 4px`. **No media query adjusts it** — same 156px top on every layout.
- Several layouts reserve an "84px right column" for it: phone toast `styles.css:269-278`, phone
  first-play hint, turn-result pill `--turn-result-pill-overview-inset: 84px` (:2750-2757),
  `MAP_CONTROL_CLEARANCE_PX.right = 84` `TurnMomentHost.tsx:170-172`.
- Elements that *measure* `.map-overview` as an obstacle (a third button changes all of them):
  `railwayMapCamera.ts:27-36` (`PREVIEW_LAYOUT_SELECTORS`, observed for re-layout), :107-116
  (`PREVIEW_OBSTRUCTION_SELECTORS`, roll-adjust preview camera fit), `TurnMomentHost.tsx:425-427`
  (lottery/turn-moment card placement), `FirstPlayHint.tsx:39-44` (hint obstacle list),
  `RailwayMap.tsx:202-208` (`navigationControlsContainFocus`, focus restore on map failure).

---

## 1. 現在地 (recenter) button + follow state

### Current follow data flow

1. `useGameSettings` `src/features/game/useGameSettings.ts`:
   - State: `preferences.follow` (persisted to `yamanote-line-sugoroku:settings:v1`) + transient
     `followStopped` + `adjustmentPreviewFollow` (:6-11).
   - `toggleFollow` :51-58 — persists; `follow = followStopped || !follow`, clears `followStopped`.
   - `stopFollowing` :60-65 — sets transient `followStopped: true` (not persisted, DESIGN.md line 250:
     user decision 2026-11-08 "manual pan OFF is per-play only").
   - `begin/endAdjustmentPreview` :67-86 snapshot/restore follow around the roll-adjust preview.
   - Exposed `settings.follow` = `followStopped ? false : preferences.follow` (:97).
2. `GameApp.tsx:164` destructures `follow, toggleFollow, stopFollowing, …`.
3. `GameApp.tsx:407-418` builds `mapFollow: MapFollow`:
   `enabled: follow && game !== null && game.turn > 0` (turn 0 keeps the overview fit),
   `immediate: reducedMotion || animating`, `onUserCameraMove: stopFollowing`,
   `onAdjustmentPreviewOpen/Close`.
4. `GameApp.tsx:711` passes `follow` to `GamePanel` → `GameMenu` (`GamePanel.tsx:719`);
   `GameApp.tsx:735` `onToggleFollow={toggleFollow}`; `GameApp.tsx:822` `follow={mapFollow}` to RailwayMap.
5. `RailwayMap.tsx`:
   - `MapFollow` interface :90-99.
   - `userMovedRef` :263 (set synchronously by gestures so a queued follow update cannot cancel them).
   - User gesture listeners :450-456 (`USER_CAMERA_EVENTS` `camera.ts:241`: movestart/dragstart/zoomstart…
     filtered by `isUserCameraEvent`) → `userMovedRef = true` → `onUserCameraMoveRef.current()`.
   - Follow effects :668-696: re-enabling follow clears `userMovedRef` (:670-673); recentre effect
     (:674-679) runs when `followEnabled` flips or `position` changes; layout-change recentre (:682-696).
   - Overview buttons :731-746: `全体` / `目標路線` set `userMovedRef`, mark preview override, call
     `onUserCameraMove` (→ stopFollowing), then `fitNetworkOverview` (`railwayMapCamera.ts:266-286`).
6. `recentre(map, position, immediate, force)` `railwayMapCamera.ts:330-340`; bottom padding
   `phonePanelBottomPadding` :301-308 (container bottom − panel top + `NETWORK_FIT_PANEL_GAP`), applied
   only when `usesBottomPanelCameraPadding()` (phone width or height ≤ 500).
7. Menu toggle: `GameMenu.tsx:121-123` (`追尾: ON/OFF`, `aria-pressed`). Rules text mentioning it:
   `src/features/game/rulesGuide.ts:145`.

### What a 現在地 button needs (implementation notes for design)

- Natural place: a third button in the `.map-overview` div `RailwayMap.tsx:731-746`, same styling.
  It needs a new callback in `MapFollow` (e.g. `onRecenterRequest`) because RailwayMap does not own the
  follow preference.
- A new settings action is needed (`useGameSettings`): something like `resumeFollowing` that clears
  `followStopped` and — product decision — either sets `preferences.follow = true` (persisted, revision++)
  or only clears the transient stop. `toggleFollow` cannot be reused (it toggles).
- Flipping `followEnabled` false→true already triggers the recentre (:670-679). **But** three cases do
  not recentre automatically and need an explicit `recentre(..., force=true)`:
  1. follow already enabled (nothing changes) — harmless today because any user move disables follow,
     but `recentre` is skipped when `needsRecentre` is false;
  2. **turn 0** — `enabled` is forced false by `game.turn > 0` (`GameApp.tsx:412`), so the button would
     do nothing at turn 0 unless it recentres directly;
  3. adjustment preview open (`previewOpen`) — recentre is suppressed (:675, :691); the button should
     probably be disabled or just override like 全体 does (`previewCameraOverrideRef`).
- `immediate` should follow reduced motion; the button press itself is not a user gesture event
  (programmatic `easeTo`), so it will not re-trigger `stopFollowing`.
- Analytics: `useGameApp.ts` `settingsParams(analytics.settings)` includes `follow`; a persisted change
  alters `game_start` params.

### Decision: keep the menu toggle?

Facts for the decision:
- The toggle is the only way to set a *persistent* OFF (users who never want auto-follow). If removed,
  `preferences.follow` loses its UI and `settings:v1.follow` becomes dead (stored OFF values would trap
  users unless migrated to ON).
- Removing it changes the short-landscape options row: `.game-panel__options` is
  `grid-template-columns: repeat(5, auto)` (`styles.css:3123-3129`) and tests assert 5 buttons
  (`accessibility.spec.ts:713`, `game-hud.test.ts:385-388`).
- Tests that drive the toggle: `game-settings.spec.ts:7-26`, `accessibility.spec.ts:278,349,470`,
  `capital-region.spec.ts:160`, `items.spec.ts:492`, `layout.spec.ts:111`, `edition-app.test.ts:64-78`,
  `game-app-item-progress.test.ts:105-128`, `game-hud.test.ts:386`, `phone-game-menu.test.ts:29`,
  `use-game-settings.test.ts` (whole file), `rules-guide.test.ts:251` (`「追尾」` in controls text).

### Item 1 placement constraint (measured)

`.map-overview` = 70x92 at top 156→248 on every viewport. A third 44px button → bottom ≈ 296px.
- 390x844: panel top 456 → fine.
- 667x375 / 640x360 (short landscape, panel on the left): fine (column at x≥560, panel right edge 452).
- **568x320: the column already overlaps the phone panel (panel top 168)**; zoom 10-98 + 3 buttons cannot
  fit above 168px vertically (10+88+8+140 = 246). Needs a horizontal row, a different stack position, or
  the item 4(b) layout change.

---

## 2. Phone panel shrink (collapse + trim whitespace)

### Files

- `src/features/game/components/InventoryPanel.tsx:222-245` — section `.item-inventory`, header
  `.item-inventory__header` (`headerTargetRef`), visible label `持ち物` (:229, `aria-hidden`), sr heading
  `アイテム（3枠）` (:228), `<ol .item-inventory__slots>` always renders 3 slots; empty slot = `<li
  .item-slot--empty>空き枠</li>` with `slotRefs[index]` (:233-238). `INVENTORY_SLOT_COUNT = 3` (:14).
- `GamePanel.tsx:746-761` mounts `InventoryPanel` (only when `itemView`, i.e. item policy on) + staged
  summary inside `GameHud`'s `inventory` slot.
- `GameHud.tsx:72-159` — stats `<dl>` (:101-124), hidden 出目 `dt/dd` (:117-118), proximity (:119-124),
  actions (:137-148), `{turnResult}{inventory}<EffectChips/>` (:149-151), save line (:152-157).
- CSS: phone block `styles.css:2520-2786` (panel :2540-2566, stats :2597-2700, actions :2708-2733,
  inventory :2735-2736, chips :2738-2746, save :2747, disclosures :2748-2749). Base inventory
  `styles.css:1833-1875`. Phone menu `styles.css:1348-1361`.

### Pickup-flight dependency (risk for "expand on first pickup")

`GameApp.tsx:517-527`: the pickup animation flies to `turnMomentTargets.slots[inventory.length]`
(retained pickup) or to `inventoryHeader` (pending discard). Targets are wired at `GameApp.tsx:196-206`
and set via `InventoryPanel` `slotTargetRefs`/`headerTargetRef`. If the collapsed 0-item state renders no
slot `<li>`, the first pickup (always into slot 0) has no target → `chooseSettleMotion`
(`TurnMomentHost.tsx:146-162`) falls back to a fade. Options: keep the slot list mounted but visually
collapsed, target the header in the collapsed state, or expand before the pickup stage. Note that
`turnDisplay.itemView` is reveal-gated, so "expand on first pickup" will happen at the publication
boundary (end of the pickup stage), not when the save is written.

### Whitespace

Measured `bottomWhitespace` (panel content box bottom − last child bottom) at turn 0:
390x844 **83.8px** (panel 379.8px tall: 252 content + 44 menu trigger + 84 empty). Fixing it requires
either a content-sized phone panel (`height: auto; max-height: 45%`) or a smaller fixed height.
Constraints:
- Fixed height exists to keep the dice button still (desktop comment `styles.css:766-767`; phone tests
  check dice offset/viewport-Y stability ±1px across states: `text-wrapping.spec.ts:338-345`, :466-468).
  With a *bottom-anchored* panel, a content-sized height moves the dice whenever content below it changes
  (inventory expand, staged summary, effect chips, save warning line, opening the phone menu).
- The camera bottom padding (`phonePanelBottomPadding`) and the turn-result pill (`useTurnResultPillLayout`,
  DESIGN.md line 275) both *measure* the panel, so they adapt automatically; the layout observer
  (`useCameraLayoutObserver` `railwayMapCamera.ts:54-97`) re-runs follow when `cameraLayoutKey` changes.
  Every height change during play will therefore re-pan the follow camera (by `FOLLOW_EASE_MS` unless
  reduced motion) — acceptable but a behaviour change to check.
- Opening the phone menu: with a content-sized panel the menu content would grow the panel up to the 45%
  cap and then scroll; today it scrolls inside a constant 45% box.

### Remaining phone HUD trim candidates (decision input)

- Stats row 3 right (出目 slot) is empty whenever `proximity === null` (always at turn 0 on 山手線).
- Phone shows `持ち物` label (18px) above slots; collapsed 1-line form "持ち物 0/3" replaces label+slots.
- `.game-panel__save` line appears only when not `saved` (`GameHud.tsx:152-157`).
- The menu trigger (44px) is the only disclosure row on phone.
- Widening 進行方向 into the empty slot changes `directionWidth < statsWidth/2` (:549) and `directionRow`
  `gridColumnStart: "2"` checks (`text-wrapping.spec.ts:546-550`) and the 2-line clamp expectations
  (:217-230), plus `rollColumn` = "4" (:550).

---

## 3. Discard dialog (select → confirm)

### Files

- `src/features/game/components/DiscardChoice.tsx:1-66` — native modal `<dialog class="dialog item-dialog
  item-discard">`; mandatory (cancel prevented :36, reopen on forced close :39-42); heading focus on open
  (:19-24); list of 4 `ItemCard`s each with `action={{ label: "このアイテムを捨てる", onActivate: () =>
  onDiscard(item.id) }}` (:51-61); `isNew` marks the new pickup (:56).
- `ItemCard.tsx:280-350` — already has `selected` prop (adds `.item-card--selected` and a 選択中 marker,
  :309-311, :343) and `isNew` marker 新しく拾った; `action` renders `.button-primary .item-card__action`
  (:328-334). Reusable for selection state.
- Wiring: `GamePanel.tsx:811-815` → `props.onDiscardItem` → `GameApp.tsx:437-439` `guardedDiscardItem`
  (only when presented decision is discard) → `useGameApp.ts:154-156` `dispatch({type:"item-discard"})`.
  Engine/save unchanged by the UI change; `pending.kind === "discard"` persists across reload, so the
  selection is UI-only state (lost on reload — fine).
- CSS: `.item-discard__list` `styles.css:2060-2067` (`repeat(auto-fit, minmax(min(100%,240px),1fr))`),
  `.item-discard { width: min(640px, calc(100% - 32px)) }` :2069-2071, group/card flex :2077-2094,
  `.item-card--selected` :2118-2121, `.item-card__action` :2193+. Dialog base `.dialog` :1755-1764,
  `.dialog__actions` :1785-1796, `.item-dialog` max-height :1953-1957.

### Behaviour notes for design

- Radio-group semantics (`role="radiogroup"` / native radios) vs toggle buttons with `aria-pressed`;
  current tests count `dialog.getByRole("button")` = 4 and use `.last()`/`.first()` to pick a card.
- A single confirm button `○○を捨てる` must be disabled (or absent) until a selection exists; Escape stays
  blocked; consider default selection = none (issue's alternative: emphasise the new item).
- Phone: dialog is 358x692 at 390x844 and scrolls (scrollHeight 911); a sticky footer for the confirm
  button avoids scrolling to confirm. Short landscape 667x375: 633x307, scrollHeight 547.

---

## 4. Landscape / PC breakages

### 4(a) Low-landscape slot label clipping — root cause confirmed

`styles.css:3088-3091` (short landscape) sets `.item-slot__button, .item-slot--empty { height: 48px }`.
Box: border-box 48 − 2 border − 8 padding = 38px content; content needs icon 28 (`ItemIcon size={28}`
`InventoryPanel.tsx:317`) + gap 2 + label 14.4 (`.item-slot__short` 12px × 1.2, `overflow: hidden`
`styles.css:1889-1897`) = 44.4px. The flex label shrinks to **8px** and its `overflow: hidden` clips
the bottom ~6px of the glyphs. Measured (Chromium, DPR 3): 667x375 and 640x360 label clientHeight 8 vs
scrollHeight 14, text ink 278.8→292.8 inside a label box 278.8→286.8; 390x844 and 568x320 (56px slots)
are fine (14/14). Screenshot `issue71-slot-zoom-route-667x375.png`. Independent of #66's dice row.
Fix space: raise slot to ≥55px, shrink the icon (e.g. 20-22px) or drop the gap in this media query.

### 4(b) 568x320 `.map-overview` overlaps the phone panel — confirmed

Measured: overview 488-558 x 156-248; panel top 168 → overlap 80px. More serious, also at 568x320:
**the phone panel is 144px tall (45%) and needs 296px; it scrolls, and the dice button is cut off at
the bottom of the viewport** (see `issue71-idle-568x320.png`: only the top ~24px of サイコロを振る is
visible; inventory and メニュー are below the fold). Root cause: 568x320 matches `(max-width: 600px)`
only, so it uses the portrait phone strip. Candidate fixes: extend the short-landscape media query to
`(max-height: 500px) and (orientation: landscape)` / `(min-aspect-ratio: …)` for width ≤ 600 as well
(must mirror in `PHONE_MEDIA_QUERY` users: `GamePanel` `isPhone` decides PhoneGameMenu vs log+menu, map
attribution position `RailwayMap.tsx:335`, toast/hint rules), or move `.map-overview` for
`(max-width: 600px) and (max-height: 500px)`.

### 4(c) 568x320 lottery card scale — confirmed

`TurnMomentHost.tsx:217` `LOTTERY_FIT_MIN_SCALE = 0.5`, `lotteryFitScale` :236-249, placement
`cardLayout` :275-299 (avoids `.map-overview` + zoom :425-427), `MAP_CONTROL_CLEARANCE_PX` :170-172,
`MIN_CARD_REGION_PX = 112` :174. Board markup `LotteryReveal.tsx` (rows, `boardScale` :130-142);
CSS `.lottery-reveal` `styles.css:3294-3440` (`width: min(27rem, 100%)`, line badge sizes
`.line-badge--lg` :3264-3266, phone name scale :3376-3382). Measured scale: 390x844 1, 667x375 1,
**640x360 0.77**, **568x320 0.566 → smallest text 15px × 0.566 = 8.5px**, 1280x800 1. Card 90x111 at
568x320 in a 168px-tall map strip. A landscape board shape (rows side by side) needs a new CSS variant
keyed on height; unit tests pin the math in `tests/unit/lottery-board-fit.test.ts` and
`turn-moment-components.test.ts:555-640` (these add `.map-overview` boxes of 70x92 at top 156).

### 4(d) Popups narrow on PC — confirmed

`.dialog { width: min(380px, calc(100% - 32px)) }` `styles.css:1755-1764` is shared by
`ItemUseDialog` (`ItemUseDialog.tsx:84-90`, class `dialog item-dialog`: route-ticket 乗る路線を選ぶ and
direction-ticket choices), `RollAdjustment` (`item-adjustment`, own sheet widths `styles.css:2382-2510`),
`ConfirmDialog` and `DiscardChoice` (widened to 640 via `.item-discard`). `.rules-dialog` uses its own
640px variable (`styles.css:3672-3690`). Measured route dialog: **380px at 1280x800** (height 438),
380px at 667x375 / 640x360 / 568x320 (scrolls: 438 content in 295-308px), 358px at 390x844.
A per-dialog width variable (e.g. `.item-dialog { width: min(560px, …) }`) avoids changing ConfirmDialog.
Test coupling: `text-wrapping.spec.ts:581-636` "dialog wrapping" asserts at 1280x800 that the longest
route guidance wraps (`rawLineCount > 1`, :617) — **will likely fail once the dialog widens**.

---

## 5. Measurements (Playwright, Chromium, local `vite build --mode e2e` + preview)

Method: scratch spec reusing `tests/e2e/fixtures.ts` + `support/app.ts` (no repo files added). Phone
viewports with `isMobile`/`hasTouch`; idle = new game turn 0, `real` dataset; slots/dialogs/lottery =
`fixture` dataset item scenarios (`adjust-wide`, `route`, `direction`, `discard`) and the S14 lottery
path (`playLotteryToFlip` equivalent). Screenshots: `.claude/logs/screenshots/issue71-*.png`
(idle/turn1/slots/route-dialog/discard-dialog/lottery per viewport, plus `issue71-slot-zoom-*`).

| Metric | 390x844 | 667x375 | 640x360 | 568x320 | 1280x800 |
|---|---|---|---|---|---|
| Layout in effect | phone | short landscape | short landscape | **phone** | desktop |
| Panel top / height (px) | 456.2 / 379.8 | 85.8 / 281.3 | 82 / 270 | 168 / 144 | 92 / 680 |
| Panel scrolls at turn 0 | no | no | no | **yes (296 in 144)** | no |
| Stats / actions / inventory heights | 104 / 56 / 74 | 54 / 56 / 66 | 54 / 56 / 66 | 104 / 56 / 74 | 154 / 44 / 77 |
| Bottom whitespace in panel (turn 0) | **83.8** | 89.3 | 78 | n/a (overflow) | 295 |
| Bottom whitespace (3 items held) | 83.8 | 67.3 | 56 | n/a | 227.4 |
| `.map-overview` box (x / y) | 310-380 / 156-248 | 587-657 / 156-248 | 560-630 / 156-248 | 488-558 / 156-248 | 1200-1270 / 156-248 |
| Overview overlaps panel | no | no | no | **yes (80px)** | no |
| Slot height / label visible box vs needed | 56 / 14 of 14 | **48 / 8 of 14** | **48 / 8 of 14** | 56 / 14 of 14 | 56 / ok |
| Lottery card scale (min effective text) | 1 (15px) | 1 (15px) | **0.77 (~11.5px)** | **0.566 (8.5px)** | 1 (15px) |
| Route dialog width (scrolls?) | 358 (no) | 380 (yes, 438/308) | 380 (yes, 438/295) | 380 (yes, 403/262) | **380** (no) |
| Discard dialog width x height (scrolls?) | 358x692 (**yes**, 911) | 633x308 (yes, 547) | 606x295 (yes, 547) | 536x262 (yes, 535) | 640x547 (no) |
| After turn 1: marker y / pill top / panel top | 220 / 404 / 456 | 35 / – / 86 | 33 / – / 82 | 76 / 116 / 168 | 400 / – / 92 |
| Follow padding bottom | 403.8 | 305.3 | 294 | 168 | 0 |

Notes: the 640x360 lottery "min text" probe returned null (flip frames hidden at the sampled instant);
11.5px is 15px × 0.77. The marker-to-pill gap at 568x320 in this run is 40px vertically
(marker centre y 76, pill top 116, no horizontal overlap: pill x 8-120, marker x 284); the issue's 27px
was measured on a different turn/position — `turn-result-card.spec.ts:1095-1129` measures this per
turn on `FOLLOW_VIEWPORTS` incl. 568x320 (:64-67). Fonts in this local run fell back to the
container's CJK font (`font-family` reported `Arial`); CI fonts may differ by a few px.

---

## 6. Test impact

### Will need updates (by item)

| Item | Test | Coupling |
|---|---|---|
| 1 | `tests/unit/title-map-mode.test.ts:388-404, 429-490` | `.map-overview` presence/first-button focus; new button changes `querySelector(".map-overview button")` target only if inserted first |
| 1 | `tests/unit/use-game-settings.test.ts` | new resume action; persistence semantics |
| 1 | `tests/unit/game-app-item-progress.test.ts:105-128`, `edition-app.test.ts:60-80` | menu toggle + `onUserCameraMove` pan → 追尾: OFF text |
| 1 | `tests/unit/game-hud.test.ts:385-388`, `phone-game-menu.test.ts:29`, `rules-guide.test.ts:251` | menu options list / rules text (only if the toggle or text changes) |
| 1 | `tests/e2e/game-settings.spec.ts:7-26`, `accessibility.spec.ts:278,349,470,713`, `capital-region.spec.ts:154-160`, `items.spec.ts:492`, `layout.spec.ts:111` | menu toggle; `capital-region` checks 全体 → 追尾: OFF |
| 1 | `tests/e2e/accessibility.spec.ts:682-860` (`compact layouts and map follow padding`) | follow padding / marker above panel at 375x667, 667x375, 812x375 |
| 1 | `tests/unit/turn-moment-components.test.ts:555-640`, `ui-pop.spec.ts:790-830` (toast vs overview buttons on phone), `ui-pop-turn-moments.spec.ts:235,505,1176`, `first-play-hints.spec.ts:873-950`, `items.spec.ts:73` | treat `.map-overview` as an obstacle; a taller column changes placements |
| 2 | `tests/e2e/text-wrapping.spec.ts:16-17, 150-232, 324-346` ("phone HUD budget") | `budget === 252`, 3 slots × 56px present, heading visible, dice offset stable — **idle new game has empty inventory, so collapse breaks it** |
| 2 | `first-turn-notice.spec.ts:42, 320-330` (`toBe(252)`), `save-status.spec.ts:9, 274` (`toBe(252)`), `first-play-coach.spec.ts:31, 403` (`≤ 252`), `first-play-hints.spec.ts:933-934` (`≤ 252`) | phone HUD budget constants |
| 2 | `capital-region.spec.ts:186`, `ui-pop.spec.ts:500-546` (panel ≤ 45%, panelShare), `items.spec.ts:531-553` (adjust sheet ≤ 45%) | 45% cap (still valid if cap stays) |
| 2 | `text-wrapping.spec.ts:536-580` ("HUD breakpoint isolation"), :217-230 | stats rows/columns if the 出目 slot is reused |
| 2 | `turn-result-card.spec.ts:460+` ("phone pill follows measured panel"), :1095-1129 (marker vs pill) | panel top moves |
| 2 | `ui-pop.spec.ts:861+` (tab order inventory → staged → effects → disclosures) | collapsed inventory changes focus order if it becomes a button |
| 2 | pickup flight: `ui-pop-turn-moments.spec.ts` pickup stage tests, `tests/unit/turn-moment-items.test.ts`, `game-app-turn-moments.test.ts` | slot-0 target when collapsed |
| 3 | `tests/unit/item-controls.test.ts:845-895` (DiscardChoice: labels, onDiscard on click), `item-card.test.ts:151` | button labels and one-click discard |
| 3 | `tests/e2e/support/app.ts:264-269` (`rollOnce` clicks `getByRole("button").last()`) — **shared helper used by many specs** | must become select + confirm |
| 3 | `items.spec.ts:570-620, 747`, `ui-pop.spec.ts:445-456, 845-847`, `ui-pop-turn-moments.spec.ts:915, 1093, 1206`, `turn-result-card.spec.ts:814-818, 842-846`, `rules-guide.spec.ts:270-277`, `game-app-turn-moments.test.ts:425` | click `このアイテムを捨てる` / count 4 buttons |
| 3 | `first-play-coach.spec.ts:325-330`, `first-play-hints.spec.ts:231, 767`, `resume.spec.ts:211` | dialog name/heading focus (likely unchanged) |
| 4a | `text-wrapping.spec.ts` short-landscape checks, `hud-layout.spec.ts:146+`, `ui-pop.spec.ts:594-622` (667x375/640x400 panel ≤ 75%) | slot height in short landscape |
| 4b | any new 568x320 layout: `turn-result-card.spec.ts:64-67` FOLLOW_VIEWPORTS (568x320), `accessibility.spec.ts:682+` | if 568x320 switches to the landscape layout, phone-only pill disappears there |
| 4c | `tests/unit/lottery-board-fit.test.ts`, `turn-moment-components.test.ts:555-640`, `ui-pop-turn-moments.spec.ts:686-850` (lottery rows/sizes) | scale math / board shape |
| 4d | `text-wrapping.spec.ts:581-636` "dialog wrapping" (`rawLineCount > 1` at 1280x800, :617), `items.spec.ts` route/direction dialog tests | wider dialog |

### Phone CI project

`playwright.config.ts:76-81` `phone-chromium` (Pixel 7, 412x839) runs only `@layout`-tagged tests;
`text-wrapping.spec.ts`, `accessibility.spec.ts` compact describe, `title-map.spec.ts`,
`turn-result-card.spec.ts` layout tests, `capital-region.spec.ts` overview test are `@layout`.

---

## 7. Risks

1. **252px budget assertions** in five E2E specs (`toBe(252)` in three) encode the always-3-slots phone
   HUD; collapsing the empty inventory makes the idle budget ≈ 196-200px. DESIGN.md line 258 records the
   252px/dice-stability rule as a user decision — the change supersedes it and should be logged via
   design-tracker.
2. **Dice stability vs. trimming whitespace**: the phone panel is bottom-anchored; content-sized height
   moves the dice when inventory expands or chips/staged/save rows appear. Either accept movement
   (update ±1px tests) or keep a fixed (smaller) height.
3. **Camera padding is measured from the panel** (`phonePanelBottomPadding`): any panel height change
   re-pans the follow camera via `useCameraLayoutObserver`; e2e `accessibility.spec.ts:808+` forces
   `panel.style.height = "65%"` and expects `getPadding().bottom > 250` at 812x375.
4. **568x320 is a portrait-phone layout today**: dice button cut off, panel scrolls at turn 0, overview
   overlaps. Moving it to a landscape layout touches `isPhone` in `GamePanel` (PhoneGameMenu vs log/menu),
   the pill (phone-only), toast/hint/attribution rules and camera padding queries — a broad change; a
   narrower fix is a `(max-width: 600px) and (max-height: 500px)` sub-block.
5. **Third overview button** grows an obstacle measured by the lottery/turn-moment card, roll-adjust
   preview camera fit and first-play hint placement; at 568x320 it cannot fit vertically above the panel.
6. **Pickup flight target** disappears if the collapsed inventory unmounts the slot list.
7. **Discard helper** `rollOnce` (`support/app.ts:264-269`) is used across the suite; changing the
   dialog without updating it breaks many unrelated specs at once.
8. **Follow semantics**: 現在地 at turn 0 and during the adjustment preview need explicit handling;
   persisting `follow=true` from the button would contradict DESIGN.md line 250 (manual OFF is
   transient) only if the user had a stored OFF preference — product call.
9. Marker/pill gap at 568x320 (issue cites 27px; this run 40px) must be re-measured after any panel
   change (`turn-result-card.spec.ts:1095`).

## 8. Open product decisions

1. 現在地 when the stored preference is 追尾OFF (menu): re-enable persistently, or only for this play?
2. Keep the menu 追尾 toggle (persistent preference) or remove it now that 現在地 exists?
3. 現在地 at turn 0 (follow intentionally off to show the network): recentre anyway?
4. Phone panel: content-sized (dice may move) vs. smaller fixed height (dice fixed, less map gained)?
5. Use of the empty stats slot (row 3 right): widen 進行方向, show something else, or drop the row slot?
6. 568x320 (and similar ≤600-wide landscape phones): adopt the short-landscape layout, or patch the
   portrait strip (overview position, panel height) only?
7. Lottery at 568x320 / 640x360: accept a min scale floor (e.g. ≥0.75) by redesigning the board
   horizontally, or keep scaling?
8. Discard: preselect nothing (confirm disabled) vs. preselect the new item; confirm label format
   `「<item name>」を捨てる`.
9. PC dialog width target (e.g. 520-560px for item dialogs) and whether ConfirmDialog stays 380px.
