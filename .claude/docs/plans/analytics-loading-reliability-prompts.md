# Issue #73 delegation prompts

Prompts for Codex runs: Luna xhigh implements (fast mode as needed), Sol low reviews.
Extract one section into a file under `.claude/logs/codex/` and run:

```bash
PATH="$HOME/.nvm/versions/node/v24.21.0/bin:$PATH" python3 .claude/skills/_shared/codex_consult.py \
  --prompt-file <extracted prompt> --model "${CODEX_MODEL_LUNA:-gpt-6-luna}" \
  --config model_reasoning_effort=xhigh --config service_tier=fast \
  --sandbox danger-full-access --timeout 2400 \
  --label issue73-s<step-with-dashes, e.g. 1-1> --caller claude-main
```

Reviews use Sol low:

```bash
PATH="$HOME/.nvm/versions/node/v24.21.0/bin:$PATH" python3 .claude/skills/_shared/codex_consult.py \
  --prompt-file <review prompt> --model gpt-6.2-sol --config model_reasoning_effort=low \
  --sandbox read-only --timeout 1800 --label issue73-s<step>-review --caller claude-main
```

## Common rules (append to every implementation prompt)

- Follow `.claude/rules/coding-principles.md` and `.claude/rules/testing.md`; match the
  conventions of the files you touch.
- Do not edit DESIGN.md, STATE.md, the plan, the handoff or this file. Add no dependencies.
- Do not commit or push. Leave the work uncommitted.
- Do not weaken, skip or delete unrelated tests. Do not swallow errors.
- Do not run the full Playwright suite; run only the specs the step lists, on
  `--project=desktop-chromium`. Use `--grep` while iterating.
- Reply with: `## Changes Made` (file: one line each), `## Tests` (what each new or changed
  test asserts), `## Validation Results` (each acceptance command with its pass/fail and, for
  the RED check, the failing assertion), `## Remaining Risks`.

## Step 1.1 — implement

Objective: implement Step 1.1 of `.claude/docs/plans/analytics-loading-reliability-plan.md`
(section "Step 1.1 — C map overlay clears after a later `load` (TDD)"), so that a successful
map `load` after an early basemap error clears the map failure overlay.

Scope:
- IN: exactly that section. Files: `src/features/map/RailwayMap.tsx` and
  `tests/unit/title-map-mode.test.ts`.
  - Write the new test case first and run it on the unchanged code; it must fail on the
    `.map-error` absence assertion. Record that failure.
  - Then fix `RailwayMap.tsx`: guard the `error` and `load` handlers by the current attempt;
    the current attempt's `load` calls `setStyleFailed(false)`; if the 再試行 button had focus
    when it disappears, move focus to `.game-panel` when present.
  - Extend the existing retry case for the stale-attempt rule: an old instance's `load`
    after 再試行 does not clear the new attempt's error.
- OUT: every other step. In particular do not touch `TitleMapPlaceholder`,
  `paintedAttempt`/`schedulePaintedState`, the loaders, `EditionApp.tsx` or styles —
  Step 1.2 removes the placeholder later.
- Hard constraints: a style failure that never reaches `load` stays fatal. `RailwayMap.tsx`
  must stay at 800 lines or fewer.

Inputs: the plan section above and its "Architecture", "Interfaces" and "Error handling"
sections; `.claude/docs/research/feature-analytics-loading-reliability-codebase.md` item C;
the existing `MapDouble.emit` harness in `tests/unit/title-map-mode.test.ts`.

Acceptance checks:
```bash
npx vitest run tests/unit/title-map-mode.test.ts -t 'recovers navigation and panel focus'   # RED before the fix, GREEN after
npm run typecheck
npx vitest run tests/unit/title-map-mode.test.ts
npm run build
npx playwright test tests/e2e/map-failure.spec.ts --project=desktop-chromium
git diff --check
test "$(wc -l < src/features/map/RailwayMap.tsx)" -le 800
```

Plus the common rules above.
