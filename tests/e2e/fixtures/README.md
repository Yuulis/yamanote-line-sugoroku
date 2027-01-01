# Save fixture provenance

Product scenarios use `DEFAULT_GAME_CONFIG` (`ITEM_GAME_CONFIG`,
`tokyo-suburban-items-5`) and the real engine. `productGame.ts` never stages a
beneficial ticket, declines the after-roll
decision (adjustment and reroll), and discards the incoming ticket
on overflow. Harmful effects and passive certificates remain fully active.
Browser `rollOnce` follows the same explicit choices; item-specific specs test
other choices separately. Saves contain real item records and both RNG streams.

`seeds.ts` pins 128-bit hexadecimal seeds, verified in
`tests/unit/e2e-fixture-seeds.test.ts` and `real-data-e2e-scenarios.test.ts`.
The small-bundle seeds were searched on 2026-12-27, the real-bundle ones again on
2026-12-31 for the lines added to `tokyo-suburban-items-5` (Issue #261); a pin
satisfies the predicate in its test and is not necessarily the lowest such seed:

- Small bundle: roll 4 transferring to fixture-south; rolls 3 hitting the area
  boundary and terminus on turns 2/3; a direction-only reverse draw at
  fixture-oimachi on turn 5; no pickup or effect in turns 1-5; completion on
  turn 13: `16aaba`.
- The very-fast overflow/adjustment continuation uses `2aa5c`, turn 7.
- Real bundle: hub `09`; the composed rapid hop in both directions `22` (turns
  233/173); a reverse rapid arrival at 池袋 onto Fukutoshin `1474`, turn 68, with an
  oversleep picked up; cross-operator Korakuen transfer onto the Oedo Line `05`,
  turn 134; Ueno on Joban Rapid `0b`.
- Completed history uses `12e`, turn 91: the last ride is 有楽町 → 新橋 on
  山手線 with raw 4, no event, and no ticket that opens the after-roll dialog.
  An arrival at 都庁前, where the Oedo Line parts, uses `05`, turn 239. Accessibility's
  repeated-roll announcement uses `9e`.
- `itemScenarios.ts` pins one small-bundle seed per item scenario.

The three current `tokyo-suburban-*-save.json` files were regenerated on
2026-12-31 at turns 90, 133 and 238. `item-saves.provenance.json` records seed,
turn, ruleset/data versions, the SHA-256 of every bundle file and saved file.
The script also regenerates `tests/unit/fixtures/edition-save-compatibility.json`
from the before-clear save and its next production turn, plus
`tests/unit/fixtures/current-product-records.json` from the pinned Korakuen and
composed-hop scenarios.

Regenerate from the repository root:

```bash
node --input-type=module <<'JS'
import { createServer } from 'vite';
const server = await createServer({ server: { middlewareMode: true } });
try { await server.ssrLoadModule('/tests/e2e/fixtures/regenerate-saves.ts'); }
finally { await server.close(); }
JS
```

`old-capital-region-save.json` and its provenance are immutable historical v3
fixtures: they fail with `UNSUPPORTED_SAVE_VERSION`, even on their source data.
`historical-classic-before-clear-save.json` preserves the exact pre-S11 v4
classic fixture bytes: it fails with `DATA_VERSION_MISMATCH` against the live
product bundle. With a test-only network view using the fixture's historical
data version, it yields `RULES_VERSION_MISMATCH`; v4 rejection happens before
the saved history or its seeded turn-41 trajectory is replayed.
Neither historical fixture is a regeneration target. Rejection must preserve
storage bytes across reloads until the player explicitly discards them.
