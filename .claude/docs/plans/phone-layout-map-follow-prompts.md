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

## Step 2.2 — Fixed phone panel and 3-row stats (Claude subagent)

Run with `general-purpose-opus`; no Codex in any form. Common contract above applies. Branch
`feature/phone-portrait-panel`, Step 2.1 committed (`8321d1e`).

Implement plan Step 2.2 exactly ("### Step 2.2 — Fixed panel and stats", section 2 rows "Phone panel
(PR2)", "Stats (PR2)", "Inventory (PR2)", section 7 rows for the tests named there):

- `src/styles.css` phone portrait: panel `height` and `max-height` `min(312px, 45%)`, padding 5px
  top/bottom; tracks stats 86 (18/34/34) · actions 56+2 · inventory 18 empty / 56 populated · one
  optional row ≤ 58 (staged summary or effect chips) · closed menu 44 bottom-aligned with the slack
  above it; dice at panel top + 91px (±1px) in every state; normal scrolling when the 45% cap
  binds (320x568 → 255.6px) or staged + chips co-occur (no sticky mechanism).
- Stats 4 rows → 3: row 1 現在駅 · ターン数; row 2 乗車中 full width (2-line clamp kept); row 3
  進行方向 (col 2, 2-line) beside stacked 踏破区間 (16px) + proximity count 「山手線まで N駅」 (18px).
  Phone portrait hides the proximity trend line visually only (markup / accessibility tree,
  desktop and landscape unchanged); 出目 stays out of the phone grid.
- `GameHud.tsx` only if CSS cannot target the compact count; `GamePanel.tsx` only net-flat (it is
  at its 843-line cap).
- State after 2.1 you must keep: the empty inventory collapse and hidden measurable slot 0;
  `first-turn-notice` / `save-status` already assert a state-aware 196/234 budget (pulled forward
  in 2.1) — now replace those, and `first-play-coach` / `first-play-hints` `≤ 252`, with the shared
  fixed-panel expectation (panel = `min(312, 0.45 × vh)` with the existing subpixel tolerance);
  `ui-pop.spec.ts` effect-chip light dismiss already taps the map 40px above the panel (keep it).
- Tests per plan Step 2.2 (text-wrapping phone HUD budget: panel size, dice offset 91 at scroll
  origin, menu reachable by scrolling at 320x568, dice ±1px across idle / first pickup / 3 items /
  staged / chips / save warning, long-name fixtures within the 2-line clamp at 320px, one 390x844
  case with 3 items + chips and the menu trigger in view without vertical overflow;
  hud-progress-feedback phone proximity = one visible 18px count line, trend still in the
  accessibility tree; text-wrapping "HUD breakpoint isolation" stats row/column checks).
- Screenshots: before/after at 390x844 and 320x568 — idle, one item, 3 items + chips — to
  `.claude/logs/screenshots/issue71-s2.2-{before,after}-<name>.png` with a scratch spec/config
  under `.claude/logs/issue71-s2.2/` (never in `tests/`).
- Acceptance: the plan's Step 2.2 bash block (`step_gate`, `pr_gate` from section 3), plus
  `npx playwright test tests/e2e/ui-pop.spec.ts tests/e2e/ui-pop-turn-moments.spec.ts tests/e2e/hud-layout.spec.ts --project=phone-chromium --grep @layout`.
  Run Playwright alone; `--workers=1` if two workers time out.
- Do not record DESIGN.md (the lead does it at PR merge).

## Step 2.2 fix — short goal guidance on phone portrait (Codex)

User decision (2026-12-02): back to Codex subagents; option 1 for the guidance. Step 2.2 (Claude
Opus) is uncommitted in the working tree on `feature/phone-portrait-panel`; keep it and amend.

Failure (lead's full phone `@layout` run): `tests/e2e/map-visual.spec.ts:574` "30 of 30 return
guidance" at 320x568 — `fitsOnOneLine(guidance)` false: in the new 3-row phone stats the 踏破区間
cell is half width (~139px at 320px) and 「30/30 新橋に着けばクリア」 ellipsizes.

1. `src/styles.css`: in phone portrait (the `PHONE_PORTRAIT_MEDIA_QUERY` block), show the short
   wording 「あとは新橋へ」 (`.goal-guidance__short`) and visually hide `.goal-guidance__full` the
   same way the short-landscape block does (the full sentence stays the accessible text / title;
   the short span stays `aria-hidden`). Keep the numeric value whole. Pick the font size so it
   fits at 320px with margin for CI fonts (the short-landscape rule uses 12px). Update the base
   comment "shown only in the short-landscape HUD". Desktop unchanged.
2. `tests/e2e/map-visual.spec.ts` "30 of 30 return guidance": the per-viewport flag must now
   expect the short wording on phone portrait (320x568 on the phone project) as well as short
   landscape, and the full wording on desktop 1280x800; every other assertion unchanged
   (geometry, one-line fits for guidance and value, accessible text, `aria-hidden`). Rename the
   flag to say what it means (e.g. `compactWording`).
3. Acceptance (set -e, real output):
```
step_gate
npx playwright test tests/e2e/map-visual.spec.ts tests/e2e/hud-progress-feedback.spec.ts tests/e2e/text-wrapping.spec.ts --project=phone-chromium --grep @layout
npx playwright test tests/e2e/map-visual.spec.ts tests/e2e/hud-progress-feedback.spec.ts --project=desktop-chromium --grep @layout
```
4. Capture `.claude/logs/screenshots/issue71-s2.2-after-320x568-goal-guidance.png` with a scratch
   spec under `.claude/logs/issue71-s2.2/` (pattern: `.claude/logs/issue71-s2.2/shots.config.ts`),
   never in `tests/`.

### Step 2.2 fix — retry (lead rejection of the first attempt)

The first attempt (uncommitted, in the tree) shrinks `.goal-guidance__short` to **5px** at 320px
because the space beside 「30/30」 is only ~36px (`issue71-s2.2-after-320x568-goal-guidance.png`
shows unreadable text). Rejected: visible guidance must be **≥ 11px** (the phone count line's
size) at 320x568, on one line, not ellipsized.

Redo it so the short wording 「あとは新橋へ」 gets real width. Direction (your call, justify it with
measurements): in phone portrait, row 3's right cell is 踏破区間 (16px, top) above an 18px line
that holds the proximity count 「山手線まで N駅」. While the guidance is shown (30/30, before the
goal), put the guidance on that lower 18px line spanning the cell (or otherwise below the value)
instead of beside 「30/30」; check whether the proximity count can coexist at that moment (on the
Yamanote line at 30/30 it may be absent) and keep both readable if it can. Markup changes in
`GameHud.tsx` (or wherever the guidance renders) are allowed if CSS alone cannot place it; keep
`GamePanel.tsx` net-flat. Keep: panel `min(312px,45%)`, stats 18/34/34, dice at +91px, the full
sentence as accessible text/title, short span `aria-hidden`, desktop and short landscape unchanged.
In `map-visual.spec.ts` keep the existing geometry assertions (progress slot / stats container /
dice unchanged across the 30/30 publication) and the one-line checks; add an assertion that the
visible guidance font size is ≥ 11px on compact layouts. If the geometry assertion genuinely
cannot hold with the guidance on the lower line, stop and report the measurements instead.

Acceptance: as above, plus re-capture `issue71-s2.2-after-320x568-goal-guidance.png` and add a
390x844 one.

## Step 3.1 — `resumeFollowing` settings action (Codex)

Branch `feature/map-resume-follow` from develop `5820d55` (PR1 #150 and PR2 #151 merged).
Implement plan Step 3.1 exactly ("#### Step 3.1 — Settings action" in section 6 and the follow /
現在地 rows of section 2), TDD:

- RED first in `tests/unit/use-game-settings.test.ts`: stored follow OFF → `resumeFollowing()` →
  ON with exactly one storage write; already ON with a transient stop (`stopFollowing()`) →
  resume clears the stop with no write; repeated presses cause no extra writes; resume during the
  roll-adjustment preview, then the preview closes → follow is ON.
- Then `src/features/game/useGameSettings.ts`: add `resumeFollowing` to `GameSettingsControls`
  (named next to `stopFollowing`), setting the stored follow setting back ON (user decision
  「設定ごとONに戻す」) and clearing any transient stop. The menu follow toggle stays as is. Do not
  wire it to the UI (Step 3.2 adds the 現在地 button); keep the settings format unchanged.
- Acceptance (set -e, real output):
```
step_gate
npx vitest run tests/unit/use-game-settings.test.ts
```
  plus `npx vitest run` (full) and report counts.

## Step 3.2 — 現在地 button (Codex)

Branch `feature/map-resume-follow`, Step 3.1 committed (`fd2ac23`: `resumeFollowing` in
`useGameSettings`). Implement plan Step 3.2 exactly ("#### Step 3.2 — 現在地" in section 6, the
follow / map-controls / 現在地 rows of section 2, risk "PR3" in section 8):

- `src/app/GameApp.tsx`: pass `onResumeFollowing: resumeFollowing` in `MapFollow`; keep the file
  net-flat (≤ 835 lines, e.g. shorten the turn-zero comment).
- `src/features/map/RailwayMap.tsx` (≤ 800 lines): a third overview button 「現在地」 after
  全体 / 目標路線, on PC and phone alike; clicking it force-recenters on the current marker (also
  at turn 0 and during the roll-adjustment preview — lead defaults already told to the user) and
  calls `onResumeFollowing` (stored follow back ON). No 「追尾OFF」 indicator anywhere (user
  instruction). Two safeguards from the plan: the explicit recenter clears superseded preview-fit
  ownership, and the ordinary follow effect skips an identical in-flight recenter while still
  moving to a new target after the preview confirms. Consolidate the overview handlers.
- The overview column was sized in PR1 for three 44px buttons (top 106px, gap 4px; the lottery
  board region already reserves a three-button footprint in `TurnMomentHost`). Switch the PR1
  projected-footprint assertion in `tests/e2e/text-wrapping.spec.ts` "short-side slots and
  overview controls" to the live three-button column; keep its clearance checks.
- Tests per plan: `tests/unit/title-map-mode.test.ts` (現在地 after 全体/目標路線, first-button
  focus unchanged, turn-0 click issues a forced recenter and calls `onResumeFollowing`);
  `tests/e2e/game-settings.spec.ts` (stored follow OFF seeded → 現在地 → marker centred, menu shows
  追尾: ON, stored follow true, survives reload; pan → 追尾: OFF → 現在地 → ON; pressing again while
  ON is harmless); the `@layout` preview case in `tests/e2e/items.spec.ts` (現在地 during the
  adjustment preview centres the marker; padding and follow retained after close);
  `capital-region.spec.ts` 全体 → 追尾: OFF check kept. Assert after effects settle.
- Screenshots: before/after at 1280x800, 390x844, 667x375 and 568x320 (turn 0, overview column
  visible; after shots show 現在地) to `.claude/logs/screenshots/issue71-s3.2-{before,after}-<vp>.png`
  via a scratch spec/config under `.claude/logs/issue71-s3.2/` (never in `tests/`).
- Do not record DESIGN.md (the lead does it at PR merge).
- Acceptance: the plan's Step 3.2 bash block (`step_gate`, `pr_gate`), run with set -e; also
  `npx playwright test tests/e2e/text-wrapping.spec.ts tests/e2e/accessibility.spec.ts tests/e2e/ui-pop-turn-moments.spec.ts --project=desktop-chromium --grep @layout`
  (the 3rd button must not collide with the lottery board, toasts or attribution). Run
  Playwright alone; `--workers=1` if two workers time out.

## Step 4.1 — Discard: select, then confirm (Codex)

Branch `feature/item-dialog-confirmation` from develop `a9e919b` (PR1-PR3 merged). Implement plan
Step 4.1 exactly ("#### Step 4.1 — Discard" in section 6, the discard row of section 2, PR4 risk
in section 8, the `item-controls` / `rollOnce` row of section 7). User decision: 「選んでから確定」;
lead defaults already announced: the dialog opens with nothing selected and the confirm stays
disabled until a card is selected.

- `src/features/game/components/DiscardChoice.tsx` (+ `ItemCard.tsx` only if a footer radio slot
  is needed, + `src/styles.css` for the scrolling candidate list and a reachable footer): the 4
  candidates (3 held + the new pickup) become radios, each with an accessible name from its card;
  one confirm button labelled 「<name>を捨てる」 that follows the selection, disabled with no
  selection. Selecting alone never dispatches. Escape stays blocked (discard is mandatory).
- `tests/e2e/support/app.ts` `rollOnce`: select the last radio (the same candidate the old flow
  discarded) and click the 「…を捨てる」 confirm, then wait for the committed turn — in the same
  commit as the dialog.
- Tests, RED first in `tests/unit/item-controls.test.ts`: no radio checked and confirm disabled
  initially; selecting does not dispatch; with two candidates of the same kind, selecting the
  second and confirming dispatches its exact instance ID; the label 「<name>を捨てる」 follows the
  selection; move the forced-close test's focus target from the old first button to an enabled
  radio. Migrate direct callers keeping their first/last candidate choice: `items.spec.ts`,
  `ui-pop.spec.ts`, `ui-pop-turn-moments.spec.ts`, `turn-result-card.spec.ts`,
  `rules-guide.spec.ts`, `tests/unit/game-app-turn-moments.test.ts`, `tests/unit/item-card.test.ts`
  if it asserts the old label. Extend the existing reload case in `items.spec.ts`: select, reload,
  then no selection, confirm disabled, Escape still blocked.
- Screenshots: before/after of the discard dialog at 1280x800, 390x844, 667x375 and 568x320 (after
  shots: one with nothing selected, one with a selection) to
  `.claude/logs/screenshots/issue71-s4.1-{before,after}-<vp>[-selected].png` via a scratch
  spec/config under `.claude/logs/issue71-s4.1/` (never in `tests/`; set the scratch config's
  webServer cwd to the repo root).
- Acceptance: the plan's Step 4.1 bash block (with `step_gate` from section 3) under set -e,
  including the stale-label grep; plus `npx vitest run` (full). Run Playwright alone;
  `--workers=1` if two workers time out.

## Step 4.2 — PC choice dialogs 560px (Claude Sonnet)

User (2026-12-02): this step may use a Claude subagent; run with `general-purpose-sonnet`, no
Codex. Branch `feature/item-dialog-confirmation`, Step 4.1 committed (`a6d08c2`). Implement plan
Step 4.2 exactly ("#### Step 4.2 — PC choice widths" in section 6, the "PC dialogs (PR4)" row of
section 2, the `text-wrapping.spec.ts:617` row of section 7):

- `src/features/game/components/ItemUseDialog.tsx`: add the `item-dialog--choice` class to the
  route / direction choice dialog surface (the shared item-choice dialog), not to ConfirmDialog,
  the discard dialog or the adjustment sheet.
- `src/styles.css`: `@media (min-width: 601px) and (min-height: 501px) { .item-dialog--choice {
  width: min(560px, calc(100% - 32px)); } }`. `.dialog` keeps its 380px cap (ConfirmDialog 380px),
  `.item-discard` keeps 640px; phone and short landscape unchanged.
- Tests: `tests/e2e/text-wrapping.spec.ts` (~line 617, the `rawLineCount > 1` at 1280x800
  assertion) → route dialog 560px wide at 1280x800 and the longest guidance contained (one or
  more lines); keep the 320px wrapping check. `tests/e2e/items.spec.ts`: direction dialog 560px at
  desktop. One existing new-game confirm in `tests/e2e/title-save-ux.spec.ts` asserts 380px.
- Screenshots: before/after of the route dialog and the direction dialog at 1280x800, plus the
  route dialog at 390x844 (unchanged), to `.claude/logs/screenshots/issue71-s4.2-{before,after}-<name>.png`
  via a scratch spec/config under `.claude/logs/issue71-s4.2/` (pattern:
  `.claude/logs/issue71-s4.1/`; webServer cwd = repo root). Never put screenshot code in `tests/`.
- Acceptance (set -e, real output): the plan's Step 4.2 block —
  `step_gate`; `pr_gate` (`npx vitest run && npm run build`);
  `npx playwright test tests/e2e/{text-wrapping,items,title-save-ux}.spec.ts --project=desktop-chromium`;
  `npx playwright test tests/e2e/text-wrapping.spec.ts --project=phone-chromium --grep @layout`.
  Run Playwright alone; `--workers=1` if two workers time out.
