# Issue #71 handoff: phone layout, 現在地 follow, discard confirm, landscape/PC fixes

Resume point for Claude or Codex sessions. Update this file after every step.

- Status: **approved 2026-11-30**; PR1 in progress. Pacing: stop after every step. Implementer:
  Codex Luna xhigh (`phone-layout-map-follow-prompts.md`); reviews Sol low; lead verifies.
- Plan: `.claude/docs/plans/phone-layout-map-follow-plan.md` — 9 steps over 4 PRs. Codex Sol low
  validation: round 1 NEEDS_REVISION (all applied), round 2 one item (breakpoint complement)
  fixed with Codex's exact predicate; no round 3.
- Research: `.claude/docs/research/feature-phone-layout-and-map-follow-brief.md` and
  `.claude/docs/research/feature-phone-layout-and-map-follow-codebase.md` (measurements and
  screenshots `.claude/logs/screenshots/issue71-*.png`).
- DESIGN.md: 6 decisions applied 2026-11-30 (312px and hidden trend line user-confirmed).
- Lead re-verification per step: typecheck, touched vitest, full vitest, build, diff check,
  phone `@layout`. Desktop E2E left to branch CI. Check branch CI after every push.

## Branches

| PR | Branch | Base | Status |
|---|---|---|---|
| PR1 | `feature/phone-landscape-layout` | develop `98255b5` | merged: PR #150 → develop `6c411f8` (2026-12-01) |
| PR2 | `feature/phone-portrait-panel` | develop `6c411f8` | merged: PR #151 → develop `5820d55` (2026-12-02) |
| PR3 | `feature/map-resume-follow` | develop `5820d55` | merged: PR #152 → develop `a9e919b` (2026-12-02) |
| PR4 | `feature/item-dialog-confirmation` | develop `a9e919b` | merged: PR #154 → develop `9caa1ae` (2026-12-02) |

## Step status

| Step | Title | Status | Commit | Evidence |
|---|---|---|---|---|
| 1.1 | Narrow landscape uses the side panel | done | see git log | Luna xhigh; lead: typecheck, vitest 2900 pass/1 skip, build, diff check, phone @layout 131 pass/6 skip; screenshots issue71-s1.1-* |
| 1.2 | 56px short-side slots; zoom/overview with 3-button footprint | done | a7080bf + fix | Luna xhigh; fix commit: `--short-side-panel-width` (601px+ keeps `100vw - 192px`, fixes CI map-visual 30-of-30 at 601x375; 640x360 stays 440px) and tighter open-log turn-facts (accessibility 667x375 lottery, codex-debugger). Lead: typecheck, vitest 2900/1 skip, build, desktop accessibility+map-visual @layout 18 pass, phone @layout 132 pass/6 skip |
| 1.3 | Short-side lottery board (≥ 0.8, 14px floor) | done | see git log | Luna xhigh + 2 follow-ups (user 2026-12-01: narrow the panel so 640x360 shows the card). `--short-side-panel-width` is now `100vw - 224px - safe insets` everywhere (640→416, 601→377, 667→440). 601px+ stats grid `max-content minmax(0,1fr) max-content fit-content(30%)` (lead fix: Codex's `max-content` ride track collapsed the station column to 0px for long line names). Lead removed screenshot code Codex put in the E2E spec; gave `short-side slots and overview controls` a 60s budget (26-31s at HEAD too). Lead: typecheck, build, diff check, desktop @layout map-visual/text-wrapping/accessibility/ui-pop/hud-layout 33 pass, phone @layout 136 pass/6 skip + the timed-out test passing at 60s; vitest 2902 pass + 1 pre-existing local timeout (`real-data-e2e-scenarios` composed-hop, also fails at HEAD locally, passes in CI); screenshots issue71-s1.3-*. PR #150 Firefox fix: short-side `.item-slot__short` line-height 18px + button gap 0 (Gecko counts the ~17px CJK content area beyond a 14.4px line box as scrollHeight; codex-debugger, logs `.claude/logs/issue71-ff-slot/`) |
| 2.1 | Empty inventory 「持ち物 0/3」, hidden measurable slot 0 | done | see git log | Claude Opus (user 2026-12-02: Claude subagents only, Sonnet for simple work). Pulled forward from 2.2: `first-turn-notice` / `save-status` 252 budget → state-aware 196 empty / 234 populated (Sonnet). `ui-pop` effect-chip light dismiss now taps the map 40px above the panel: the populated 56px inventory row moves the phone sheet up 18px, and the old 現在駅 tap point sat in Chromium's ~10px touch-adjustment band above the sheet (Opus measurement, logs `.claude/logs/issue71-s2.1/`); at 2.2 that point would be inside the sheet. Desktop first pickup flight lands 4.8px above the published slot (pre-existing, not asserted on desktop). Lead: typecheck, vitest 2903/1 skip, build, diff check, phone @layout 137 pass (game-settings timeout re-run passes; effect-chip fixed and re-run). |
| 2.2 | Fixed `min(312px, 45%)` panel, 3-row stats | done | see git log | Claude Opus implementation; guidance fix by Codex Luna xhigh (user 2026-12-02: back to Codex; option 1 short wording). First Codex attempt rejected (5px text); retry puts 「あとは新橋へ」 at 11px on the row-3 lower line via a phone-only aria-hidden `dd[data-stat="goal-guidance"]` in `GameHud.tsx` (full sentence stays accessible). Unlisted `turn-result-card` PHONE_STATS_HEIGHT_PX 104→86 (same geometry). Lead: typecheck, diff check, vitest 2903/1 skip, build, phone @layout 139 pass / 6 skip; screenshots issue71-s2.2-* |
| 3.1 | `resumeFollowing` settings action | done | see git log | Codex Luna xhigh, TDD (RED 8 fail → green); stored OFF→ON one write, transient stop cleared, preview snapshot set ON. Lead: typecheck, diff check, vitest 2911/1 skip, build; phone @layout not re-run (hook not wired to any UI yet) |
| 3.2 | 現在地 button, forced recenter, preview handoff | done | see git log | Codex Luna xhigh; RailwayMap 798/800, GameApp 834/835; in-flight recenter guard, preview-fit ownership cleared on explicit recenter; text-wrapping overview check uses the live 3-button column. Lead: typecheck, diff check, vitest 2915/1 skip, build, phone @layout 139 pass / 6 skip; pressed-state screenshots issue71-s3.2-after-pressed-* |
| 4.1 | Discard select → confirm, `rollOnce` + callers | done | see git log | Codex Luna xhigh; native radio group + one 「<name>を捨てる」 confirm (disabled until selection); also migrated `first-play-hints.spec.ts` and `game-app-item-progress.test.ts` (unlisted direct callers). Lead: typecheck, diff check, vitest 2915/1 skip, build, stale-label grep clean, phone @layout 139 pass / 6 skip. Open UX: at 568x320 the candidate list viewport is ~70px, so a selected card shows only its radio row (name visible in the confirm label) |
| 4.2 | PC choice dialogs 560px, ConfirmDialog 380px | done | see git log | Claude Sonnet (user allowed Claude for this step); `.item-dialog--choice` on ItemUseDialog; new desktop direction-dialog width test; new-game confirm asserted 380px. Lead: typecheck, diff check, vitest 2915/1 skip, build, phone @layout 140 pass / 6 skip |

## Next action

Done. All 9 steps merged (PRs #150, #151, #152, #154) and released as v0.24.0 on 2026-12-02
(release prep #155, develop → master #156, master `cc5503d`; GitHub Release v0.24.0). Issue #71
closed by #156. Production checks passed. Follow-up: issue #153.
