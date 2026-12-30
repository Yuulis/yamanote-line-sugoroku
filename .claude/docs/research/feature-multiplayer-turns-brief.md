## Feature Brief: multiplayer turns on the server (Issue #222)

### Current State
- Architecture: `server/` (#221) seats players and starts a room, then nothing happens. The engine runs unchanged in Workers.
- Relevant files: `server/src/room.ts`, `server/src/roomState.ts`, `src/features/multiplayer/protocol.ts`, `src/features/game/engine/itemTurn.ts`, `src/features/game/itemSession.ts`. Details: `feature-multiplayer-turns-codebase.md`.
- Patterns: pure transitions over one stored record; the Durable Object only does sockets, storage and the alarm.

### Feature Goal
Everybody chooses at the same time, the server rolls and resolves all players with the single-player engine, applies the time limits, and ends the game with a ranking.

### Scope
- Include: choose, adjust and discard phases; validation; time limits; pause when nobody is connected; continuation after hibernation and reconnection; end and ranking; messages without generator states.
- Exclude: screens (#223-#227), automatic play for absent players and leaving a running game (#228), deployment (#229), a rematch (#227), sabotage (#232).

### Complexity Classification
- Classification: COMPLEX
- Estimated files: about 6 new, 9 modified
- Estimated LOC: 900-1200 including tests
- Implementation route: lead direct (one dependency chain)
- Extra review: one read-only Codex review of the finished change

### Architecture
- `server/src/match.ts`: pure. Start, submit, expire, view. One engine state per player, seeded `<random>:<player id>`.
- `server/src/ranking.ts`: pure. Finishers first, then covered target sections; shared ranks skip places.
- `server/src/network.ts`: builds the network once, on first use.
- `src/features/multiplayer/gameProtocol.ts`: decisions, public states and their guards.
- The alarm is the earlier of the turn deadline and the end of the room; with nobody connected it is the deletion time and the game pauses.
- `turn` messages carry records and compact states; the full own state is sent only at the start and on return.

### Integration Points
- `rollDecisionOptions` moves to `src/features/game/itemRollAdjust.ts` and is imported by `itemSession.ts`; single-player behaviour stays.
- #221's record gains `game`; `ROOM_SCHEMA` rises. `PROTOCOL_VERSION` stays 1 because nothing is deployed.

### Risks
- A generator state leaks through a new field: public states are built field by field, and a test searches every message for generator values.
- The turn deadline and the deletion time compete for one alarm: one function computes the alarm from the record and the connections.
- The time for animations is a guess (8 s): one constant, tuned in #231.
- The branch is stacked on PR #264: its PR to `develop` opens after that merge.

### Success Criteria
- The same seed and decisions give the same states as the single-player engine.
- Tests cover ties, timeouts in all three phases, double and stale submissions, foreign or missing tickets, hibernation while a decision is pending, pause and return.
- No message contains a generator state or a seed.
- Rows written per 50-turn four-player game stay near the 420 measured in #220.
- Root typecheck, unit tests and build pass; single-player expectations do not change.
