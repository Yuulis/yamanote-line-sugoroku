# One-Line Edition (#239): Codebase Scan

Scanned 2026-12-27 on `develop` (df80804).

## Engine assumptions to lift

- `engine/config.ts` `validateConfig`: the target must be circular; every other service needs both directions; the start
  station may not be an end of any linear service (this rejects lines that start at a terminus).
- `engine/goal.ts` / `movement.ts`: clear = all target segments in `targetDirection` + arrival at the start station.
- `engine/landing.ts`: the target service is always boarded in `targetDirection`, without a direction draw.
- `engine/itemOptions.ts` / `itemTurnPreparation.ts`: direction tickets are refused on the target line; the deadhead
  destination always faces `targetDirection`.
- `engine/save.ts` `parseConfig` checks exact keys with `itemPolicy` optional. A second optional key keeps every existing
  save valid: no `saveVersion` or `rulesetVersion` change for the Tokyo suburban edition.

## Data

- The bundle has 3,988 directed segments. Only `jr-yamanote` lacks reverse segments (30). When another line is the target,
  the Yamanote needs an inner loop.
- Reverse segments of other services reuse the geometry feature ids of the forward ones, so the inner loop can be derived
  when the network is built. No geometry, `dataVersion`, or bundle change is needed.
- `records/coverage.ts` `coverageId` already maps both directions of a segment to one id: derived segments add no coverage.

## UI that names the Yamanote line or a loop

- Text: `itemPresentation.ts`, `targetProximity.ts`, `ItemUseDialog.tsx`, `TargetProgressBar.tsx`, `GamePanel.tsx`
  (uncovered sections), `ClearScreen.tsx` (summary), `rulesGuide.ts` (goal and direction text), `shareText.ts` (hashtag).
- Progress is counted from `targetSegmentIds` in `GameApp`, `GamePanel`, `turnResultCard`, `turnMomentPresentation`,
  `progressMilestones` and the segment flash: each must count a section covered in either direction once.
- Goal guidance (`turnMomentPresentation.ts:408`, the goal ring) points at the start station after coverage; a line goal
  has no return trip.
- Map layers take `targetServiceId`; geometry ids are shared by both directions, so highlighting needs little change.
- `records/achievements.ts` group `loop` (一周) judges any clear, so a short line would earn it.
- `EditionPicker` appears once two editions are registered; `EditionApp` already handles it.

## Measured length (prototype on the real engine and items-4 rules)

500 games per cell; `skilled` = greedy simulation policy, `casual` = random item use. Median / 90th percentile turns.
Direction draw on the target line 3:2 toward the nearest uncovered section. Raw output and the throwaway patch:
`.claude/logs/one-line-edition/` (untracked).

| Line (start) | Sections | Target share | Skilled | Casual |
|---|---|---|---|---|
| Yamanote (current, 2,000 games) | 30 | 1/2 | 48 / 106 | 96 / 201 |
| Ginza (Shibuya) | 18 | 1/3 | 44 / 103 | 83 / 194 |
| Ginza (Shibuya) | 18 | 1/2 | 31 / 69 | 62 / 157 |
| Chuo Rapid (Tokyo) | 23 | 1/3 | 47 / 117 | 106 / 245 |
| Chuo Rapid (Tokyo) | 23 | 1/2 | 34 / 96 | 75 / 215 |
| Marunouchi (Ikebukuro) | 24 | 1/3 | 49 / 100 | 102 / 219 |
| Hibiya (Naka-meguro) | 21 | 1/2 | 43 / 96 | 78 / 188 |
| Toyoko (Shibuya) | 20 | 1/3 | 32 / 86 | 65 / 157 |
| Toyoko (Shibuya) | 20 | 1/2 | 22 / 62 | 46 / 118 |
| Keihin-Tohoku (Omiya) | 46 | 1/2 | 63 / 126 | 122 / 265 |
| Chuo-Sobu Local (Mitaka) | 38 | 1/2 | 63 / 135 | 125 / 300 |
| Den-en-toshi (Shibuya) | 26 | 1/2 | 23 / 71 | 43 / 147 |
| Inokashira (Shibuya) | 16 | 1/2 | 10 / 43 | 17 / 88 |

Lines with many transfer stations are longer: the lottery takes the player off the line more often.

## Operator goals (user direction, 2026-12-27)

The user prefers goals per operator over an ever-growing list of lines, chosen as an option next to the Yamanote loop
rather than as separate editions. The title stays 山手線すごろく; riding a section in either direction covers it.

Prototype results, start at the operator's hub, clear on the last section, lottery share 1/2 for lines that still have
uncovered sections, directions 3:2 toward the nearest uncovered section. Median / 90th percentile turns. Each cell ran for
22 s, so sample sizes differ (own network 16-300 games, full network 4-72): treat the full-network figures as rough.

| Operator (start) | Lines | Sections | Own lines only: skilled | Own lines only: casual | Whole network: skilled |
|---|---|---|---|---|---|
| Sotetsu (Yokohama) | 3 | 26 | 26 / 49 | 37 / 69 | 43 / 98 |
| Yokohama Subway (Yokohama) | 2 | 40 | 29 / 50 | 38 / 68 | - |
| Odakyu (Shinjuku) | 3 | 69 | 49 / 81 | 68 / 129 | 73 / 136 |
| Keikyu (Shinagawa) | 5 | 72 | 62 / 103 | 90 / 147 | 95 / 189 |
| Keio (Shinjuku) | 6 | 68 | 74 / 114 | 102 / 162 | 97 / 164 |
| Keisei (Ueno) | 8 | 89 | 84 / 114 | 122 / 185 | - |
| Toei (Shinjuku) | 5 | 103 | 88 / 117 | 130 / 186 | 191 / 246 |
| Tokyu (Shibuya) | 9 | 108 | 106 / 157 | 168 / 226 | 180 / 208 |
| Tokyo Metro (Shibuya) | 10 | 176 | 167 / 230 | 241 / 313 | 243 / 371 |
| Yamanote loop (current) | 1 | 30 | - | - | 48 / 106 |

- Clearing at 90 %: Metro 120 / 137 skilled and 178 / 230 casual; Toei 66 / 96 and 104 / 142 (own lines only).
- With only the operator's lines the Yamanote is absent, so no inner loop has to be derived.
- Tobu (160 + 46 stations) and Seibu (86 + 6) split into two unconnected parts on their own lines. JR East has 922
  sections. TX, Hokuso and Minatomirai have one line each. These need another rule or stay out.
