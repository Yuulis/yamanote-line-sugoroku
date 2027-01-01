# Codebase scan: multiplayer rooms server (Issue #221)

Scanned 2026-12-29 on `develop` (776df88).

## What the server reuses

- `src/features/game/engine/` and `src/types/network.ts`: pure TypeScript, no DOM, clock or global randomness. The #220 spike ran them unchanged in Workers.
- `src/features/game/gameConfig.ts`: `ITEM_GAME_CONFIG.rulesetVersion` (`tokyo-suburban-items-4`) is the ruleset to compare with clients.
- `public/data/manifest.json` (48 KB): `dataVersion`. The larger data files are first needed in #222.
- `src/data/guards.ts`: the house style for validation is hand-written type guards (`isRecord`, `isNonEmptyString`); no schema library is used.

## Conventions

- One root npm package, exact dependency versions, Node 24, TypeScript 6.0.3 strict with `noUncheckedIndexedAccess`, Vitest 5.0.2 in the node environment, tests in `tests/unit/*.test.ts`.
- `tsconfig.app.json` includes `src` and `tests` with DOM types; Workers types would clash there, so the server needs its own tsconfig.
- CI (`.github/workflows/ci.yml`) runs on every push; actions are pinned by SHA. A change outside `docs/` and `*.md` makes a PR run the full E2E matrix.
- Vercel builds the root package with the Git integration. `tests/unit/vercel-config.test.ts` fixes `vercel.json` to headers only.
- Production origin: `https://yamanote-line-sugoroku.vercel.app`.

## Checked in a throwaway harness (wrangler 4.177.0, Node 24)

- `createTestHarness` from `wrangler` runs the Worker under plain Vitest-compatible Node code. `@cloudflare/vitest-pool-workers` 0.23.0 needs Vitest 4 and does not fit this repository.
- `evictDurableObject(..., { webSockets: "hibernate" })` keeps sockets and their attachments, resets memory, and the next message is answered.
- Test-only `vars` override time limits, so alarms can be tested in seconds.
- `storage.kv` (synchronous) works on SQLite-backed objects; reading a missing room writes nothing.
- In `webSocketClose` the closing socket is still in `getWebSockets()` with `readyState` 2, so it must be excluded when counting connections.
- `listDurableObjectIds` also lists objects that never stored anything: check deletion through behaviour.
- The rate limit binding works locally. Its availability on the Free plan is not stated by the documentation; one community answer says yes. A deployment has to confirm it (#229).
- `node_modules` of wrangler is 232 MB.

## Consumers

Nothing in the app imports the server. #222 adds turns to the room object, #223 and #224 use the protocol module from the app, #229 deploys it.
