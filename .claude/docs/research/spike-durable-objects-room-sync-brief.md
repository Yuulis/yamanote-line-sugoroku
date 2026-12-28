## Spike Brief: Durable Objects room sync (Issue #220)

### Question
Can one Cloudflare Durable Object per room run the existing engine and keep up to four players in sync, inside the Workers Free plan at 100 four-player games a day?

### Parameters
- Time budget: 4 hours (set by the lead; the issue names none)
- Investigation mode: PROTOTYPE
- Started: 2026-12-28 13:00 JST
- Deadline: 2026-12-28 17:00 JST, excluding waits for the user's Cloudflare login

### Success Criteria
- GO if: the engine gives identical results in Node, a browser and Workers; a hibernated room wakes and answers without a wait players notice (target: under 1 s); a submit from Japan is answered in well under the 10 s decision limit (target: median under 300 ms); one measured four-player game times 100 stays under every daily free limit; a deploy does not lose a running room.
- NO-GO if: results differ between runtimes, the engine cannot run inside the Workers limits, or 100 games a day exceed a free limit with no cheap reduction.
- INCONCLUSIVE if: the billed values cannot be read from Cloudflare's own metrics, or rooms cannot be deployed.

### Sub-questions
1. Determinism: same seed and commands give the same states and records in Node, Chromium, Firefox and workerd. Evidence needed: matching hashes over many games.
2. Wake-up: time from a message to the answer when the object is hibernated versus in memory. Evidence needed: client round trips plus cpuTime from `wrangler tail`.
3. Latency from Japan with two browsers. Evidence needed: submit-to-result times, and the data centre the object runs in.
4. Quota: rows written, requests and GB-s of one automated game. Evidence needed: in-object counters checked against Cloudflare's metrics.
5. Deploys: what a running room experiences under the `deferred` and `immediate` code update strategies. Evidence needed: socket events, state after the deploy, and the game finishing with a correct replay.
6. Extra, for Issue #238: does a network twice today's size (about the Kansai estimate) still fit? Evidence needed: the same build and replay with a doubled network.

### Critical Path
Sub-question 1, then 4: a runtime mismatch or a broken quota settles the spike alone.

### Investigation Plan
- Who investigates: Lead directly
- External research: official Cloudflare docs on pricing, limits, lifecycle, code updates, data location
- Technical analysis: engine imports, state size, turn phases of `docs/manual/multiplayer/rules.md`
- Prototype (if applicable): a Worker with a Room object, automated clients and a replay check, in `.claude/spikes/durable-objects-room-sync/`; throwaway, not committed, built by the lead
