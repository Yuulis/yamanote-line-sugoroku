# Codebase scan: personal records, coverage, achievements (Issue #236)

## Affected area

- `src/features/game/useGameApp.ts`: the only owner of commits and saves. A completed game appears either as `session.game.status === "completed"` or, on the title, as `saveLookup.kind === "valid"` ("クリア結果を見る").
- `src/features/game/store/`: storage is injected as `StorageLike | null`; every call is guarded and returns a value (`SaveWriteResult`, `*ReadStatus`), never throws. `settings.ts` is the pattern for a versioned JSON payload under its own key.
- `src/app/GameApp.tsx`: wires storage, network, presentation, title, panel, clear screen, toasts (`toastInputs` -> baseline filter -> `useToastQueue`).
- `src/features/game/components/TitleScreen.tsx`: `TitleView` ("title" | "credits" | "rules") with sub-screens, Escape to return, focus restoration to the opener button.
- `src/features/game/components/ClearScreen.tsx`: stats `<dl>`, one polite live region (`ClearAnnouncements`), phone and desktop share one DOM.
- `src/features/game/toastQueue.ts`: turn toasts are ordered by `(turn, eventIndex)`; negative indexes are progress milestones, item events start at 0. Toasts present when a session is entered are never replayed.
- `src/features/game/presentationResolver.ts`: `lineGroups()` (134 groups, `operatorId`), manifest `uiPresentation.operators` (15).

## Facts measured on the shipped data

- 3,988 directed segments; 2,009 when both directions of one service count once; every id is `<service>:<from>:<to>`.
- Storing all 2,009 ids takes about 90 KB of JSON.
- `rngSeed` identifies a game; each edition has one save slot.
- `movementHistory` holds everything a clear needs (segments, stops, item events), so records derive from the finished game alone.

## Achievement difficulty (2,000 games per policy, product engine, 2026-12-27)

Greedy / random policy, share of games: clear within 20 turns 10% / 5%; within 50 turns 37% / 17%; 200 turns or more 3% / 16%; all four harmful items 37% / 60%; eight operators 16% / 37%.
Stops: Atami 1.4% / 3.5%; Narita Airport 1.6% / 4.0%; Umi-Shibaura 0.7% / 1.4%; Katase-Enoshima 1.6% / 4.8%; Choshi 0.1% / 0.6%; Namie 0.6% / 1.4%.
Median games until complete (greedy / random, 10 windows of up to 300 games): 10 lines 5 / 2.5; 50 lines 39 / 16; Oedo Line 34 / 15; Tokyo Metro 42 / 31; Toei 58 / 17; coverage 25% 7 / 3, 50% 26 / 9, 75% 98 / 34; 100% not reached in 300 games.

## Conventions

Pure derivation modules plus thin hooks; Vitest files in `tests/unit/` named after the module; Playwright tests tagged `@layout` when they depend on width; Japanese UI text through `PhraseText`.
