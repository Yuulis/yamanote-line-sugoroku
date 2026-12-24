# Agent State

## Main Agent

Claude Code

<!-- Default only: each session's main agent is decided by its entry point (`claude` or an interactive `codex`); see root AGENTS.md. -->

## Repository Identity

<!-- Managed by /start-project. Re-run /start-project to refresh. -->

Project identity, commands, and conventions: see the Project section of root AGENTS.md.

Macro requirements and design live in [docs/DESIGN.md](docs/DESIGN.md).

## Progress Tracker

Rolling progress summary (latest 5 checkpoints): [PROGRESS.md](../PROGRESS.md)

<!-- Working state below is maintained by workflow skills and manual notes. -->

---

## Current Feature: JR East Tokyo 23-ward expansion
<!-- orchestra:block-id: jr-east-tokyo-23-ward-expansion -->

### Context

- Goal: replace the Yamanote-only game with 5 JR East all-stop services inside the 23 wards (山手, 京浜東北, 中央・総武各停, 埼京, 京葉; 67 stations, 22 transfer stations) with forced uniform service lottery and direction lottery at the arrival station; goal unchanged (30 Yamanote outer segments + arrive 新橋).
- Key files: src/features/game/engine/* (new landing.ts, movement.ts), src/types/*, src/data/*, scripts/data_pipeline/*, data/overrides/**, public/data/*, src/features/map/*, src/features/game/components/*, tests/unit/*, tests/e2e/*
- Dependencies: none new
- Complexity: COMPLEX (6 steps)

### Architecture

- One station id per physical JR station via curated registry; per-service platform coordinates.
- Directed segments (Yamanote +1 only, others both ways) sharing one undirected geometry feature per pair; manifest.schemaVersion 2.
- RNG per turn: roll -> service draw (k>=2) -> direction draw (non-Yamanote, both movable); forced choices consume no draw; drawIndex rejection sampling.
- MoveRecord gains stopReason + landing; SAVE_VERSION 2; restore replays recorded choices and seeded history, comparing whole records.
- Area boundary = curated per-service in-area stop list; N03 only as one-off audit.

### Decisions

- Area 23 wards, all-stop only, terminus/boundary truncation, Yamanote-only mode replaced: user 2026-10-12.
- Service list (5) and exclusions (常磐各停, 横須賀・総武快速, 常磐快速; 10 unreachable stations accepted): user 2026-10-12.
- Monte Carlo (confirmed rules): median 52, p90 114, p99 189 turns; no length lever needed by default.
- All rule choices resolved: R1-a re-draw at every non-Yamanote landing; R5 title plus JR East Tokyo 23-ward subtitle; R6 no length levers.
- Design: .claude/docs/research/jr-east-tokyo-expansion-design.md

### Continuation (Codex, 2026-10-12)

- Integration branch: `feature/jr-east-tokyo-expansion`; preserved Claude engine and pipeline work, then completed steps 1–5 locally. Original pipeline worktree remains intact.
- Commits: `d3825c3` engine/save v2; `74cf868` pipeline preparation; `aafad9c` atomic schema v2; `0f38c7e` multi-service UI/fixture E2E; `6ffc82d` five-service data and real-data tests.
- Local evidence: 402 Vitest tests, 136 pytest tests (raw N02 present), 60 browser E2E checks; an additional 3-browser check proves every turn-0 platform fits outside the panel after the initial-camera fix. GeoJSON 41,176 bytes; max endpoint offset 24.507 m.
- Runtime rules/data contract and pinned fixture seeds are implemented; old saves are rejected, never silently migrated or deleted. Input checksums and byte-identical rebuild are verified.
- Step 6 documentation is verified; final local gates passed and the read-only review has no blocking findings. Integration/release PR preparation is in progress. `master` merge and production smoke remain behind explicit user approval. See `.claude/docs/plans/jr-east-tokyo-expansion-handoff.md` for final status.
- Integration PR: https://github.com/Yuulis/yamanote-line-sugoroku/pull/3. Pre-release regression coverage additionally resets the network overview on new/resumed turn-0 sessions after a previous zoom; a failing browser case was reproduced before the fix. Release is through develop → master after integration CI, with explicit user approval for production.
- PR #3 merged (`d2953ae`); release PR #4 opened, unmerged. A release-CI Firefox test manipulated the map before its post-reload hook existed; `feature/jrx-e2e-map-ready` adds an observed map-readiness wait without weakening assertions, then will integrate through a PR. Production remains unapproved.

---

## Current Feature: JR East capital-region (1都3県) expansion
<!-- orchestra:block-id: jr-east-capital-region-1-3-expansion -->

### Context

- Goal: replace the 23-ward edition with a 1都3県 edition covering every JR East conventional line (Tokyo excl. islands, Chiba, Saitama, Kanagawa), with 緩行線/快速線 track systems as separate services.
- Status (2026-10-16): 1都3県 edition remains in production (PR #26). Tokyo suburban implementation started on `feature/tokyo-suburban-network`: D1–D4 final (DESIGN.md 2026-10-16), S0 freeze done (`tokyo-suburban-s0-freeze.json`), next S1 (Sol-low plan → Luna). Stop for user judgment after every step. Resume from `.claude/docs/plans/tokyo-suburban-network-handoff.md`; step prompts in `tokyo-suburban-impl-prompts.md`.
- Handoff: .claude/docs/plans/jr-east-capital-region-handoff.md (next steps in order).
- Design: .claude/docs/research/jr-east-capital-region-expansion-design.md; research + catalog v1: .claude/docs/research/jr-east-capital-region-*.{md,csv}
- Dependencies: none new
- Complexity: COMPLEX (12 steps S0-S7)

### Architecture

- Data contract v3: a gameplay segment references an ordered list of geometry features (composition), so track-sharing services reuse coordinates.
- Engine movement/goal unchanged; lottery weights in GameConfig (equal weights == current drawIndex(k)); SAVE_VERSION 3, old saves rejected.
- Pipeline: registry with prefecture column, per-pair route/compose recipes, validator extended.

### Decisions

- Services = track systems (緩行/快速線 separate); upper train types (特快, 通勤快速, ラビット, 京浜東北快速 等) are not services: user 2026-10-13. Catalog v1 (60 services) must be revised to v2.
- Lottery: Yamanote 1/2 at its stations + toward-Yamanote direction 2:1 (v1 MC: 63/154/271 turns): user 2026-10-13.
- Goal unchanged; split through-running at junctions; equal weights; 久留里線 to 久留里; weekday; 東京(京葉)/武蔵小杉/浜川崎 one station; subtitle JR東日本 1都3県版: user 2026-10-13.
- 23-ward edition already in production; new work branches from develop.

---

## Current Feature: UI pop overhaul P0+P1 (HUD, inventory, badges)
<!-- orchestra:block-id: ui-pop-overhaul-p0-p1-hud-inventory-badges -->

### Context

- Goal: make the in-game UI pop/game-like: brand tokens, line badges, item icons, toast host, reveal-sequence foundation (P0); sidebar to HUD with log/menu disclosures, icon inventory with item cards, 30-segment progress bar, phone layout (P1). Presentation only; engine/RNG/save/public data unchanged.
- Branch: feature/ui-pop-hud-inventory (from develop 4368673)
- Plan: .claude/docs/plans/ui-pop-hud-inventory-plan.md; prompts: ui-pop-hud-inventory-prompts.md; handoff: ui-pop-hud-inventory-handoff.md
- Research: .claude/docs/research/ui-pop-overhaul-audit.md, official-line-symbols-usage.md, feature-ui-pop-hud-inventory-{brief,codebase}.md
- Dependencies: none new
- Complexity: COMPLEX (25 steps S1-S25; P2 split-flap lottery and dice tumble deferred)

### Architecture

- GamePanel stays the coordinator (<main class="game-panel">); log/menu are inline disclosures, mounted and hidden when closed.
- HUD keeps the six <dt> labels with data-stat value spans so panelStat() is fixed once.
- Item card via native Popover API with inline fallback; inspect and use are separate actions.
- Reveal hook keyed by sessionId:itemRecord.turn with empty production stages in P0/P1.
- Toast host visual-only, max 3, 4 s, sticky save failure, paused while dialogs are open.

### Decisions

- Pause after every step for user judgment (user 2026-10-28).
- Line badges: original shape, official letter code + colour, colour-only for 21 uncoded lines; one Tokyo-side code for dual-coded lines; partial-route codes shown (user 2026-10-28).
- Codex lanes: Luna high implements, Sol low reviews, lead verifies; S2A badge mapping on Sol high with live web.

---

## Current Feature: UI pop P2 turn moments (dice, arrival, split-flap, pickup)
<!-- orchestra:block-id: ui-pop-p2-turn-moments-dice-arrival-split-flap-pickup -->

### Context

- Goal: per-turn presentation moments — pseudo-3D dice tumble + modifier stamps, arrival banner + completed-segment flash, split-flap lottery board at the map centre settling into the HUD, item pickup flight before DiscardChoice; goal turn banner then ClearScreen. Presentation only: engine/RNG/save/src/types/network.ts/public data unchanged.
- Branch: feature/ui-pop-turn-moments (from origin/develop 70decd6, v0.11.0)
- Plan: .claude/docs/plans/ui-pop-turn-moments-plan.md (S1–S17 + S10b, Codex validated PASS); handoff: .claude/docs/plans/ui-pop-turn-moments-handoff.md
- Research: .claude/docs/research/feature-ui-pop-turn-moments-{brief,codebase}.md; architecture: .claude/docs/plans/ui-pop-turn-moments-architecture.md
- Dependencies: none new
- Complexity: COMPLEX (18 steps)

### Architecture

- Pre-move reducer (roll-attempt key) + useMoveAnimation start gate; post-move stages on useRevealSequence (arrival, lottery-flip, lottery-settle, pickup).
- Single pure deriveTurnMomentDisplay() feeds HUD, map, log, inventory, decision, live region, toasts, ClearScreen.
- TurnMomentHost outside .game-panel, aria-hidden, never takes focus; map flash layer railway-segments-flash (11 layers).
- Durations = base × stepMs/450, captured at roll.

### Decisions

- Scope = all four moments; durations follow 速度; flap at map centre; pseudo-3D cube; dice disabled during reveal; goal banner then ClearScreen (user 2026-11-03).
- Pause after every step for user review (user 2026-11-03).
- Status 2026-11-07: S1–S17 done, CI green (S16 run 42346852704); no PR yet. Visual refinements and two product questions deferred (DESIGN.md TODO). Final state: top of the handoff.
- Codex lanes: Luna high implements, Sol low reviews, lead verifies; targeted local E2E, full 4-browser suite in CI.

---

## Current Feature: Issue #64 stage 1: tempo settings
<!-- orchestra:block-id: issue-64-stage-1-tempo-settings -->

### Context

- Goal: shorten long games without rule changes — 4th speed とても速い, persisted 演出 level (すべて/重要なときだけ/なし), persisted speed/follow settings, global keyboard shortcuts.
- Key files: src/features/game/gameSettings.ts, store/settings.ts, useGameSettings.ts, useGameShortcuts.ts, animation/turnMomentPolicy.ts, animation/turnMoments.ts, animation/useTurnMoments.ts, components/GameMenu.tsx, GamePanel.tsx, src/app/GameApp.tsx, src/styles.css
- Branch: feature/tempo-stage1 (S1–S10 done)
- Complexity: COMPLEX (implemented step by step by Codex Sol, verified by the lead)

### Decisions

- Plan and decisions: .claude/docs/plans/tempo-stage1-plan.md, handoff .claude/docs/plans/tempo-stage1-handoff.md, DESIGN.md rows dated 2026-11-08.
- Follow persists only via the menu toggle; manual pan OFF is session-only (user 2026-11-08).
- Auto-roll 「おまかせで進む」 is deferred to a later PR (issue #64 stage 2).

---

## Current Feature: Issue #70: text wrapping and HUD readability
<!-- orchestra:block-id: issue-70-text-wrapping-and-hud-readability -->

### Context

- Goal: Japanese text breaks at natural points (render-time <wbr> via PhraseText + keep-all/auto-phrase CSS); short labels stay one line; phone HUD ride/direction wrap to 2 lines in a constant 34px reservation at 15px, labels 13px. Presentation only.
- Branch: feature/text-wrapping (from develop a375384, v0.13.0)
- Plan: .claude/docs/plans/text-wrapping-plan.md (Revision 3 lean); handoff: text-wrapping-handoff.md; prompts: text-wrapping-prompts.md
- Research: .claude/docs/research/feature-text-wrapping-readability-{brief,codebase}.md
- Dependencies: none new
- Complexity: COMPLEX (8 steps)

### Architecture

- PhraseText returns string slices + <wbr>; title/aria/live-region/save/share strings unchanged.
- Phone stats rows 18/34/34/18px; action margin 4→2px, inventory margin 4→0px → 252px at 320x568 (cap 255.6px).
- Desktop and short-landscape HUD unchanged; arrival banner, toasts, title resume button unchanged.

### Decisions

- Scope all of #70 in one PR; phone HUD 2-line wrap, not tap-to-expand (user 2026-11-10).
- Lean test scope over the 20-unit validated plan (user 2026-11-10).
- Pause after every step; implementer Codex Luna xhigh, lead verifies (user 2026-11-10).

---

## Current Feature: Issue #62: map guidance and direction
<!-- orchestra:block-id: issue-62-map-guidance-and-direction -->

### Context

- Goal: HUD 進行方向 always names the terminus (10 stale JR labels fixed + validator rule); pending Yamanote segments emphasised; marker shows heading; after 30/30 HUD/map/toast say only 新橋 remains; roll-adjust shows landing bubbles on the map.
- Branch: feature/map-guidance (from develop 33ff82c)
- Plan: .claude/docs/plans/map-guidance-plan.md (12 steps, Codex validated); handoff: map-guidance-handoff.md; prompts: map-guidance-prompts.md
- Research: .claude/docs/research/feature-map-guidance-and-direction-{brief,codebase}.md
- Dependencies: none new
- Complexity: COMPLEX (12 steps, 785-1,100 LOC)

### Architecture

- Heading, pending emphasis, 30/30 state and goal ring derive from reveal-gated turnDisplay, never raw game state.
- Roll-adjust landings from pure advance(position, roll±1); modal kept with transparent backdrop; DOM speech-bubble markers; zero-duration camera fit.
- Data change bumps dataVersion; regenerated pinned saves; classic fixture keeps bytes, checked against a test-only historical network view.

### Decisions

- One PR for all of #62; stop after every step; implementer Codex Luna xhigh, Sol low reviews, lead verifies (user 2026-11-10).
- Old saves may be rejected; product_suburban verify superseded, not edited (user 2026-11-10).
- Map bubbles with step counts, map kept visible; layout and colour choices per DESIGN.md 2026-11-10 rows (plan approved by user 2026-11-10).

---

## Current Feature: Issue #66: turn result card
<!-- orchestra:block-id: issue-66-turn-result-card -->

### Context

- Goal: always-visible 前のターン result after every published turn. Desktop/tablet: 2-line card + chips under the dice (48px reserve for #65). Phone: bottom-left pill 「3 → 半蔵門 +1区間」 above the panel; short landscape: same compact row under the dice. Presentation only.
- Branch: feature/turn-result-card (from develop 4174377)
- Plan: .claude/docs/plans/turn-result-card-plan.md (Revisions 2-3); prompts: turn-result-card-prompts.md; handoff: turn-result-card-handoff.md
- Research: .claude/docs/research/feature-turn-result-card-{brief,codebase}.md
- Dependencies: none new
- Complexity: MODERATE by scope, executed as 13 paused steps (~1,030-1,530 LOC incl. tests)

### Architecture

- Pure model in src/features/game/turnResultCard.ts; additive TurnMomentDisplay.turnResult, reveal-gated (lotteryPublished ? current : previousLastMove; item chips at resultPublished).
- +N区間 and 乗換 via movementHistory replay (resume-safe).
- Phone pill is a fixed sibling of .game-panel positioned from the measured panel top; max-width always clears .map-overview; TurnMomentHost and adjust preview avoid it.

### Decisions

- Phone shows less than desktop: pill = roll, station, +N区間 only; phone HUD 出目 hidden by CSS as a duplicate; other phone trimming deferred to #71 (comment posted) (user 2026-11-12).
- Roll text has no modifier marks (出目N = effective face); effects shown only as chips; 回送 → 駅 (user 2026-11-12).
- Turn 0 hidden; pill visible during moments; 10-turn log history out of scope (user 2026-11-12).
- Pause after every step; Codex Luna xhigh implements, Sol low reviews, lead verifies (user 2026-11-12).

---

## Current Feature: Issues #60 + #68: rules guide and title/save UX
<!-- orchestra:block-id: issues-60-68-rules-guide-and-title-save-ux -->

### Context

- Goal: short title copy + shared 遊び方 rules guide (title sub-screen and in-game dialog with deep links); resume label with progress and Kターン目から; delete-save link; one-time auto-save notice; tappable save mark popover; title map shows the Yamanote loop with controls hidden. Presentation only.
- Branch: feature/rules-guide-title-save (from develop a8fc2b7, v0.16.0)
- Plan: .claude/docs/plans/rules-guide-title-save-plan.md (21 steps, Codex validated PASS round 3); prompts: rules-guide-title-save-prompts.md; handoff: rules-guide-title-save-handoff.md
- Research: .claude/docs/research/feature-rules-guide-and-title-save-ux-{brief,codebase}.md
- Dependencies: none new
- Complexity: COMPLEX (21 steps, ~3,200 LOC incl. tests)

### Decisions

- All of #60 and #68 in one PR; product choices per DESIGN.md 2026-11-17 rows (user 2026-11-17).
- Pause only after steps with a visible change; no-visual steps 1A, 2A, 2B, 3, 5, 7A, 8A, 8B, 9, 10A continue after verification (user 2026-11-17).
- Codex Luna xhigh implements, Sol low reviews, lead verifies, commits, pushes and checks CI per step (user 2026-11-17).

---

## Current Feature: Issues #67 + #113: first-play guide, skip labels, remove おまかせ
<!-- orchestra:block-id: issues-67-113-first-play-guide-skip-labels-remove -->

### Context

- Goal: 3-step first-play coach mark and five one-time hint cards (閉じる / もう表示しない / 詳しく) for first-time players; both skip buttons renamed 「演出をスキップ」; RollAdjustment Escape hint only on (pointer: fine); おまかせ removed entirely (#113). Presentation only.
- Branch: feature/first-play-guide (from develop 3b048f4, v0.17.1)
- Plan: .claude/docs/plans/first-play-guide-plan.md (13 steps, Revision 2, Codex validated PASS)
- Research: .claude/docs/research/feature-first-play-guide-{brief,codebase}.md
- Dependencies: none new
- Complexity: COMPLEX (13 steps)

### Architecture

- Eligibility fixed in startNewGame before the first auto-save; guide:{started,coach,hints-disabled,hint:<id>}:v1 keys.
- Coach = native modal dialog blocking dice/shortcuts; hint card = non-modal section beside ToastHost, announced via generalised selectAnnouncement.
- Hint candidates from deriveTurnMomentDisplay at resultPublished; fixed-order queue; withdrawn under modals, discarded on showClear.

### Decisions

- Product choices per DESIGN.md 2026-11-20 rows (user 2026-11-20).
- おまかせ removed in step 1 of the same PR, all touchpoints (user 2026-11-20, issue #113).

---

## Current Feature: Issue #69: clear screen replay, highlights and X image share
<!-- orchestra:block-id: issue-69-clear-screen-replay-highlights-and-x-image-share -->

### Context

- Goal: on-demand trajectory replay on the real map ending on the full-route view; on-screen highlights; phone clear screen with numbers/share/もう一度遊ぶ first and history in <details>; X share with a pre-generated PNG of the full route (phone file share, desktop clipboard + /intent/post, 画像を保存); result_share method x/save. Presentation only.
- Plan: .claude/docs/plans/clear-replay-share-plan.md (Revision 3, Codex validated PASS round 3)
- Research: .claude/docs/research/feature-clear-screen-replay-and-share-{brief,codebase}.md, clear-screen-replay-and-share.md
- Leaderboard split to issue #124
- Dependencies: none new
- Complexity: COMPLEX (6 steps S1-S6, ~1,400-2,200 LOC incl. tests)

### Architecture

- Pure clearResult.ts / clearRoute.ts from saved history; directed-segment feature order used as stored (no reversal, movePath.ts unchanged); route = null on any geometry gap, highlights kept.
- usePublishedClearResult owns generation, replay store, image and share guards; one ClearAnnouncements polite region.
- Replay via external store (subscribe/getSnapshot) applied imperatively to a clear-route source; 12 s cap; reduced motion = instant full route.
- Off-screen 1200x675 export map with preserveDrawingBuffer only there; credits incl. licence URI burned in; proven on chromium/firefox/webkit in S5 before share wiring.

### Decisions

- Scope, replay, share flow, image content and highlight definitions per DESIGN.md 2026-11-22 rows (user 2026-11-22).

---

## Current Feature: Issue #63: split-flap lottery route then direction
<!-- orchestra:block-id: issue-63-split-flap-lottery-route-then-direction -->

### Context

- Goal: the split-flap lottery reveals the route first, then the direction, so the direction row cannot reveal the route; hold the result before settle; size rows from all candidates; phones wrap/shrink long names.
- Key files: src/features/game/animation/turnMomentPolicy.ts, turnMoments.ts, src/features/game/components/LotteryReveal.tsx, LineBadge.tsx, lineBadge.ts, src/styles.css (lottery block), tests/unit/turn-moment-*.test.ts, tests/e2e/ui-pop-turn-moments.spec.ts, tests/e2e/support/turnMoments.ts
- Dependencies: none new
- Complexity: SIMPLE (3 steps + 4 feedback fixes F1-F4)
- Plan/handoff: .claude/docs/plans/lottery-sequential-reveal-plan.md; branch feature/lottery-sequential-reveal

### Decisions

- Timing: D = round(0.4F), H = round(0.25F); stage F+D+H / F+H / D+H; no new stage key or TurnMomentTiming field.
- Leak-free sizing: invisible sizer copies of every candidate (direction sizers = both labels of every candidate service + 方向 ？); board cap 27rem.
- Phones: badge names wrap to 2 lines; names >=19 chars 85%, >=24 chars 70% (<=600px), decided by name only.
- Implementation by Claude subagents (Sonnet implements, Opus reviews), pause after every step.

---

## Current Feature: Issue #61: item explanations and roll adjustment range
<!-- orchestra:block-id: issue-61-item-explanations-and-roll-adjustment-range -->

### Context

- Goal: PR1 = effect chips and harmful items explainable by hover/tap, harmful-pickup toast 2nd line, non-modal roll-adjustment dialog so the map pans/zooms; PR2 = 出目調整券±2/±3 (exactly ±N), faces above 6, SAVE_VERSION 5.
- Plan/handoff: .claude/docs/plans/item-explanations-roll-range-plan.md (PR1 steps 1.1-1.6, PR2 steps 2.1-2.4)
- Research: .claude/docs/research/feature-item-explanations-and-roll-adjustment-range-codebase.md
- Dependencies: none new
- Complexity: COMPLEX (10 steps, 2 PRs)

### Decisions

- Product decisions per DESIGN.md 2026-11-25 rows (user 2026-11-25).
- Weights ±1/±2/±3 = 3:2:1; toast copy C2 as in plan section 7; following restored after the adjustment decision (C3 changed by user).
- Pacing: stop after every step; Claude subagents (Sonnet implements, Opus reviews).

---

## Current Feature: Issue #72: map readability
<!-- orchestra:block-id: issue-72-map-readability -->

### Context

- Goal: board-first map (thin 30% background lines, lottery-candidate emphasis, faded basemap labels), colour-vision report, gold pulsing 新橋 ring + 「ここに着けばゴール」 bubble after 30/30, per-turn replay camera with seek-bar strip and button-only results, render-only offsets for exactly shared track.
- Plan: .claude/docs/plans/map-readability-plan.md (23 steps, 3 PRs, Codex validated PASS round 3, then user default changes); handoff: .claude/docs/plans/map-readability-handoff.md; prompts: .claude/docs/plans/map-readability-prompts.md
- Research: .claude/docs/research/feature-map-readability-{brief,codebase}.md
- Branches: PR1 feature/map-focus-goal, PR2 feature/replay-camera-strip, PR3 feature/shared-track-offsets
- Dependencies: none new
- Complexity: COMPLEX

### Architecture

- PR1 starts with pure moves out of RailwayMap.tsx (railwayMapCamera.ts, useSegmentFlash.ts) to get under 800 lines.
- Lottery candidates published by deriveTurnMomentDisplay only during lottery-flip/lottery-settle; new lotteryCandidates layer.
- Basemap symbol opacity scaled from each style's own values at style.load; goal pulse is a CSS DOM halo.
- Replay store gains seek/step/cardExpanded/showResults; useClearReplayCamera fits per turn with manual lock.
- buildCorridorOffsets derives render-only fragments keeping properties.featureId; dataVersion and saves unchanged.

### Decisions

- Scope and product choices per the brief (user 2026-11-26): focus always on, no toggle; no map line codes, no marker badge; colour-vision report only; exactly shared offsets only; manual replay view kept.
- Defaults changed by user 2026-11-26: focus not on title map; 前 from done selects first turn; seek/step keep playing; strip history trigger on desktop only.
- Pacing: stop after every step; Codex Luna xhigh implements, Sol low reviews (user 2026-11-26).
- DESIGN.md rows R1-R5 recorded at each PR's docs step (1.10, 2.7, 3.6).

---

## Current Feature: Issue #73: loading reliability and progress analytics
<!-- orchestra:block-id: issue-73-loading-reliability-and-progress-analytics -->

### Context

- Goal: PR1 = map failure overlay clears after a later load, remove the green TitleMapPlaceholder everywhere (cream title backdrop), abortable loaders with 3 s slow notice / 20 s timeout / 再読み込み (location.reload), stale README/manual/DESIGN numbers; PR2 = game_progress milestones, game_start settings snapshot + resume segments_bucket, privacy page.
- Plan/handoff: .claude/docs/plans/analytics-loading-reliability-plan.md (PR1 steps 1.1-1.5, PR2 steps 2.1-2.4); .claude/docs/plans/analytics-loading-reliability-handoff.md; prompts .claude/docs/plans/analytics-loading-reliability-prompts.md
- Research: .claude/docs/research/feature-analytics-loading-reliability-{brief,codebase}.md
- Branches: PR1 feature/loading-reliability, PR2 feature/progress-analytics
- Dependencies: none new
- Complexity: COMPLEX (9 steps, 2 PRs)

### Architecture

- EditionApp owns one AbortController and two named-constant timers per load run; late or partial results after the timeout are discarded; reloadPage() in its own module.
- RailwayMap error/load handlers guarded by the current attempt; a later load clears styleFailed.
- Title backdrop: #root:has(.title-screen) uses --color-cream; paintedAttempt/schedulePaintedState removed.
- game_progress {milestone: turn_10..turn_150 | segments_10..segments_29} from committed session.game; first observation per session is a baseline; logic in useGameAnalytics.ts, GameApp.tsx must not grow.

### Decisions

- Scope and product choices (user 2026-11-29): 2 PRs; progress + resume + settings events; reload = full page reload; green loop removed everywhere; deferred start out of scope; sim not re-run (2026-11-26 baseline used).
- Pacing: stop after every step; Codex Luna xhigh implements (fast mode as needed), Sol low reviews (user 2026-11-29).

---

## Current Feature: Issue #71 phone layout, map follow, item dialogs
<!-- orchestra:block-id: issue-71-phone-layout-map-follow-item-dialogs -->

### Context

- Goal: 現在地 button (desktop+phone, resumes stored follow), smaller fixed phone portrait panel (min(312px,45%), 3-row stats, collapsed empty inventory), discard select→confirm, narrow landscape side panel, 56px short-side slots, readable short-side lottery, 560px PC choice dialogs. UI only; engine/RNG/save/public data unchanged.
- Plan: .claude/docs/plans/phone-layout-map-follow-plan.md; handoff: phone-layout-map-follow-handoff.md; prompts: phone-layout-map-follow-prompts.md
- Research: .claude/docs/research/feature-phone-layout-and-map-follow-{brief,codebase}.md
- Dependencies: none new
- Complexity: COMPLEX (4 PRs, 9 steps)

### Decisions

- Scope, panel 312px, trend line hidden on phone portrait, 568x320 → landscape layout, 現在地 sets stored follow ON, menu toggle kept, no 追尾OFF badge: user 2026-11-30.
- Pause after every step; Codex Luna xhigh implements (fast as needed), Sol low reviews: user 2026-11-30.

---

## Current Feature: v1 visual redesign (#166, #167, #168, #181, #182)
<!-- orchestra:block-id: v1-visual-redesign-166-167-168-181-182 -->

### Context

- Goal: one approved design for cards, play panel, title, 遊び方 and credits before v1.0.0
- PRs: #184 cards, #185 panel, #186 title, #187 ticket tear, then branch `feature/v1-wide-guide` (wide guide, docs)
- Key files: `src/styles.css`, `src/features/game/components/{titleTicket,guideScreens}.css`, `TitleTicket.tsx`, `ticketTear.ts`, `RulesGuide.tsx`, `useCurrentSection.ts`, `src/features/map/titleLoop.ts`
- Complexity: COMPLEX

### Decisions

- Recorded in `.claude/docs/DESIGN.md` Key Decisions (2026-12-23 and 2026-12-24)
- Redesign PRs merge only after the user has seen before/after images

### Next

- Release PR `develop` -> `master` lists `Closes #166`, `Closes #167`, `Closes #168`, `Closes #181`, `Closes #182`
- Real-device checks are listed in `docs/manual/public-launch/status.md`
