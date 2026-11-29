# Issue #73 handoff: loading reliability and progress analytics

Resume point for Claude or Codex sessions. Update this file after every step.

- Plan: `.claude/docs/plans/analytics-loading-reliability-plan.md`. It has 9 steps over 2 PRs.
  Codex Sol low validated it PASS in round 2 (2026-11-29). Approved by the user on 2026-11-29 (cream backdrop and 改定日 line accepted).
- Research: `.claude/docs/research/feature-analytics-loading-reliability-brief.md` and
  `.claude/docs/research/feature-analytics-loading-reliability-codebase.md`
- DESIGN.md inputs (dry-run only, not applied):
  `.claude/logs/design-input-analytics-loading-reliability-pr1.json` (Step 1.5),
  `.claude/logs/design-input-analytics-loading-reliability-pr2.json` (Step 2.4).
- Pacing: stop after every step for PR1; from PR2 on continuous until the user says otherwise (user 2026-11-29). Still verify, commit, push and check CI per step.
- Executor: Codex Luna xhigh implements, with fast mode (`--config service_tier=fast`) as needed;
  Sol low reviews (user 2026-11-29). Prompts: `.claude/docs/plans/analytics-loading-reliability-prompts.md`.
- Lead re-verification per step: typecheck, touched vitest, full vitest, build, the diff check,
  and phone `@layout`. Desktop E2E is left to branch CI. Check branch CI after every push.

## Branches

| PR | Branch | Base | Status |
|---|---|---|---|
| PR1 | `feature/loading-reliability` | develop `2cab8a0` | merged as #145 (2026-11-29), full CI matrix green |
| PR2 | `feature/progress-analytics` | develop after PR1 merge | in progress |

## Step status

| Step | Status | Commit | Evidence |
|---|---|---|---|
| 1.1 | done | `86ded7e` | Overlay clears only after `load` AND a loaded basemap tile (`sourcedata` with `tile.state === "loaded"`): MapLibre fires `load` even when every tile errored (codex-debugger evidence, `.claude/logs/loading-reliability/step1.1-overlay-e2e.log`). Lead: typecheck, vitest 2882 pass, build, map-failure desktop 5/5, phone @layout 5/5, diff check; Sol low review NEEDS_CHANGES fixed (tile-count recovery proof, focus flag consumed). RailwayMap.tsx 797 lines |
| 1.2 | done | `5896cca` | TitleMapPlaceholder deleted, paint gating removed (incl. `triggerRepaint` in `load`), `#root:has(.title-screen)` cream backdrop. Lead: typecheck, vitest 2882 pass, build, src grep clean, diff check, phone @layout 8/8, desktop title-map 4/4; Sol low review PASS. Screenshots `.claude/logs/screenshots/issue73-s12-*.png` (backdrop reads grey-beige under the existing 35% title dim). RailwayMap.tsx 770 lines |
| 1.3 | done | `bfd5654` | `JsonFetcher(url, signal?)`, `loadRailwayData(..., { signal })`; RED then GREEN. Lead: typecheck, vitest 2883 pass, build, diff check, verify_delegation clean; no review (15-line mechanical diff read by the lead) |
| 1.4 | done | `1fb4bb4` | 3 s 「大きなデータを読み込んでいます…」, 20 s timeout title with 「再読み込み」 (`reloadPage`), same button on required-data failure. Sol low NEEDS_CHANGES (test could not prove late-result discard) fixed by the lead: pass-through spies on `loadRailwayData`/`networkFromData`, mutation check (removing the guard fails the test). Lead: typecheck, vitest 2887 pass, build, diff check, phone @layout 8/8; Codex: desktop network-failure/loading + accessibility 31/31. Screenshots `issue73-s14-{slow,timeout,failure}-{desktop,phone}.png` |
| 1.5 | done | `8a0f11b` | README.md:3 and :7 (released in v0.10.0, save v5), implementation-status.md:3; DESIGN.md 3 rows + 背景・目的 'Current product' paragraph applied via update_design.py (overlay row corrected to load + loaded basemap tile). Figures cross-checked against code and the sim doc. Docs-only: diff check + stale grep; full gates not re-run (no code change since 1.4, whose CI passed) |
| PR1 | done | #145 (merge `5eb95d9`) | full CI matrix green (chromium, firefox, webkit 3 shards, phone) |
| 2.1 | done | (see git log) | `gameAnalytics.ts` thresholds, buckets, milestones, `settingsParams`; whitelist adds `game_progress` and the `game_start` snapshot keys. Lead change: speed/presentation allowed values derived from `ANIMATION_SPEEDS`/`PRESENTATION_LEVELS` instead of retyped. Lead: typecheck, vitest 2893 pass, build, diff check |
| 2.2 | done | (see git log) | `useGameApp` optional 5th arg; `game_start` new/resume carry speed/follow/presentation, resume adds `segments_bucket`; `useGameSettings` and `requiredIds` moved above `useGameApp`. GameApp.tsx 843 lines. Lead: typecheck, vitest 2896 pass, build, diff check; Codex: resume + game-settings desktop 11/11 |
| 2.3 | done | (see git log) | new `useGameAnalytics.ts`: per-session baseline, per-axis maximum, `game_progress` milestones; `game_clear` moved unchanged (the dropped `presentationGame` guard is implied by `session`). GameApp.tsx 835 lines. Lead: typecheck, vitest pass, build, diff check; Codex: clear-image-share + resume desktop 20 pass / 1 skip |
| 2.4 | done | (see git log) | privacy.html measured-events sentence (progress steps, resume step, start settings), 端末内保存 keeps 'no server' plus the settings caveat, `改定日: 2026-11-29` (same format as 制定日; lead fixed Codex's 年月日 form); manual mirror; launch-metadata test; DESIGN row A1 applied. Lead: typecheck, full vitest, build, diff check. Phone @layout not re-run (static page only; PR CI runs phone) |
| PR2 | pending | | PR to develop, full CI matrix |

## Next action

Open PR2 (`feature/progress-analytics` → develop), merge on green CI. After the merge: GA4 custom dimensions for `milestone`, `speed`, `follow`, `presentation`, `segments_bucket` must be registered by the user in the GA4 admin.
