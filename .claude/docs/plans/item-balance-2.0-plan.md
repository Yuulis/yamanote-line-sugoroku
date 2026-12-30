# Item balance 2.0 (Issue #237, items from #136)

Status: approved by the user on 2026-12-27. Work runs through PR 2 without a stop; the user then reviews the screenshots.

## Decisions (user, 2026-12-27)

- Drop chance 60%, harmful share 30%, inventory 3 (was 30% / 30% / 3).
- New beneficial items: 振り直し券 (`reroll`), 乗換案内 (`transfer-guide`), 各停券 (`local`). Weight 6 each, as measured.
- 乗換案内 makes the Yamanote certain when the arrival station offers it, instead of doubling its weight.
- Not adopted: 振替乗車票 (0.06 uses per game) and 混雑 (milder than the current harmful items).

Measurements: `.claude/docs/research/item-system-simulation.md`, "Issue #237".

## Rules of the new items

All three count as the one active item of the turn and cannot be used on a delay or oversleep turn.

| Item | When | Effect | Edge cases |
|---|---|---|---|
| `local` | before the roll | Ride exactly one stop. No die is drawn. | The arrival lottery and pickup run as usual. It can clear the game. |
| `reroll` | after seeing the roll | Draw a second die; it replaces the first, even if lower. | No adjustment afterwards. The second die comes from the main RNG stream, after the first. |
| `transfer-guide` | before the roll | At this turn's arrival, the Yamanote is chosen if it is an eligible candidate. | Suspension and detour still filter first. If the Yamanote is not eligible the normal lottery runs and the ticket is spent. A certain result draws no RNG and shows no lottery animation. |

## Engine and save

- `src/types/network.ts`: three kinds appended to `BENEFICIAL_ITEM_KINDS`; pre-roll commands for `local` and `transfer-guide`; roll decision is an adjustment or a reroll.
- `ItemRideRecord`: `movementMode` gains `local` (then `rawRoll` and `effectiveFace` are null); new `reroll: { instanceId, roll } | null`.
- `itemTurnPreparation.ts`, `itemTurn.ts`, `landing.ts`/`itemOptions.ts`, `saveSchema.ts`, `saveItemReplay.ts`: same behaviour in play, structural replay and seeded replay.
- `SAVE_VERSION` 6. v5 saves are refused with the existing rules-changed message; no migration.
- Ruleset `tokyo-suburban-items-4`. Personal bests start again under the new ruleset; coverage and achievements stay.

## Pull requests (stacked, to `develop`)

1. **Engine**: kinds, turn rules, save v6, replay, unit tests, names and icons (the types require them). The product item pool is unchanged, so play does not change yet. Save fixtures regenerated for the new shape.
2. **Screens**: item use and hints (各停券 shows the next station; 乗換案内 warns when no Yamanote station is within six stops), 振り直す in the roll dialog, the second die, log, history, result card, toasts, clear results, rules guide. Screenshots on desktop and phone for the user.
3. **Ruleset switch**: 60%, weights, `items-4`; seeds and save fixtures searched again; E2E for the new items; simulation policies for the new kinds and the 5,000-game baseline; `docs/manual/tokyo-suburban/rules.md`; achievement difficulty and the multiplayer length table (#219) measured again.
4. **Release 2.0.0**: version, release notes, advance notice text. Follows `docs/manual/public-launch/data-update-policy.md`: at least one week after promotion starts, notice first, X posts by the user.

After PR 1 merges, `develop` breaks 1.x saves. A 1.x fix must branch from `master`.

## Acceptance

- `npm run typecheck`, `npm test`, `npm run build`, phone `@layout` E2E; full matrix on each PR.
- Every new item: play, save, reload while a decision is pending, and seeded replay give the same state.
- A turn never uses two active items; `reroll` followed by an adjustment is refused, also in a forged save.
- 5,000-game baseline: no errors or capped games; greedy median within 40-52 turns (prototype: 46).
- v5 saves show the rules-changed message and are kept until discarded.

## Risks

- About 57 E2E and 6 unit tests depended on seeds in the last ruleset change (#134); PR 3 is mostly that work.
- The roll dialog opens on more turns, because tickets for it are held more often. Check the pace in the PR 2 build.
- The roll dialog is tight on phones with five or more choices; 振り直す adds one.
