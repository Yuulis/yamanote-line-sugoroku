# Plan: phone layout, 現在地 follow, discard confirm, landscape/PC fixes (issue #71)

Date: 2026-11-30. Base: `develop` @ 98255b5 (v0.23.0).
Brief: `.claude/docs/research/feature-phone-layout-and-map-follow-brief.md` (authoritative scope).
Scan: `.claude/docs/research/feature-phone-layout-and-map-follow-codebase.md`.
Codex (Sol, low effort, read-only): scope + architecture
`.claude/logs/codex/20261130T031231Z-plmf-scope-arch.md`; plan
`.claude/logs/codex/20261130T031639Z-plmf-plan.md`; validation: section 9.
Complexity (Codex): COMPLEX (~20-27 files, ~450-750 LOC incl. tests).
Status: **pending user approval**.

## 1. Summary

Four PRs to `develop`, each from a `feature/*` branch cut from `develop` after the previous PR
merges. Each PR body references #71; the release PR carries `Closes #71`.

- **PR1** `feature/phone-landscape-layout`: narrow landscape phones (568x320 class) use the
  side-panel layout; short-landscape slots 56px (labels no longer clip); map controls normalised
  with room for a third overview button; lottery board readable at low heights.
- **PR2** `feature/phone-portrait-panel`: smaller fixed-height phone panel, 3-row stats, empty
  inventory collapsed to 「持ち物 0/3」 with the slot-0 flight target preserved.
- **PR3** `feature/map-resume-follow`: 現在地 button (desktop + phone) that recenters and turns
  follow back ON, persisted.
- **PR4** `feature/item-dialog-confirmation`: discard = select then 「○○を捨てる」; PC choice
  dialogs 560px, ConfirmDialog stays 380px.

Presentation only: engine, RNG, rules, `SAVE_VERSION`, settings key/format
(`yamanote-line-sugoroku:settings:v1`), `public/data`, `dataVersion` unchanged; no migration.

Out of scope (user 2026-11-30): 追尾OFF indicator; removing the menu 追尾 toggle; draggable
two-state sheet; preselecting / emphasising the new item in discard; #62 roll-adjust overlap.

## 2. Architecture (per item)

