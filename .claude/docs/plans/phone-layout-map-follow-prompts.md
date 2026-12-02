# Implementation prompts: issue #71 (phone layout, 現在地 follow, item dialogs)

Plan: `.claude/docs/plans/phone-layout-map-follow-plan.md` (authoritative). Handoff:
`.claude/docs/plans/phone-layout-map-follow-handoff.md`. Each prompt is run with:

```bash
PATH="$HOME/.nvm/versions/node/v24.21.0/bin:$PATH" python3 .claude/skills/_shared/codex_consult.py \
  --prompt-file <this section saved to .claude/logs/codex/prompt-plmf-s<step>.md> \
  --label plmf-s<step-with-dashes, e.g. 1-1> --model "${CODEX_MODEL_LUNA:-gpt-6-luna}" \
  --config model_reasoning_effort=xhigh --sandbox danger-full-access --timeout 2400 \
  --caller lead
```

## Common contract (prepend to every step prompt)

- Repo `/home/yuulis/yamanote-line-sugoroku`, branch already checked out; do NOT commit, push,
  switch branches, or edit files outside the step's file list (plus the tests it names).
- Read first: the plan sections "2. Architecture", "3. Shared step gates", and your step;
  `.claude/rules/coding-principles.md`, `.claude/rules/testing.md`.
- Presentation only: engine, RNG, rules, `SAVE_VERSION`, settings format, `public/data` unchanged.
- Tests: RED first where the plan says so. Never delete, skip, or loosen an assertion to pass;
  the plan's section "7. Intentional test changes" lists the only allowed rewrites. Keep the
  test scope lean (what the step lists, nothing extra).
- No magic numbers in TS: named constants. Files stay under the line caps in `step_gate`.
- Shell: WSL2 — never `pkill -f`; stop servers by PID. Run the step's acceptance block with
  `set -e` and report its real output.
- Output (English): `## Changes Made` (file: summary), `## Tests` (added/changed), `## Validation
  Results` (each command + pass/fail + counts), `## Deviations from plan`, `## Remaining Risks`.

## Step 1.1 — Narrow landscape uses the side panel

Implement plan Step 1.1 exactly ("### Step 1.1 — Narrow landscape uses the side panel" and the
"Breakpoints (PR1)" / "Side panel (PR1)" rows of section 2):

- Add the three gameplay media-query constants to `src/features/map/mapConfig.ts`; switch the
  gameplay CSS blocks in `src/styles.css` to the same strings (width-only title / rules / clear
  screen / image share keep `PHONE_MEDIA_QUERY`; split shared blocks where needed).
- Narrow short landscape (568x320 class) gets the side panel: width
  `min(440px, calc(100vw - 224px - safe-left - safe-right))` shared with toast/hint offsets,
  `height` and `max-height` both `calc(100% - 16px)`.
- TS mirrors: `GamePanel` `isPhone` uses the portrait query (keep file net-flat);
  `RailwayMap` attribution compact top-left in both compact layouts; `railwayMapCamera` adds
  narrow-landscape left-panel + right-control clearance for follow and network fit, and measured
  padding edges in `cameraLayoutKey` so rotation re-composes.
- Do not touch `TurnMomentHost` (Step 1.3), slot heights / map controls (Step 1.2).
- Tests: RED-first narrow-landscape case in `tests/unit/map-camera.test.ts`; the three 568x320
  changes in `tests/e2e/turn-result-card.spec.ts` as the plan states; extend the compact
  `@layout` describe in `tests/e2e/accessibility.spec.ts` with 568x320 (dice fully in viewport,
  idle panel not scrolling, overview not overlapping the panel, portrait→landscape rotation keeps
  disclosure focus and settles lateral camera padding).
- Screenshots: BEFORE implementing, capture idle turn-0 shots at 568x320, 640x360, 667x375 and
  390x844 to `.claude/logs/screenshots/issue71-s1.1-before-<viewport>.png`; after implementing,
  capture the same to `issue71-s1.1-after-<viewport>.png` (scratch capture script outside
  `tests/`, e.g. in `.claude/logs/`).
- Acceptance: the Step 1.1 bash block of the plan (with `step_gate` defined as in section 3).

## Step 1.2 — Slots and map controls

