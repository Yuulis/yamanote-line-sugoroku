## Feature Brief: v1 visual redesign

### Current State
- Architecture: React screens over a full-page MapLibre map; the HUD is a fixed panel whose rect feeds the camera and the overlays.
- Relevant files: `src/styles.css`, `src/features/game/components/{GameHud,GamePanel,TitleScreen,RulesGuide,RulesDialog,InventoryPanel,ItemCard,ItemIcon,EffectChips,ToastHost,FirstPlayHint,DiscardChoice,TurnResultCard}.tsx`, `src/features/map/{camera,railwayMapCamera,railwayLayers,RailwayMap,mapConfig}.ts(x)`, `src/features/editions/registry.ts`, `public/privacy.html`.
- Patterns: pure model + presentational component + Vitest; Playwright `@layout` for viewport-dependent behaviour; duplicated CSS/TS breakpoints. Details: `.claude/docs/research/feature-v1-visual-redesign-codebase.md`.

### Feature Goal
Ship the design approved on 2026-12-23 (canvas page 採用案): a ticket title screen over the live map, a route-map style play panel, one consistent card language with colour-only good/bad items and redrawn icons, and wide rules/credits screens.

### Scope
- Include: #166, #167, #168, #181, #182 as drawn; the undrawn states listed in the plan; intentional updates of tests that assert the old layout; `docs/manual` and DESIGN.md.
- Exclude: rules and item wording (#170), licence link (#171), clear-screen redesign beyond shared icons and surfaces, game rules, railway data, saves format, analytics.

### Complexity Classification
- Classification: COMPLEX
- Estimated files: 45-60 (about half are tests)
- Estimated LOC: 3000-4500 changed
- Implementation route: lead direct in dependency order, four PRs (lane confirmed by the user at approval)
- Extra review: Codex read-only plan check; one review per PR diff

### Integration Points
- Camera and overlays: every consumer of the `.game-panel` rect must keep working with a top-anchored, content-sized desktop panel and a shorter phone panel.
- Lottery flight and coach spotlight: `rideTargetRef`, `directionTargetRef`, `coachDiceTargetRef`, `coachProgressTargetRef` move to the new elements.
- Title map framing: `fitTitleService` takes the measured ticket rect instead of symmetric padding.
- `RulesGuide` is shared by the title and the in-game dialog, so one layout serves both.

### Risks
- Layout tests encode the old design: re-specify each one to the new measurement with equal or stronger strictness; list every changed assertion in the PR.
- Dice position moves with content: keep all optional rows below the dice on desktop and above the panel on phones; assert the dice rect across states.
- Phone panel height change shifts camera padding, coach, pill, and roll-adjustment sheet: re-measure each at 390x844, 320x568, and 844x390.
- Colour-only good/bad: light green against dark red also differs in lightness, and screen-reader text keeps the meaning; #166 asked not to rely on line colour alone, the user chose filled colour.
- Unmerged branch `feature/v1-launch-decisions` edits `TitleScreen.tsx` and `privacy.html`: merge it to `develop` first.

### Success Criteria
- The built app matches boards F1-F16 and R1-R6 at the drawn sizes, checked by before/after screenshots saved in `.claude/logs/screenshots/`.
- Title: PC 1440x900, 820x1180, 390x844, 844x390, 320x568, with and without a save: every action is reachable, and the loop is not covered by the ticket at the drawn sizes.
- Phone panel is at most 220px tall at 390x844 (312px today); no document or panel overflow at 320x568.
- The dice button rect is identical on desktop and on phones across: no items, 3 items, effects, staged item, save failure, with and without the Yamanote pill.
- No visible 「有利」「不利」 tag and no 「（近づく）」「（遠ざかる）」 in the HUD; the accessible text still conveys both.
- No one-sided accent border remains on cards; `privacy.html` uses the app palette.
- Delete button: 44px target or larger, icon plus words, separated from つづきから, confirmation dialog unchanged.
- Rules/credits use the wide layout at 820x1180, 1180x820, 1280x800, 1440x900, equal in the title and in the game; phone rendering of the rules is unchanged apart from the shared item surfaces and icons.
- `npm run typecheck`, `npm test`, `npm run build`, and the full CI E2E matrix pass with no test deleted, skipped, or loosened.
