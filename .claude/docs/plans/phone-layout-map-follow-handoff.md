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
| PR1 | `feature/phone-landscape-layout` | develop `98255b5` | in progress |
| PR2 | `feature/phone-portrait-panel` | develop after PR1 merge | pending |
| PR3 | `feature/map-resume-follow` | develop after PR2 merge | pending |
| PR4 | `feature/item-dialog-confirmation` | develop after PR3 merge | pending |

## Step status

| Step | Title | Status | Commit | Evidence |
|---|---|---|---|---|
| 1.1 | Narrow landscape uses the side panel | done | see git log | Luna xhigh; lead: typecheck, vitest 2900 pass/1 skip, build, diff check, phone @layout 131 pass/6 skip; screenshots issue71-s1.1-* |
| 1.2 | 56px short-side slots; zoom/overview with 3-button footprint | done | a7080bf + fix | Luna xhigh; fix commit: `--short-side-panel-width` (601px+ keeps `100vw - 192px`, fixes CI map-visual 30-of-30 at 601x375; 640x360 stays 440px) and tighter open-log turn-facts (accessibility 667x375 lottery, codex-debugger). Lead: typecheck, vitest 2900/1 skip, build, desktop accessibility+map-visual @layout 18 pass, phone @layout 132 pass/6 skip |
| 1.3 | Short-side lottery board (≥ 0.8, 14px floor) | pending | — | — |
| 2.1 | Empty inventory 「持ち物 0/3」, hidden measurable slot 0 | pending | — | — |
| 2.2 | Fixed `min(312px, 45%)` panel, 3-row stats | pending | — | — |
| 3.1 | `resumeFollowing` settings action | pending | — | — |
| 3.2 | 現在地 button, forced recenter, preview handoff | pending | — | — |
| 4.1 | Discard select → confirm, `rollOnce` + callers | pending | — | — |
| 4.2 | PC choice dialogs 560px, ConfirmDialog 380px | pending | — | — |

## Next action

Wait for the user's go-ahead after Step 1.2, then run Step 1.3 (write its prompt into
`phone-layout-map-follow-prompts.md` first). Open: at 568x320 the 344px side panel truncates
乗車中 (「山…」) and leaves ~70px empty under ログ/メニュー.
