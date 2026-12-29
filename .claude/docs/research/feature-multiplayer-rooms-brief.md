## Feature Brief: multiplayer rooms server (Issue #221)

### Current State
- Architecture: a static React app on Vercel; the engine runs in the browser. No server exists. The #220 spike proved one Durable Object per room.
- Relevant files: `src/features/game/engine/`, `src/features/game/gameConfig.ts`, `src/data/guards.ts`, `public/data/manifest.json`, `.github/workflows/ci.yml`. Details: `feature-multiplayer-rooms-codebase.md`.
- Patterns: hand-written guards, exact dependency versions, Vitest in node, strict TypeScript.

### Feature Goal
A server where someone creates a room, up to four people join with a code and a name, get their seat back after a disconnect, and the host starts the game. Turns come in #222.

### Scope
- Include: `server/` package; room code; join, leave, resume, host, start; shared message format and validation; version check; origin check; rate and size limits; deletion of rooms; tests; a CI job; a development guide.
- Exclude: turns and rolls (#222), any client code or screen (#223, #224), deployment, staging and the kill switch (#229), handling of absent players during a game (#228), privacy policy (#230).

### Complexity Classification
- Classification: COMPLEX
- Estimated files: about 17 new, 4 modified
- Estimated LOC: 900-1200 including tests and docs, lock file excluded
- Implementation route: lead direct (one dependency chain)
- Extra review: one read-only Codex review of the finished change (untrusted input, concurrency)

### Architecture
- `src/features/multiplayer/protocol.ts`: message types, `PROTOCOL_VERSION`, versions triple, error codes, guards, room code and name normalisation. Pure; imported by server and, later, app.
- `server/src/index.ts`: Worker. `POST /rooms` creates; `GET /rooms/:code/ws` upgrades. Checks origin and per-IP rate limits before touching an object.
- `server/src/roomState.ts`: pure transitions (create, join, resume, leave, start, host, view).
- `server/src/room.ts`: Durable Object. Sockets, storage, alarm. Connection state is derived from open sockets, never stored.
- The room is one `storage.kv` record with a schema number. An unknown code reads and writes nothing.
- Browsers cannot read the HTTP status of a refused WebSocket, so join errors are messages followed by a close.

### Integration Points
- Engine and types: imported by relative path from `src/`; nothing is copied.
- #222: adds a turn state to the same record and shares the single alarm of the object.
- CI: a new job with its own install; the root package and the Vercel build do not change.

### Risks
- Someone uses up the free quota: per-IP limits (20 connections and 3 rooms a minute), few rows per action, no writes for unknown codes. A determined attacker can still stop multiplayer until 09:00; single player is unaffected and nothing is billed.
- The rate limit binding may not exist on the Free plan: confirm at the first deployment (#229); fallback is a counter object.
- Players behind one IP address share limits: limits are set well above normal use.
- A merge before v2.0.0 would put server files into the release: merge after 2026-12-30.

### Success Criteria
- Tests cover create, join, full room, unknown room, resume, version mismatch, leave, host change, start, limits, hibernation and deletion.
- `npm run dev` in `server/` starts a local server and the steps are in `docs/manual/development/multiplayer-server.md`.
- The engine and types come from `src/` without a copy.
- Root typecheck, unit tests and build pass unchanged; the production bundle does not change.
- CI runs the server typecheck and tests on every push.
