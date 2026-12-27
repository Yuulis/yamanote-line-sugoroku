## Feature Brief: personal records, line coverage, achievements (Issue #236)

### Current State
- Architecture: static React app; state only in localStorage (save, settings, hints). Nothing survives from one game to the next.
- Relevant files: `useGameApp.ts`, `store/`, `GameApp.tsx`, `TitleScreen.tsx`, `ClearScreen.tsx`, `toastQueue.ts`, `public/privacy.html`.
- Patterns: injected `StorageLike`, versioned payload per key, pure derivation plus thin hook.

### Feature Goal
Give players goals that span several games: best turns and clear count, the share of the network ridden so far, and achievements.

### Scope
- Include: records store; best/clear count; coverage by total, operator, line; achievements with a few hidden ones; in-game toast and clear-screen notice; records screen from the title; reset; privacy text; data-update policy note on stable segment ids.
- Exclude: engine, ruleset, railway data, save format; comparison with other players (#124); coverage drawn on the map; export/import; analytics events.

### Complexity Classification
- Classification: COMPLEX
- Estimated files: about 25 including tests and docs
- Estimated LOC: 1,500-2,200 including tests
- Implementation route: lead direct, three PRs in dependency order
- Extra review: none

### Integration Points
- `GameApp`: a completed game (session or title save) is recorded once per seed and edition.
- `ClearScreen`: new best, newly ridden segments, new achievements.
- `TitleScreen`: a third sub-screen.
- `toastInputs`: provisional achievement toasts sorted after item events; the text names the achievement only.
- `rulesGuide.ts` and `docs/manual/tokyo-suburban/rules.md`: state once that records are kept when the game is cleared.

### Risks
- Double counting on reload or resume: dedupe by seed in the per-edition bucket, and keep that seed through a reset.
- Two tabs overwriting each other: re-read and merge before every write.
- An unknown newer payload: do not overwrite it.
- Title ticket has little room for a third button on 320 px phones: `@layout` test.

### Success Criteria
- Only cleared games change the records; an abandoned game changes nothing.
- A game left midway and resumed later counts in full when cleared, including the turns before the break.
- The same clear counts once across reload, resume and StrictMode; a finished v1.0.0 save is counted on first launch.
- Coverage counts 2,009 segments, either direction of a service counting once.
- The game plays on when storage is blocked, full or corrupt, and the screen says the record was not kept.
- Saves of v1.0.0 still resume; engine, `public/data` and `SAVE_VERSION` are unchanged.
- Typecheck, Vitest, build and phone `@layout` pass locally; PR CI passes on the full matrix.
