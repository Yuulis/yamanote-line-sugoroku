# Issue #71 handoff: phone layout, 現在地 follow, discard confirm, landscape/PC fixes

Resume point for Claude or Codex sessions. Update this file after every step.

- Status: **plan pending user approval** (2026-11-30). Nothing implemented yet.
- Plan: `.claude/docs/plans/phone-layout-map-follow-plan.md` — 9 steps over 4 PRs. Codex Sol low
  validation: round 1 NEEDS_REVISION (all applied), round 2 one item (breakpoint complement)
  fixed with Codex's exact predicate; no round 3.
- Research: `.claude/docs/research/feature-phone-layout-and-map-follow-brief.md` and
  `.claude/docs/research/feature-phone-layout-and-map-follow-codebase.md` (measurements and
  screenshots `.claude/logs/screenshots/issue71-*.png`).
- DESIGN.md input (dry-run only, not applied):
  `.claude/logs/design-input-phone-layout-and-map-follow.json`. The lead applies it after
  approval (or per-PR subsets at each PR's last step).
- Open for the user (plan section 10): phone panel height 312px default vs 254px / 370px;
  proximity trend line hidden on phone portrait.
- Pacing and executor: to be chosen at plan approval (see memory: step pacing, Codex lane).
- Lead re-verification per step: typecheck, touched vitest, full vitest, build, diff check,
  phone `@layout`. Desktop E2E left to branch CI. Check branch CI after every push.

## Branches

| PR | Branch | Base | Status |
|---|---|---|---|
| PR1 | `feature/phone-landscape-layout` | develop `98255b5` | pending |
| PR2 | `feature/phone-portrait-panel` | develop after PR1 merge | pending |
| PR3 | `feature/map-resume-follow` | develop after PR2 merge | pending |
| PR4 | `feature/item-dialog-confirmation` | develop after PR3 merge | pending |

## Step status

| Step | Title | Status | Commit | Evidence |
|---|---|---|---|---|
| 1.1 | Narrow landscape uses the side panel | pending | — | — |
| 1.2 | 56px short-side slots; zoom/overview with 3-button footprint | pending | — | — |
| 1.3 | Short-side lottery board (≥ 0.8, 14px floor) | pending | — | — |
| 2.1 | Empty inventory 「持ち物 0/3」, hidden measurable slot 0 | pending | — | — |
| 2.2 | Fixed `min(312px, 45%)` panel, 3-row stats | pending | — | — |
| 3.1 | `resumeFollowing` settings action | pending | — | — |
| 3.2 | 現在地 button, forced recenter, preview handoff | pending | — | — |
| 4.1 | Discard select → confirm, `rollOnce` + callers | pending | — | — |
| 4.2 | PC choice dialogs 560px, ConfirmDialog 380px | pending | — | — |

## Next action

User approves the plan (and answers the section 10 questions), then the lead applies the
DESIGN.md input and starts Step 1.1 on `feature/phone-landscape-layout`.
