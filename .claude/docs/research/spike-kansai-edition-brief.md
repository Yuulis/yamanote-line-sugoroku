## Spike Brief: Kansai edition linked to Tokyo by the Shinkansen (Issue #238)

### Question
Can a Kansai edition (all Kanto lines, the Tokaido Shinkansen and Kansai) be built on the current engine, data pipeline and app, and is it worth playing in the shape Issue #238 describes?

### Parameters
- Time budget: 4 hours (set by the lead; the issue names none)
- Investigation mode: PROTOTYPE
- Started: 2026-12-28 14:05 JST
- Deadline: 2026-12-28 18:05 JST

### Success Criteria
- GO if: a network generated from N02 for the proposed area runs on the engine; at least one goal gives a game length between today's Tokyo goals (about 50 to 300 turns for casual play); the bundle stays under the 921,600-byte gzip cap; the map loads about as fast as today.
- NO-GO if: the engine or map cannot carry the network, or every goal is far too long or too short.
- INCONCLUSIVE if: no realistic network can be generated to measure on.

### Sub-questions
1. Area, stations and lines. Evidence needed: counts from N02 under the Tokyo edition's inclusion rules.
2. Kodama, Nozomi or both. Evidence needed: simulated lengths and how often a game leaves Kansai.
3. Game length per goal. Evidence needed: the real engine on the generated network.
4. Pipeline reuse. Evidence needed: region-bound constants and modules.
5. Stop patterns and transfers to review. Evidence needed: row counts, sources.
6. UI and text tied to the Yamanote Line. Evidence needed: a search of `src/` with Issue #239 applied.
7. Size and map speed. Evidence needed: payload sizes, `scripts/perf/measure-map.mjs`.
8. Edition name. Evidence needed: earlier naming decisions; the choice is the user's.

### Critical Path
Sub-question 3: a goal nobody wants to play makes the rest moot.

### Investigation Plan
- Who investigates: Lead directly
- External research: loop-line stop patterns
- Technical analysis: pipeline constants, `editions/`, `goalCopy.ts` on the #239 branch
- Prototype (if applicable): a throwaway generator from N02 plus simulations, kept out of the repository
