# Implementation plan: v1 visual redesign

Brief: `.claude/docs/research/feature-v1-visual-redesign-brief.md`
Scan: `.claude/docs/research/feature-v1-visual-redesign-codebase.md`
Boards: `.claude/logs/design/v1/` (HTML), `.claude/logs/screenshots/v1-design/` (PNG)

Four PRs into `develop`, in order. All of them edit `src/styles.css`, so they run
serially. Each step ends with its unit tests, typecheck, and the affected
Playwright specs on desktop Chromium and phone `@layout`.

## Step 0. Base
Merge `feature/v1-launch-decisions` into `develop` through a PR (needs the user's
go), then branch from `develop`.

## PR 1: cards and icons (#166), branch `feature/v1-cards-icons`
1. **Tone surfaces.** Tokens for good (light green, dark-green border), bad (dark
   red, white text), neutral (cream). Apply to toast, item card, slots, effect chips
   and their card, discard choice, pickup moment, rules item list. Replace the
   one-sided borders on toast, first-play hint, item card, and arrival card.
2. **Icons.** Redraw the 13 `ItemIcon` SVGs from F15 on white tiles; keep the
   `ItemIcon` props so its seven callers do not change.
3. **`public/privacy.html`** palette per R6.
Tests: contrast of every tone pair (`uiContrast`), no visible 有利/不利 tag, the
tone in accessible text, icon set completeness, 18px rendering inspected.

## PR 2: play panel (#168), branch `feature/v1-play-panel`
4. **Pure models + unit tests.** `routeRail.ts`, the strip's name split, the
   station-name size step, structured proximity (words only for assistive text).
   Rail input is the *published* `turnDisplay.progress` and `ride`, so an unrevealed
   lottery direction never shows as an arrow or a trend colour. Circular lines wrap
   and always end in an arrow; linear lines stop at the service end. A repeated
   station id is already rejected by the engine's network build.
5. **Desktop HUD.** Strip, rail, station row with pill, 30 cells, dice + small skip,
   slots, chips, previous-turn row, numbers row, log/menu. `.game-panel` becomes a
   non-scrolling shell (top-left, 328px, content height, `max-height`) around one
   `.game-panel__body` scroller; every `panelRef.scrollTop` / `closest(".game-panel")`
   scroll (`GamePanel` log reveal and mount, `TurnLogDrawer.revealInPanel`) moves to
   that scroller. Move the lottery-flight and coach refs.
6. **Phone HUD.** One-row strip, compact station/progress, 52px dice, 44px slots and
   menu. Float stack above the panel; menu and log open upward with their own
   scroller. In the same step: register the float stack as an obstruction for follow
   padding, adjustment preview, turn moments, and hints; observe its show, hide, and
   resize; keep the existing follow guards (same key, follow off, preview open) so a
   refit cannot loop. The float stack gets the panel's `inert` during roll
   adjustment; if the pill disappears while focused, focus goes to the visible menu
   trigger. Replace 312px / 45% in CSS, `mapConfig.ts`, and the test helpers together.
7. **Short landscape.** Phone panel at `min(392px, --short-side-panel-width)`; menu
   switching and focus transfer for this layout; follow and overview padding use the
   measured side panel at every short-landscape width (today 844x390 pads the bottom,
   only <=600px pads the side).
8. **Neighbours check.** Coach, first-play hints, roll-adjustment sheet, item card,
   turn moments at 1280x800, 390x844, 320x568, 844x390, 568x320.
Tests: dice rect unchanged across all states; chips + staged item + save failure
together at 320x568; open log across rotation and Escape; floats inert during roll
adjustment; follow camera settles after a float appears; rail hides the direction
until the reveal; rail units for the circular seam, both service ends, unknown direction.

## PR 3: title (#167, #182), branch `feature/v1-title-ticket`
9. **Ticket.** Layout for PC, tablet and phone portrait, landscape; new copy in
   `editions/registry.ts`; resume button with sub-line; delete button with trash
   icon, separated at the bottom; all save and loading states inside the ticket.
10. **Map framing.** `GameApp` and both `EditionApp` title paths (loading, data
    failure) pass the ticket element to `RailwayMap`, which observes it on mount,
    resize, and return from rules/credits, then refits. Bounds use the drawn line
    coordinates plus line width and the pin and label overhang. One-side padding;
    symmetric framing when the area left after padding is under 160px on a side.
11. **Title-only drawing.** Thick loop as its own layer and the 新橋 pin, independent
    of the progress layers; re-created after a style reload; removed for game and clear.
Tests: drawn loop and pin do not intersect the ticket at the drawn sizes; refit after
resize, save deletion, and return from rules/credits; restored after a style reload;
absent in game and clear; delete still asks for confirmation.

## PR 4: rules and credits (#181), branch `feature/v1-wide-guide`
12. **Wide layout.** Shared `RulesGuide` layout above 600px: side contents list, text
    column with a line-length cap, two-column items; tablet portrait per R4. Same
    size in title and dialog. Credits per R5. Phone CSS untouched.
13. **Docs and closing.** `docs/manual`, DESIGN.md, screenshots of every board
    size, issue checklist for the release PR (`Closes #166 #167 #168 #181 #182`).

## Undrawn states (decided here, shown to the user at approval)
- Phone menu and log open upward from the panel top and scroll inside; the dice stay.
- Landscape menu opens over the map to the right of the panel.
- Staged item (選択中): under the slots on desktop, floating above the panel on phones.
- Phone float order from the panel up: effect chips, save warning or staged item,
  previous-turn pill. When space is short the pill goes first; its content is in the log.
- Goal guidance (all 30 done, 「新橋へ」) replaces the pill and keeps the cells full.
- Desktop save failure: yellow row at the bottom of the panel, below the dice.
- Title loading, load error, invalid save, and completed save (「クリア結果を見る」)
  use the ticket's button area with the same button styles.
- Clear screen: only the shared icons and surfaces change.

## Verification per PR
`npm run typecheck`, `npm test`, `npm run build`, affected E2E, then CI: branch push
runs Chromium, the PR runs the full matrix. Then `verify_delegation.py --base develop`
and a read of the full diff. The PR body lists every re-specified assertion with its
old and new value.

## Plan check
Codex (Sol, read-only, 2026-12-23): NEEDS_REVISION with six findings. All six are
folded in: overlay measurement and focus/scroll migration moved into steps 5-7,
short-landscape camera padding, ticket observation, title-only layers, rail input
and ends, and the extra tests.
