# Spike Report: Durable Objects room sync (Issue #220)

## Question
Can one Cloudflare Durable Object per room run the existing engine and keep up to four players in sync, inside the Workers Free plan at 100 four-player games a day?

## Verdict: GO
**Confidence**: HIGH
**Decisive factor**: the unmodified engine gives identical results on the server, and 100 fifty-turn games a day use about 42% of the tightest free limit (rows written).

## Investigation Parameters
- Time budget: 4 hours
- Mode: PROTOTYPE
- Date: 2026-12-28

## Success Criteria Evaluation
| Criterion | Evidence | Met? |
|-----------|----------|------|
| the engine gives identical results in Node, a browser and Workers | Same hash over 400 games in Node, Chromium, Firefox, workerd and a deployed object | YES |
| a hibernated room wakes and answers without a wait players notice (target: under 1 s) | 12 to 27 ms; 67 to 157 ms when the network is rebuilt | YES |
| a submit from Japan is answered in well under the 10 s decision limit (target: median under 300 ms) | Median 23 to 25 ms, maximum 59 ms, on one home connection | YES |
| one measured four-player game times 100 stays under every daily free limit | 41,800 of 100,000 rows; 28,000 of 100,000 requests; 39 of 13,000 GB-s | YES |
| a deploy does not lose a running room | State kept in both modes; a forced update drops the sockets, and reconnecting continues the turn | YES |

## Sub-question Findings
Details and raw figures: `spike-durable-objects-room-sync-feasibility.md`; documentation: `spike-durable-objects-room-sync-research.md`.

### Determinism
- Finding: no engine change is needed.
- Evidence: 400 seeded games, 52 rooms replayed without a mismatch.
- Assessment: FEASIBLE

### Wake-up and latency
- Finding: neither is noticeable; objects ran in Tokyo or Osaka.
- Evidence: 28 wake-ups, 60 clicks in two browsers.
- Assessment: FEASIBLE

### Free quota
- Finding: rows written are the limit, at about 239 fifty-turn games a day.
- Evidence: Cloudflare's own metrics for one game at a human pace.
- Assessment: FEASIBLE

### Deploys
- Finding: the default deferred update kept the sockets; clients must still reconnect.
- Evidence: 6 rooms in play and 12 idle rooms through two deploys.
- Assessment: FEASIBLE

## Risks
| Risk | Likelihood | Impact | Mitigation |
|------|-----------|--------|------------|
| A busy day passes the row limit and every room stops until 09:00 | L | M | One state row and one log row per turn; tell players; single-player stays up; the paid plan starts at 5 dollars a month |
| Strangers create rooms to use up the quota | M | M | Limit room creation (#229); the prototype hid it behind a key |
| A restart outside our control drops connections | M | M | Automatic reconnection and resume (#228) |
| Mobile connections are slower than measured | M | L | Test on real phones (#231); send changes instead of the full state |
| Cloudflare changes the free limits | L | M | Read the limits again before the release |

## Prototype Results
- Tested: rooms of four automated players, two real browsers, time limits by alarm, hibernation, two deploys, a doubled network.
- Result: VALIDATED
- Evidence: figures above; the Worker was deleted after the measurements.

## Architecture Compatibility
- Assessment: REQUIRES_CHANGES
- Required changes: a server package beside the app that imports `src/features/game/engine`, a message format, a client view without seeds, and reconnection. Nothing in single-player.

## Alternatives Considered
| Alternative | Pros | Cons | Verdict |
|-------------|------|------|---------|
| Vercel Functions with WebSockets | One host | Players of one room can land on different servers; needs an external store (as noted in the issue) | Not needed |
| Workers Paid | Higher limits | Monthly cost | Keep as the fallback |

## Recommendation
GO. Adopt Durable Objects on the Free plan.

### If GO
- Next step: `/feature` in existing mode, starting with #221
- Key constraints to carry forward: alarms instead of timers; WebSocket hibernation API; one state row plus one log row per turn; `deferred` code updates; stored state readable by the next version; never send seeds or generator states; reconnect automatically; delete finished rooms
- Risks to monitor: rows per turn, message size on phones, room creation abuse
