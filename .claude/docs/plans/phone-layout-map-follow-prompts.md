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
