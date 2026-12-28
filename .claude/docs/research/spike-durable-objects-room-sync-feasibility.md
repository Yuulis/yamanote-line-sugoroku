# Feasibility: Durable Objects room sync (Issue #220)

Measured on 2026-12-28 with `wrangler` 4.177.0 against a deployed Worker (Free plan, `*.workers.dev`), from one machine in Japan. The Worker was deleted afterwards. The prototype was throwaway and is not in the repository.

## Prototype

- One Durable Object per room. One `room` row holds the whole current state as JSON; an append-only `log` table gets one row per finished turn with everyone's turn records.
- Turn phases follow `docs/manual/multiplayer/rules.md`: choose (20 s), adjust (10 s), discard (10 s). Each phase sets one alarm; no timers.
- WebSocket hibernation API. Seeds and generator states are removed from what clients receive.
- The engine is imported from `src/` unchanged; the data files are bundled as text and parsed on first use.

## Sub-question assessments

### 1. Determinism: FEASIBLE
400 seeded games (32,084 turns, two policies) gave the same SHA-256 over all full final states in Node 24.21, Chromium 153, Firefox 155, local workerd and a deployed object. 52 rooms of automated players (43 local, 9 deployed, of which five stopped early on purpose) were replayed from their seeds and logged decisions with no mismatch. WebKit was not tested.

### 2. Wake-up: FEASIBLE
- Woken after 14 s of silence: 12 to 27 ms (16 wake-ups), against a warm median of 12 ms. The isolate usually survives, so the network is not rebuilt.
- First message right after a deploy, network rebuilt: 67 to 157 ms (12 rooms). The largest CPU time logged for one message was 87 ms.
- 8 of 24 pauses of 14 s did not hibernate the object; idle time is not billed either way.

### 3. Latency from Japan: FEASIBLE
Objects ran in NRT or KIX without a hint. Submit to own result: median 23 ms (Chromium) and 25 ms (Firefox), maximum 59 ms. Click to the other player's screen: median 25 ms, maximum 70 ms (60 clicks). One home connection only; phones on mobile networks were not measured.

### 4. Free quota: FEASIBLE
A four-player, 41-turn game played at 4 s of thinking per decision (374 s), as counted by Cloudflare:

| Item | One 41-turn game | Scaled to 50 turns | 100 games a day | Daily limit | Games a day |
|---|---|---|---|---|---|
| Rows written | 264 + 79 alarms = 343 | 418 | 41,800 | 100,000 | about 239 |
| Object requests, every message counted as one | 229 | 280 | 28,000 | 100,000 | about 357 |
| Duration | 0.317 GB-s | 0.39 GB-s | 39 GB-s | 13,000 GB-s | about 33,000 |

- The billed `rowsWritten` equals the object's own SQL count (264). Alarms appear in no metric; the pricing page bills each `setAlarm` as a row, so they are added here.
- With the documented 20:1 ratio, requests are far lower than the table.
- Duration would have been 47.9 GB-s for the same game if the object had never been idle: hibernation-eligible idle time really is free.
- The 90% case for four random players (86 turns) needs about 720 rows, or 72,000 for 100 games: still inside.

### 5. Deploys: FEASIBLE with reconnection
- `deferred` (30 s): three rooms in play moved to the new version within 7 s, with every socket open. Two were replayed without a mismatch; the third was cut off by the test's own time limit after the move.
- `immediate`: all sockets of the three rooms in play closed with 1006; clients that reconnected after 0.5 s continued on the same turn, no mismatch.
- Idle rooms (6 + 6) kept their sockets in both modes and answered on the new version.

### 6. Kansai-sized network (Issue #238): FEASIBLE
A doubled network (about 3,200 stations) built and played 100 games in one deployed object with the same hash as Node and no memory error. The copy of the Yamanote Line needed inner-loop segments, as #238 already notes.

## Blockers and challenges

Hard blockers: none. Soft challenges:

- The state sent to every player on every change is 12 to 26 KB of JSON, 14 MB in the 41-turn game. Outgoing messages are free, but phones pay for the data: send changes, not the whole state.
- Saved rooms take about 0.2 MB each, so 5 GB would fill in under a year at 100 games a day: delete rooms after the game.
- `completedSegmentIds` and the config make up much of the stored state; neither affects the quota.

## Architecture compatibility

REQUIRES_CHANGES, small: the engine runs as is. A server package, a message format and a view without seeds are new; the single-player app is untouched.