| Item | Decision |
|---|---|
| Breakpoints (PR1) | Three gameplay queries, one exported constant each in `src/features/map/mapConfig.ts`, used verbatim by CSS and `matchMedia`: **phone portrait** `(max-width: 600px) and (orientation: portrait), (max-width: 600px) and (height > 500px)` (range syntax only here, so it is the exact complement of `max-height: 500px`; Codex round 2); **narrow short landscape** `(max-width: 600px) and (max-height: 500px) and (orientation: landscape)`; **all short side panels** `(min-width: 601px) and (max-height: 500px), (max-width: 600px) and (max-height: 500px) and (orientation: landscape)`. 320x568 and tall narrow windows keep the strip; 568x320 gets the side panel. Inside `max-width: 600px` the portrait and narrow-landscape queries are exact complements (no fractional gap between 500 and 501px); the same strings are used in CSS and TS. Gameplay CSS blocks (~222, 269, 1030, 2382, 2394, 2520, 2928; save-mark rule ~957) switch to these; width-only consumers (title, rules, clear screen, `resultImageShareActions`, `fitTitleService`) keep the existing `PHONE_MEDIA_QUERY`. TS mirrors: `GamePanel` `isPhone` (PhoneGameMenu vs log+menu, focus migration, measured pill) uses the portrait query; `railwayMapCamera` splits portrait bottom padding / wide-short bottom clearance / narrow-landscape left-panel + right-control clearance (follow and network fit); `RailwayMap` attribution compact top-left in both compact layouts; `cameraLayoutKey` includes measured padding edges so rotation re-composes. |
| Side panel (PR1) | Short-side width `min(440px, calc(100vw - 224px - safe-left - safe-right))`, shared with toast/hint offsets (568x320 → 344px panel ending at x=356; 667x375 unchanged at 440; 640x360 440→416). Narrow-landscape height `calc(100% - 16px)` (304px at 568x320) instead of the 75vh cap, so the 244px idle budget fits without shaving padding (lead revision R6; see section 9). Short-side slots **56px** (fixes 8-of-14px label clipping at 667x375/640x360; icon 28px and 14.4px label kept). |
| Map controls (PR1) | Compact zoom group = two 44px targets (y≈10-99). `.map-overview`: 70px wide, 44px buttons, 4px gap, `top: calc(106px + safe-top)` on every layout; a third button ends at y=246. At 568x320 / 640x360 / 667x375 the column starts at x=488/560/587 vs panel right edge 356/428/452 (≥132px clear). 84px right reservation unchanged, also applied to compact toasts/hints. |
| Lottery (PR1) | Short-side query only: a **144px-wide stacked board** (reduced heading/row padding, smaller route mark, ≤ 2-line labels, **14px** text floor, ~176px unscaled). `TurnMomentHost` fits it in the measured map strip right of the panel minus zoom, overview (3-button footprint) and attribution, requiring scale **≥ 0.8** (effective text ≥ 11.2px); else try the existing alternate regions; else the existing HUD + announcement fallback (no card). Reveal deadlines, publication and pickup geometry unchanged. |
| Phone panel (PR2) | Fixed, top-aligned, bottom-anchored: **`height: min(312px, 45%)`** (lead revision R1', section 9), padding 5+5px. Tracks: stats 86 (18/34/34) · actions 56+2 · inventory 18 empty / 56 populated · one optional row ≤ 58 (staged summary *or* effect chips) · closed menu 44, bottom-aligned with slack above it. Dice at **panel top + 91px**, invariant (±1px) across empty/populated inventory, staged, chips, save warning. 390x844: 379.8 → 312px (**+67.8px map**, no dead tail). When staged and chips co-occur, or the 45% cap binds (< ~693px tall, e.g. 320x568 → 255.6px), the panel scrolls normally (no sticky mechanism); the dice Y is fixed at scroll origin. Opened menu scrolls as today. |
| Stats (PR2) | 4 rows → 3: row 1 現在駅 · ターン数; row 2 乗車中 full width (2-line clamp kept); row 3 進行方向 (col 2, 2-line) beside stacked 踏破区間 (16px) + proximity count 「山手線まで N駅」 (18px). Phone portrait hides the proximity trend line visually only (markup/accessibility and desktop/landscape unchanged); 出目 stays out of the phone grid. No new log/menu content. |
| Inventory (PR2) | `InventoryPanel` empty modifier from the published (reveal-gated) inventory: one 18px line 「持ち物 0/3」; populated = label beside a 56px slot strip. The empty slot strip stays mounted, absolutely positioned at the populated strip's coordinates, `visibility: hidden` (out of visual and a11y flow, still measurable), so the first pickup flies to `slots[0]` and the populated slot appears at the flight destination. Header ref kept for full-inventory pickup. |
| 現在地 (PR3) | Third button after 全体 / 目標路線, enabled when navigation is available and the displayed marker has coordinates. Click: clear `userMovedRef`, mark the preview camera override when the preview is open, `recentre(map, displayedPosition, immediate, true)` (reduced-motion policy kept), record the applied layout, then `onResumeFollowing()`. `useGameSettings.resumeFollowing()`: clears `followStopped`, sets `preferences.follow = true`; `revision++` only on a stored OFF→ON change (one write); when the preview snapshot exists it is set to `true` so preview close keeps follow ON. Passive `game.turn > 0` gate kept; turn 0, preview and already-ON are covered by the direct forced recenter. Preview close must not zero the padding the explicit recenter now owns; a following automatic follow pass must not restart an identical ease (guard via existing camera bookkeeping). No new analytics event (`game_start.follow` reads the stored value as today). The two existing overview handlers are consolidated so `RailwayMap.tsx` stays ≤ 800 lines. |
| Discard (PR4) | `DiscardChoice` stays the mandatory native modal (heading focus, Escape blocked, reopen on forced close). One native radio group (name per dialog, value = item instance ID) rendered in `ItemCard`'s footer with `selected` for the existing highlight; `isNew` marker kept. Selection starts `null`; one footer button, disabled 「捨てる」 until the selection resolves against the current candidates, then 「<item name>を捨てる」, which calls `onDiscard(instanceId)` → unchanged `guardedDiscardItem` → `item-discard` dispatch. Candidate list scrolls; footer stays reachable on short screens. Instructions text describes both steps. Reload starts with no selection. |
| PC dialogs (PR4) | `ItemUseDialog` adds `.item-dialog--choice` (route, direction, shared item-choice surface); `@media (min-width: 601px) and (min-height: 501px) { .item-dialog--choice { width: min(560px, calc(100% - 32px)); } }`. `.dialog` keeps the 380px cap → `ConfirmDialog` 380px; `.item-discard` keeps 640px; adjustment sheet unchanged. |

### Interfaces

```ts
// src/features/map/mapConfig.ts — one constant per gameplay query (names indicative; CSS repeats the same strings)
export const PHONE_PORTRAIT_MEDIA_QUERY: string;
export const NARROW_LANDSCAPE_MEDIA_QUERY: string;
export const SHORT_SIDE_PANEL_MEDIA_QUERY: string;
// PHONE_MEDIA_QUERY (width only) stays for width-based consumers.

// src/features/game/useGameSettings.ts — GameSettingsControls gains
readonly resumeFollowing: () => void;

// src/features/map/RailwayMap.tsx — MapFollow gains
readonly onResumeFollowing?: () => void;
```

`recentre(map, position, immediate, force?)`, `DiscardChoiceProps.onDiscard(instanceId)` and the
slot target refs are unchanged.

### Data flow

- Follow resume: 現在地 → gesture/preview bookkeeping → forced `recentre` on the displayed
  marker → `resumeFollowing` → effective `follow` ON (menu shows 追尾: ON) → existing
  `StorageLike` effect writes on revision change; preview close keeps ON and the padding.
- First pickup: published inventory 0 → 「持ち物 0/3」 + hidden measurable slot 0 → flight to
  `turnMomentTargets.slots[0]` → pickup deadline publishes the item → populated strip at the
  flight destination. Full inventory still targets the header before the discard dialog.

### Error handling

- Map or displayed position unavailable → 現在地 disabled (existing navigation conditions); map
  failure retry focus unchanged. Settings write failure → in-memory ON kept, existing status and
  next-revision retry.
- Pickup geometry missing → existing settle fade, publication on schedule. Lottery region too
  small at scale 0.8 → existing HUD + announcement fallback.
- Discard selection not found among current candidates → confirm disabled.

## 3. Shared step gates

Every step is one commit. The implementer runs the step's acceptance block; the lead re-runs
typecheck + touched vitest + full vitest + build + diff check + phone `@layout` (desktop E2E left
to branch CI). Firefox/WebKit run in PR CI. Run acceptance blocks with `set -e`.

```bash
step_gate() {
  npm run typecheck &&
  git diff HEAD --check &&
  test "$(wc -l < src/features/map/RailwayMap.tsx)" -le 800 &&
  test "$(wc -l < src/app/GameApp.tsx)" -le 835 &&
  test "$(wc -l < src/features/game/components/GamePanel.tsx)" -le 843
}
pr_gate() { npx vitest run && npm run build; }
```

Visible steps capture before/after screenshots to
`.claude/logs/screenshots/issue71-s<step>-<viewport>.png`.

## 4. PR1 steps (`feature/phone-landscape-layout`)

| Step | Title | Visible | LOC (impl + test) |
|---|---|---|---|
| 1.1 | Narrow landscape uses the side panel (breakpoints, TS mirrors, camera clearance) | **yes** | ~70 + 45 |
| 1.2 | 56px short-side slots; normalised zoom/overview with a 3-button footprint | **yes** | ~35 + 35 |
| 1.3 | Short-side lottery board (≥ 0.8 scale, 14px floor) | **yes** | ~55 + 35 |

### Step 1.1 — Narrow landscape uses the side panel
Files: `src/features/map/mapConfig.ts` (three query constants); `src/styles.css` (gameplay blocks
listed in section 2 switch to the portrait / short-side queries; width-only title, rules and clear
rules split out where they share a block; short-side width formula shared with toast/hint
offsets; narrow-landscape `height` and `max-height` both `calc(100% - 16px)`, since the inherited 75vh max would clamp to 240px); `src/features/game/components/GamePanel.tsx`
(`isPhone` from the portrait query; net-flat); `src/features/map/RailwayMap.tsx` (attribution
query); `src/features/map/railwayMapCamera.ts` (narrow-landscape left panel + right control
clearance for follow and network fit; measured edges in `cameraLayoutKey`).
Tests (RED first): `tests/unit/map-camera.test.ts` narrow-landscape edge padding case.
Update all three 568x320 uses in `tests/e2e/turn-result-card.spec.ts` in this commit: remove
568x320 from the two pill-only loops ("phone pill follows measured panel", "adjustment preview
avoids result pill"); keep it in the follow loop with the side result and lateral marker
clearance. Extend the existing compact describe in `tests/e2e/accessibility.spec.ts` (`@layout`)
with 568x320: dice fully in viewport, idle panel not scrolling, overview not overlapping the
panel; portrait→landscape rotation keeps disclosure focus and settles lateral camera padding.
`TurnMomentHost` keeps its current behaviour until 1.3.
```bash
step_gate
npx vitest run tests/unit/map-camera.test.ts tests/unit/map-panel-observer.test.ts tests/unit/phone-game-menu.test.ts
npx playwright test tests/e2e/accessibility.spec.ts tests/e2e/turn-result-card.spec.ts --project=desktop-chromium --grep @layout
npx playwright test tests/e2e/accessibility.spec.ts tests/e2e/turn-result-card.spec.ts --project=phone-chromium --grep @layout
```

### Step 1.2 — Slots and map controls
Files: `src/styles.css` (short-side `.item-slot__button, .item-slot--empty { height: 56px }`;
compact zoom two 44px targets; `.map-overview` 70px / 44px buttons / 4px gap /
`top: calc(106px + safe-top)`; 84px right reservation for compact toasts/hints).
Tests: `tests/e2e/text-wrapping.spec.ts` landscape cases: slot label `clientHeight >=
scrollHeight` at 640x360 and 667x375; no idle panel overflow at 568x320; overview bottom + 48px
(future third button) clear of zoom and panel at 568x320/640x360/667x375 and 390x844
(computed from the measured column, no placeholder DOM).
```bash
step_gate
npx playwright test tests/e2e/text-wrapping.spec.ts tests/e2e/ui-pop.spec.ts --project=desktop-chromium --grep @layout
npx playwright test tests/e2e/text-wrapping.spec.ts tests/e2e/capital-region.spec.ts --project=phone-chromium --grep @layout
```

### Step 1.3 — Short-side lottery board
Files: `src/styles.css` (short-side `.lottery-reveal` stacked 144px variant, 14px floor, frames
and sizers sized consistently; long-name sizing split from the width-only rule);
`src/features/game/components/TurnMomentHost.tsx` (`LOTTERY_FIT_MIN_SCALE` for the short-side
board = 0.8; region choice subtracts panel, zoom, 3-button overview footprint and attribution;
alternate regions, then the existing no-card fallback; final scale passed to settle).
Tests (RED first): `tests/unit/lottery-board-fit.test.ts` — only regions that fit the measured
board on both axes at 0.8 are ranked; alternate region chosen; region too small → no card. Extend the existing `@layout` lottery case in
`tests/e2e/ui-pop-turn-moments.spec.ts`: smallest visible board text ≥ 11.2px and no overlap with
controls/panel at 568x320, 640x360, 667x375.
```bash
step_gate
npx vitest run tests/unit/lottery-board-fit.test.ts tests/unit/turn-moment-components.test.ts
pr_gate
npx playwright test tests/e2e/ui-pop-turn-moments.spec.ts --project=desktop-chromium --grep @layout
npx playwright test tests/e2e/ui-pop-turn-moments.spec.ts --project=phone-chromium --grep @layout
```

## 5. PR2 steps (`feature/phone-portrait-panel`, from post-PR1 `develop`)

| Step | Title | Visible | LOC (impl + test) |
|---|---|---|---|
| 2.1 | Empty inventory 「持ち物 0/3」 with a measurable hidden slot 0 | **yes** | ~30 + 25 |
| 2.2 | Fixed `min(312px, 45%)` panel and 3-row stats | **yes** | ~70 + 65 |

### Step 2.1 — Inventory collapse
Files: `src/features/game/components/InventoryPanel.tsx` (empty modifier from the published
inventory, 「持ち物 0/3」 text, slot refs and header ref unchanged); `src/styles.css` (portrait:
18px empty line, 56px populated row with label beside slots, hidden absolutely positioned empty
strip at the populated coordinates).
Tests: the existing slot-flight case in `tests/e2e/ui-pop-turn-moments.spec.ts` (`@layout`)
uses `route-rapid-pickup`, which already holds a route ticket; add an empty-inventory variant of
that fixture so the run starts at 0 items, and compare the sampled flight endpoint centre with the
hidden slot-0 centre and the published slot-0 centre. Populated-strip and header-flight runs stay.
In `tests/e2e/text-wrapping.spec.ts` replace the unconditional 252 content-budget assertion with
state-aware expectations (collapsed line when empty; three slot nodes always mounted — DOM count
vs visibility distinguished) under the current outer height.
```bash
step_gate
npx vitest run tests/unit/turn-moment-items.test.ts tests/unit/game-app-turn-moments.test.ts
npx playwright test tests/e2e/items.spec.ts --project=desktop-chromium --grep @layout
npx playwright test tests/e2e/text-wrapping.spec.ts tests/e2e/ui-pop-turn-moments.spec.ts --project=phone-chromium --grep @layout
```

### Step 2.2 — Fixed panel and stats
Files: `src/styles.css` (portrait panel `height/max-height: min(312px, 45%)`, padding 5px,
stats rows 18/34/34 with the row-3 arrangement in section 2, bottom-aligned menu with slack
above, proximity trend visually hidden on portrait); `src/features/game/components/GameHud.tsx`
(markup hook for the compact count only if CSS cannot target it); `GamePanel.tsx` only if the
staged row needs a class (net-flat). Record the new budget in DESIGN.md at PR merge (section 7).
Tests: `tests/e2e/text-wrapping.spec.ts` phone HUD budget: panel = `min(312, 0.45 × vh)` (existing
subpixel tolerance), dice offset 91px at scroll origin, menu reachable by scrolling in the capped
(320x568) case, dice ±1px across idle / first pickup / 3 items / staged / chips / save warning;
long-name fixtures at 320px still within the 2-line clamp; one 390x844 case with 3 items + chips
visible and menu trigger in view with no vertical overflow. Replace `toBe(252)` / `≤ 252` in
`first-turn-notice`, `save-status`, `first-play-coach`, `first-play-hints` with the shared fixed
panel expectation; update the phone proximity case in `hud-progress-feedback.spec.ts` (one visible
18px count line, trend still in the accessibility tree); stats row/column checks in
`text-wrapping.spec.ts` "HUD breakpoint isolation".
```bash
step_gate
npx vitest run tests/unit/game-hud.test.ts tests/unit/phone-game-menu.test.ts
pr_gate
npx playwright test tests/e2e/text-wrapping.spec.ts tests/e2e/hud-progress-feedback.spec.ts --project=desktop-chromium --grep @layout
npx playwright test tests/e2e/{text-wrapping,hud-progress-feedback,first-turn-notice,save-status,first-play-coach,first-play-hints,turn-result-card}.spec.ts --project=phone-chromium --grep @layout
```

## 6. PR3 / PR4 steps

### PR3 (`feature/map-resume-follow`)

| Step | Title | Visible | LOC (impl + test) |
|---|---|---|---|
| 3.1 | `resumeFollowing` settings action (TDD) | no | ~15 + 25 |
| 3.2 | 現在地 button with forced recenter and preview handoff | **yes** | ~55 + 50 |

#### Step 3.1 — Settings action
Files: `src/features/game/useGameSettings.ts`.
Tests (RED first): `tests/unit/use-game-settings.test.ts` — stored OFF → resume → ON, one write;
already-ON + transient stop → resume clears the stop, no write; repeated presses no extra write;
resume during preview then close → ON.
```bash
step_gate
npx vitest run tests/unit/use-game-settings.test.ts
```

#### Step 3.2 — 現在地
Files: `src/app/GameApp.tsx` (`onResumeFollowing: resumeFollowing` in `MapFollow`; net-flat by
shortening the turn-zero comment); `src/features/map/RailwayMap.tsx` (third button, click
handler per section 2, consolidated overview handlers, ≤ 800 lines). Two safeguards: the explicit
recenter clears superseded preview-fit ownership (preview close today clears padding whenever
`previewFitRef` owns a fit), and the ordinary follow effect skips an identical in-flight recenter
(same map, target, layout) while still moving to a new target after the preview confirms. Record DESIGN.md rows at PR
merge (section 7).
Tests: `tests/unit/title-map-mode.test.ts` — 現在地 present after 全体/目標路線, first-button
focus unchanged, click at turn 0 issues a forced recenter and calls `onResumeFollowing`.
`tests/e2e/game-settings.spec.ts` — seed stored follow OFF, then 現在地 → marker centred,
追尾: ON, stored follow true, survives reload; pan → 追尾: OFF → 現在地 → ON; press again while
ON is harmless. Existing `@layout` preview case in `tests/e2e/items.spec.ts` — 現在地 during the
adjustment preview centres the marker; padding and follow retained after close (the next turn may
move the target). Switch the PR1 projected-footprint assertion to the live three-button column. `capital-region.spec.ts` 全体 → 追尾: OFF check kept.
```bash
step_gate
npx vitest run tests/unit/title-map-mode.test.ts tests/unit/use-game-settings.test.ts tests/unit/game-app-item-progress.test.ts tests/unit/edition-app.test.ts
pr_gate
npx playwright test tests/e2e/game-settings.spec.ts tests/e2e/items.spec.ts tests/e2e/capital-region.spec.ts --project=desktop-chromium
npx playwright test tests/e2e/{items,text-wrapping,turn-result-card,ui-pop-turn-moments,accessibility}.spec.ts --project=phone-chromium --grep @layout
```

### PR4 (`feature/item-dialog-confirmation`)

| Step | Title | Visible | LOC (impl + test) |
|---|---|---|---|
| 4.1 | Discard select → confirm; migrate `rollOnce` and direct callers | **yes** | ~45 + 55 |
| 4.2 | PC choice dialogs 560px; ConfirmDialog 380px | **yes** | ~10 + 30 |

#### Step 4.1 — Discard
Files: `src/features/game/components/DiscardChoice.tsx`, `ItemCard.tsx` (footer radio slot if
not already expressible), `src/styles.css` (scrolling candidate list, reachable footer),
`tests/e2e/support/app.ts` (`rollOnce`: select the last radio — same candidate as before —
then click the 「…を捨てる」 confirm, wait for the committed turn).
Each radio has an accessible name from its card.
Tests (RED first): `tests/unit/item-controls.test.ts` — no radio checked, confirm disabled;
selecting does not dispatch; with two candidates of the same kind, selecting the second and
confirming dispatches its exact instance ID; label 「<name>を捨てる」 follows the selection.
Move the forced-close test's focus target from the old first button to an enabled radio. Migrate direct callers keeping their
first/last candidate choice: `items.spec.ts`, `ui-pop.spec.ts`, `ui-pop-turn-moments.spec.ts`,
`turn-result-card.spec.ts`, `rules-guide.spec.ts`, `tests/unit/game-app-turn-moments.test.ts`,
`tests/unit/item-card.test.ts` if it asserts the old label. Extend the existing reload case in
`items.spec.ts`: select, reload, then no selection, confirm disabled, Escape still blocked.
```bash
step_gate
npx vitest run tests/unit/item-controls.test.ts tests/unit/item-card.test.ts tests/unit/game-app-turn-moments.test.ts
npx playwright test tests/e2e/{items,rules-guide,turn-result-card,ui-pop,ui-pop-turn-moments,resume,first-play-coach,first-play-hints}.spec.ts --project=desktop-chromium
npx playwright test tests/e2e/{items,turn-result-card,ui-pop-turn-moments}.spec.ts --project=phone-chromium --grep @layout
grep -rn "このアイテムを捨てる" src tests && exit 1 || true
```

#### Step 4.2 — PC choice widths
Files: `src/features/game/components/ItemUseDialog.tsx` (`item-dialog--choice`),
`src/styles.css` (rule in section 2).
Tests: `tests/e2e/text-wrapping.spec.ts:617` — replace `rawLineCount > 1` with: route dialog
560px wide at 1280x800 and the longest guidance contained (one or more lines); 320px wrapping
check kept. `items.spec.ts` direction dialog 560px at desktop; one existing new-game confirm in
`title-save-ux.spec.ts` asserts 380px.
```bash
step_gate
pr_gate
npx playwright test tests/e2e/{text-wrapping,items,title-save-ux}.spec.ts --project=desktop-chromium
npx playwright test tests/e2e/text-wrapping.spec.ts --project=phone-chromium --grep @layout
```

Total estimate ≈ 435 impl + 365 test ≈ **~800 LOC** (Codex plan 710; +6 from validation fixes).

## 7. Intentional test changes

| Existing test | New assertion |
|---|---|
| `turn-result-card.spec.ts` 568x320 (FOLLOW_VIEWPORTS) | side-panel result, marker beside the panel |
| `text-wrapping.spec.ts` short-landscape slots | full labels in 56px slots at 640x360 / 667x375 |
| `text-wrapping.spec.ts:16-17,150-232,324-346` 252px budget, 3 empty slots | fixed `min(312, 45%)` panel, collapsed line, hidden measurable slot 0, 56px populated row, dice offset 91px ±1px |
| `first-turn-notice` / `save-status` (`toBe(252)`), `first-play-coach` / `first-play-hints` (`≤ 252`) | fixed panel vs viewport cap; notice/fit/dice checks kept |
| `text-wrapping.spec.ts:536-580` HUD breakpoint isolation | 3-row stats placement (direction col 2 row 3; progress/proximity col 3-4) |
| `hud-progress-feedback.spec.ts` phone proximity two lines / 34px | one 18px visible count line; trend in accessibility tree |
| `item-controls.test.ts:845-895`, direct discard callers, `rollOnce` | 4 radios + one confirm; selection alone leaves discard pending |
| `text-wrapping.spec.ts:617` `rawLineCount > 1` at 1280x800 | 560px route dialog, guidance contained |

DESIGN.md rows (dry-run input `.claude/logs/design-input-phone-layout-and-map-follow.json`) are
applied by the lead after approval; per-PR subsets at each PR's last step.

## 8. Risks

- **PR1**: one query contract across CSS and three TS mirrors — a missed block leaves 568x320
  half-portrait; mitigated by a single constant set and the 568x320 accessibility case.
  Safe-area insets / expanded attribution shrink the lottery strip; verify actual rectangles with
  the longest labels. 640x360 panel narrows 440→416px (check landscape text-wrapping cases).
  Overview moves 156→106px on every layout: obstacle-measuring code adapts; fixed-offset tests
  (toast/hint/pill at 84px) re-run.
- **PR2**: the 312px value trades map space for keeping one optional row visible (see section 10
  question 1). Font metrics in WebKit CI may differ by a few px; the dice ±1px invariant is the
  hard check. Hidden slot-0 geometry is coupled to the populated strip; assert both rectangles
  and the publication boundary so a fade cannot pass silently. Supersedes the DESIGN.md Issue #70
  252px row.
- **PR3**: preview close or a queued layout effect could overwrite the explicit recenter; assert
  after effects settle. Persisting ON changes the 2026-11-08 "manual OFF is per-play only" row for
  users with a stored OFF (user-approved).
- **PR4**: `rollOnce` is suite-wide; migrate it in the same commit as the dialog. Callers must
  keep their first/last choice.
- Blast radius: phone and short-landscape gameplay layout, map overview controls, lottery card,
  item dialogs. No engine, save, settings-format or data change.

## 9. Validation

Codex Sol (low effort, read-only), static review only (no Playwright/Vitest run).

| Round | Verdict | Response | Changes applied |
|---|---|---|---|
| 1 | NEEDS_REVISION | `.claude/logs/codex/20261130T032159Z-plmf-validate-1.md` | 1.1 all three 568x320 `turn-result-card` uses (drop from the two pill-only loops), `height` + `max-height` override, rotation settles lateral padding; 1.3 both-axis fit filter; 2.1 empty-inventory variant of `route-rapid-pickup` and centre comparison, state-aware replacement of the 252 assertion; 2.2 subpixel tolerance, dice at scroll origin and menu reachability when capped; 3.2 preview-fit ownership cleared on explicit recenter, duplicate-ease guard, stored-OFF seed, live-column switch; 4.1 radio accessible names, duplicate-kind instance ID, select-then-reload, forced-close focus target; `git diff HEAD --check` |
| 2 | NEEDS_REVISION (1 item) | `.claude/logs/codex/20261130T032502Z-plmf-validate-2.md` | all round-1 items resolved, no new blocking issues; the only open item was the portrait/landscape breakpoint complement — fixed with Codex's exact predicate `(max-width: 600px) and (height > 500px)` (section 2). Not re-run a third time (one re-validation per the lead's brief) |

Final state: every validation finding is addressed; the last change is Codex's own predicate,
applied verbatim. Non-blocking notes from round 2: none.

Lead revisions applied before validation (pushback on the Codex architecture/plan):
- **R1'** phone panel height: the architecture proposed `min(246px, 45%)` (+134px map, but
  effect chips and staged summary would scroll and push メニュー below the fold, needing a
  sticky dice); the plan pass, told to keep every optional row visible, answered `min(370px,
  45%)` (+9.8px only). Lead default `min(312px, 45%)`: core rows + one optional row (≤ 58px)
  visible without scrolling, +67.8px map at 390x844. Presented to the user as question 1.
- **R6** narrow-landscape panel height `calc(100% - 16px)` (304px at 568x320) instead of shaving
  padding to fit 238px into the 240px 75vh cap (2px margin was too fragile for CI fonts).
- Step 1.2 third-button footprint verified from the measured column (no test-only placeholder).
- Discard step adds a stale-label grep gate and keeps first-play coach/hints specs in its run.

## 10. Open points for the user

1. Phone panel height (fixed, dice still in every case): **312px** (default, +68px map; staged
   + chips together scroll), **254px** (+126px; any staged/chips row scrolls), or **370px**
   (+10px; nothing scrolls). Note: in a fixed-height panel, collapsing the empty inventory does
   not shrink the panel by itself — it removes the empty slot boxes; the height gain comes from
   the chosen fixed value, the 3-row stats and the side-by-side populated inventory.
2. Phone proximity loses its trend line (「近づいた」 etc.) visually in portrait; count stays.