Implement plan Step 1.2 exactly ("### Step 1.2 — Slots and map controls" and the "Side panel
(PR1)" / "Map controls (PR1)" rows of section 2). Step 1.1 is committed (`e2a4fc7`): the three
gameplay media queries live in `src/features/map/mapConfig.ts` and `src/styles.css`; reuse them.

- `src/styles.css` only (plus tests): short-side slots `.item-slot__button, .item-slot--empty
  { height: 56px }` so the 出目調整 / 方向指定 / 路線指定 labels are no longer clipped at
  667x375 / 640x360 (icon 28px and 14.4px label kept); compact zoom group = two 44px targets;
  `.map-overview` 70px wide, 44px buttons, 4px gap, `top: calc(106px + safe-top)` on every layout
  so a future third button ends at y≈246; 84px right reservation also applied to compact
  toasts/hints.
- Do not add the third button (PR3) and do not touch `TurnMomentHost` / lottery (Step 1.3).
- Tests: `tests/e2e/text-wrapping.spec.ts` landscape cases — slot label `clientHeight >=
  scrollHeight` at 640x360 and 667x375; no idle panel overflow at 568x320; overview bottom + 48px
  (future third button) clear of zoom and panel at 568x320 / 640x360 / 667x375 and 390x844,
  computed from the measured column (no placeholder DOM). Update any existing assertion that
  pinned the old 156px overview top only if it is listed in plan section 7; otherwise report it.
- Screenshots: before implementing capture 568x320, 640x360, 667x375, 390x844 and 1280x800
  (turn 0, and one with an item in a slot if the existing E2E fixtures make that cheap) to
  `.claude/logs/screenshots/issue71-s1.2-before-<viewport>.png`; after implementing the same to
  `issue71-s1.2-after-<viewport>.png` (scratch capture script under `.claude/logs/`).
- Acceptance: the Step 1.2 bash block of the plan (with `step_gate` defined as in section 3).

## Step 1.3 — Short-side lottery board

Implement plan Step 1.3 exactly ("### Step 1.3 — Short-side lottery board" and the "Lottery
(PR1)" row of section 2). State after Steps 1.1–1.2 (HEAD `951c7b6`):

- Side-panel width is the CSS token `--short-side-panel-width` in `src/styles.css`: 601px+
  short landscape keeps `min(440px, calc(100vw - 192px))` (640x360 stays 440px, NOT 416px as the
  plan table says; 601x375 → 409px); narrow landscape (568x320) uses the 224px formula (344px).
  Measure the panel / zoom / overview / attribution rects at runtime; never hard-code widths.
- `.map-overview` starts at 106px with 44px buttons and 4px gap; reserve a 3-button footprint
  (third button ends ≈ y 246) as the plan says.
- Short-landscape open-log budget is tight (lottery line ~4.7px inside the 75vh panel at 667x375;
  see the `.game-panel__turn-facts` comment). Do not grow in-panel content.

Work:
- `src/styles.css`: short-side `.lottery-reveal` stacked 144px variant, 14px text floor, frames
  and sizers sized consistently; split long-name sizing from the width-only rule.
- `src/features/game/components/TurnMomentHost.tsx`: short-side minimum fit scale 0.8 (named
  constant); region choice subtracts panel, zoom, 3-button overview footprint and attribution;
  then the existing alternate regions; then the existing HUD + announcement fallback (no card).
  Pass the final scale to settle. Reveal deadlines, publication and pickup geometry unchanged.
- Tests: RED first `tests/unit/lottery-board-fit.test.ts` (only regions that fit the measured
  board on both axes at 0.8 are ranked; alternate region chosen; too small → no card). Extend the
  existing `@layout` lottery case in `tests/e2e/ui-pop-turn-moments.spec.ts`: smallest visible
  board text ≥ 11.2px and no overlap with controls/panel at 568x320, 640x360, 667x375.
- Screenshots: before implementing, capture a lottery reveal mid-sequence at 568x320, 640x360,
  667x375 and 1280x800 to `.claude/logs/screenshots/issue71-s1.3-before-<viewport>.png`; after,
  the same as `issue71-s1.3-after-<viewport>.png` (scratch script under `.claude/logs/`).
- Acceptance: the Step 1.3 bash block of the plan, PLUS (Step 1.2 missed a regression here):
  `npx playwright test tests/e2e/accessibility.spec.ts tests/e2e/map-visual.spec.ts tests/e2e/text-wrapping.spec.ts --project=desktop-chromium --grep @layout`

## Step 1.3 follow-up — narrower side panel so 640x360 shows the board

The Step 1.3 changes are uncommitted in the working tree (TurnMomentHost.tsx, styles.css,
lottery-board-fit.test.ts, ui-pop-turn-moments.spec.ts). Keep them and amend. User decision
(2026-12-01): at 601–660px short landscape the lottery card must appear (no card-less fallback at
640x360), by narrowing the side panel as the original plan intended.

1. `src/styles.css`: make `--short-side-panel-width` use
   `min(440px, calc(100vw - 224px - env(safe-area-inset-left, 0px) - env(safe-area-inset-right, 0px)))`
   for EVERY short side-panel layout (640x360 → 416px, 601x375 → 377px; 667x375 stays 440px).
   Keep the single token; drop the 601px+ override and fix its comment.
2. That narrowing previously failed CI `tests/e2e/map-visual.spec.ts` "30 of 30 return guidance"
   at 601x375: `fitsOnOneLine(guidance)` false for the short wording 「あとは新橋へ」
   (line ~609). Find the root cause (which grid cell / width constrains `.target-progress--guidance`
   in short landscape) and fix it in CSS so the short wording fits on one line at 601x375 and
   667x375, without changing the wording, the stats/dice geometry assertions, or the test.
3. `tests/e2e/ui-pop-turn-moments.spec.ts`: 640x360 must now show the board (≥ 0.8 scale, text
   ≥ 11.2px, no overlap); remove the 640px no-fit expectation from the E2E loop (keep the unit
   test's no-fit case). Restore the assertion the rewrite dropped for 320x568: after
   `resumeLotteryBoard` / `advanceLotteryFlip` / `advanceLotterySettle`, `expect(board).toHaveCount(0)`.
4. Re-capture `issue71-s1.3-after-<viewport>.png` for 568x320, 640x360, 667x375, 1280x800, and add
   601x375 with the 30/30 guidance visible if cheap (else 601x375 turn 0).

Acceptance (set -e, report real output):
```
step_gate
npx vitest run tests/unit/lottery-board-fit.test.ts tests/unit/turn-moment-components.test.ts tests/unit/map-camera.test.ts
npx playwright test tests/e2e/ui-pop-turn-moments.spec.ts tests/e2e/map-visual.spec.ts tests/e2e/accessibility.spec.ts tests/e2e/text-wrapping.spec.ts tests/e2e/turn-result-card.spec.ts tests/e2e/ui-pop.spec.ts --project=desktop-chromium --grep @layout
npx playwright test tests/e2e/ui-pop-turn-moments.spec.ts --project=phone-chromium --grep @layout
```

## Step 1.3 follow-up 2 — keep the current line name readable

The follow-up landed (uncommitted): single `--short-side-panel-width` token, lottery board at
640x360, and a 601px+ short-landscape stats grid
`grid-template-columns: auto minmax(0, 1.35fr) auto minmax(0, 0.65fr)` so 「あとは新橋へ」 fits.
The lead removed the screenshot-writing code Codex had put inside
`tests/e2e/ui-pop-turn-moments.spec.ts` (screenshots belong in a scratch script under
`.claude/logs/`, never in `tests/`); do not re-add it.

Regression found by the lead: that grid shrinks the fourth column, so the 乗車中 value 「JY 山手線」
is now ellipsized: 667x375 shows 「山…」 (before this step it showed 「山手線」 in full,
`issue71-s1.3-before-667x375.png`), 640x360 「山…」, 601x375 「山.」.

1. Find a CSS layout for the short-landscape `.game-panel__stats` (601px+ and, if it is the same
   grid, the 568x320 narrow landscape) where BOTH hold at 601x375, 640x360 and 667x375:
   the 乗車中 line name 「山手線」 is not ellipsized (`scrollWidth <= clientWidth` on the name, or
   the existing ellipsis helper), at turn 0 and turn 1; and the 30/30 guidance 「あとは新橋へ」
   still passes `fitsOnOneLine` in `tests/e2e/map-visual.spec.ts`. Keep the three-row stats,
   the dice/slot geometry and the panel width token. Do not change wording or the badge markup.
   Candidate directions (your call, justify it): let the guidance span the free columns
   (`grid-column` span) instead of re-weighting the tracks; size tracks by content
   (`max-content` for labels) instead of fr ratios. If 601x375 genuinely cannot satisfy both,
   stop and report the measured widths instead of compromising either.
2. Add a `@layout` assertion (desktop project; extend an existing short-landscape test in
   `tests/e2e/map-visual.spec.ts` or `tests/e2e/text-wrapping.spec.ts`, whichever already
   measures the stats HUD) that the 乗車中 line name is not ellipsized at 601x375, 640x360,
   667x375. Do not assert it at 568x320 (known, out of scope).
3. Re-capture with a scratch script under `.claude/logs/` (not in `tests/`):
   `issue71-s1.3-after-{601x375,640x360,667x375}.png` at turn 1 (lottery mid-flip is fine) and
   `issue71-s1.3-after-601x375-guidance.png` showing the 30/30 guidance if cheap.

Acceptance (set -e, report real output; run Playwright with `--workers=1` if two workers time out):
```
step_gate
npx vitest run tests/unit/lottery-board-fit.test.ts tests/unit/turn-moment-components.test.ts tests/unit/map-camera.test.ts
npx playwright test tests/e2e/ui-pop-turn-moments.spec.ts tests/e2e/map-visual.spec.ts tests/e2e/accessibility.spec.ts tests/e2e/text-wrapping.spec.ts tests/e2e/turn-result-card.spec.ts tests/e2e/ui-pop.spec.ts --project=desktop-chromium --grep @layout
```

## Step 2.1 — Inventory collapse (Claude subagent)

From Step 2.1 on, the user asked for Claude subagents only (2026-12-02): run this with
`general-purpose-opus`, and the subagent must not call Codex (`codex_consult.py`, `codex-debugger`,
`/codex:*`). The Common contract above still applies. Branch `feature/phone-portrait-panel` (from
develop `6c411f8`, PR1 merged).

Implement plan Step 2.1 exactly ("### Step 2.1 — Inventory collapse" and the "Inventory (PR2)" row
of section 2; section 7 lists the allowed `text-wrapping.spec.ts` budget rewrite):

- `src/features/game/components/InventoryPanel.tsx`: an empty modifier derived from the
  *published* (reveal-gated) inventory, not the engine state; the header reads 「持ち物 0/3」 when
  empty; slot refs and the header ref keep their identity and stay mounted.
- `src/styles.css`, phone portrait only (`PHONE_PORTRAIT_MEDIA_QUERY` blocks): empty = one 18px
  line; populated = label beside a 56px slot strip; while empty the slot strip stays mounted,
  absolutely positioned at the populated strip's coordinates, `visibility: hidden` (out of the
  visual and accessibility flow, still measurable) so the first pickup flight lands on `slots[0]`
  and the populated slot appears at the flight destination. Desktop and short landscape unchanged.
- Do NOT do Step 2.2 (panel height `min(312px,45%)`, 3-row stats, trend line): keep the current
  outer panel height.
- Tests (plan Step 2.1): an empty-inventory variant of the `route-rapid-pickup` fixture in the
  slot-flight `@layout` case of `tests/e2e/ui-pop-turn-moments.spec.ts`, comparing the sampled
  flight endpoint centre with the hidden slot-0 centre and the published slot-0 centre (keep the
  populated-strip and header-flight runs). In `tests/e2e/text-wrapping.spec.ts` replace only the
  unconditional 252 content-budget assertion with state-aware expectations (collapsed line when
  empty; three slot nodes always mounted — DOM count vs visibility distinguished) under the
  current outer height.
- Screenshots: before implementing, capture 390x844 and 320x568 idle turn 0 (empty inventory)
  and one with an item in a slot to `.claude/logs/screenshots/issue71-s2.1-before-<name>.png`;
  after, the same as `issue71-s2.1-after-<name>.png`. Use a scratch spec + config under
  `.claude/logs/issue71-s2.1/` (pattern: `.claude/logs/issue71-probe/probe.config.ts`), never
  screenshot code inside `tests/`.
- Acceptance: the Step 2.1 bash block of the plan (`step_gate` as in section 3), plus
  `npx playwright test tests/e2e/text-wrapping.spec.ts tests/e2e/ui-pop.spec.ts tests/e2e/hud-layout.spec.ts --project=desktop-chromium --grep @layout`
  (desktop must be unchanged). Run Playwright alone (no parallel heavy jobs); `--workers=1` is
  fine if two workers time out.
