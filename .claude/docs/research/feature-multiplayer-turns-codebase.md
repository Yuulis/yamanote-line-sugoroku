# Codebase scan: multiplayer turns on the server (Issue #222)

Scanned 2026-12-29 on `feature/multiplayer-rooms-221` (860ee17).

- `beginItemTurn` / `finishItemTurn` / `resolveItemDiscard` are pure and throw `GameEngineError` on an illegal decision, so they validate ownership and legality. They copy command objects with a spread: unknown fields from a client would end up in records, so the parser has to rebuild commands.
- `rollDecisionOptions` in `src/features/game/itemSession.ts` decides whether a revealed die can still be changed. It only needs `itemRollAdjust.ts`; moving it there lets the server use the same rule without the session layer.
- Generator state is held in `rngSeed`, `rngState`, `itemRngState`, `pending.rngStateAfterRoll`, `pending.nextItemRngState` and `pending.position.*`. Item ids are `item-<turn>` and reveal nothing.
- A full inventory leaves `pending.kind === "discard"`: the move is already resolved and shown (`pending.record`) before the player discards.
- `movementHistory` grows without need for the rules; the spike kept it out of the state and in one log row per turn.
- Move animations last at most 6 s (`MAX_MOVE_DURATION_MS`), before the lottery and item notices.
- Data: the three JSON files and the engine bundle to 1.4 MB; building the network takes 38 ms in Node.
- Measured over 200 games (24,825 turns): a turn record is 1.1 KB (median) and 4.1 KB at most; a player's public state without `completedSegmentIds` is 0.6 KB at most, with it 23 KB.
- #221: `server/src/room.ts` owns the single alarm and uses it for deletion. It re-reads everything from one `storage.kv` record.
