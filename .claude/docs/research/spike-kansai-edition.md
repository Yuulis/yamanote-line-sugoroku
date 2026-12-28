# Spike Report: Kansai edition (Issue #238)

## Question
Can a Kansai edition (all Kanto lines, the Tokaido Shinkansen and Kansai) be built on the current engine, data pipeline and app, and is it worth playing in the shape Issue #238 describes?

## Verdict: GO
**Confidence**: MEDIUM
**Decisive factor**: engine, size and map carry the network, but the goal has to change: the Osaka Loop alone is short and almost never leaves Kansai, while covering both loops uses the Shinkansen in every game.

User decision (2026-12-28): the headline goal is covering both loops; the Osaka Loop alone must also be selectable. The user suggested covering the JR special rapid as a third goal. The lead's proposals on area (Keihanshin first) and name (「山手線すごろく」 with the subtitle 「関西版」) met no objection.

## Investigation Parameters
- Time budget: 4 hours
- Mode: PROTOTYPE
- Date: 2026-12-28

## Success Criteria Evaluation
| Criterion | Evidence | Met? |
|-----------|----------|------|
| a network generated from N02 for the proposed area runs on the engine | 2,508 and 2,785 stations, several thousand simulated games | YES |
| at least one goal gives a game length between today's Tokyo goals (about 50 to 300 turns for casual play) | Both loops 153, Hankyu 251, Osaka Metro 284; the Osaka Loop alone 27 | YES |
| the bundle stays under the 921,600-byte gzip cap | 587 to 648 KB | YES |
| the map loads about as fast as today | 3.03 s against 3.05 s on the phone profile; real phones and the Osaka view not measured | PARTIAL |

## Sub-question Findings
Details: `spike-kansai-edition-feasibility.md` and `spike-kansai-edition-research.md`.

### Area
- Finding: Keihanshin adds 13 operators, 89 services and 922 stations, JR Central's Shinkansen included.
- Evidence: N02 counts under the Tokyo edition's inclusion rules.
- Assessment: FEASIBLE

### Goal and Shinkansen
- Finding: about 1 to 4% of Osaka Loop games reach Kanto; a two-loop goal reaches it always, at 92 / 153 turns.
- Evidence: real engine, 200 to 1,000 games per setting.
- Assessment: FEASIBLE

### Pipeline and review work
- Finding: the generic build is reusable; the work is the reviewed tables for 89 services and about 1,165 stop rows.
- Evidence: module survey, generated services.
- Assessment: FEASIBLE

### App text
- Finding: Issue #239 already moves most wording behind the goal.
- Evidence: search of `src/` on the #239 branch.
- Assessment: FEASIBLE

## Risks
| Risk | Likelihood | Impact | Mitigation |
|------|-----------|--------|------------|
| Lengths shift once stop patterns and transfers are real | M | M | Simulate again on the reviewed data before fixing goals |
| Wrong stop patterns or transfers | M | M | Operator timetables as the source; review tables as in the Tokyo edition |
| Osaka's overlapping lines draw badly or slowly on phones | M | M | Try a preview on a real phone before writing all tables |
| Yearly N02 or timetable changes double the upkeep | M | L | Update both editions together at a major release |

## Prototype Results
- Tested: generated bundles with four Shinkansen variants and two areas, eight goals, payload sizes, map speed.
- Result: VALIDATED
- Evidence: tables in the feasibility notes.

## Architecture Compatibility
- Assessment: REQUIRES_CHANGES
- Required changes: region constants in the pipeline, the start-station check, loop wording by line name, a second edition entry.

## Alternatives Considered
| Alternative | Pros | Cons | Verdict |
|-------------|------|------|---------|
| Osaka Loop as the only goal | Simple, quick games | Short; Tokyo is never seen | Keep as the short goal |
| Kansai without Kanto | A third of the download | Drops the user's wish to reach Tokyo | Fallback |
| Kodama only or Nozomi only | One service fewer | Fewer reasons to board | Use both |
| Wide area first | More home lines | 14 more services to review | Later |

## Recommendation
GO, starting with Keihanshin and both Shinkansen services. Three goals (skilled / casual median): both loops (92 / 153, headline), the special rapid (35 / 58) and the Osaka Loop (15 to 19 / 27 to 34). Operator goals can follow.

### If GO
- Next step: `/feature` in existing mode, after #239 is released
- Key constraints to carry forward: Kanto segment ids unchanged; a separate data directory and saves; the Tokyo edition untouched
- Risks to monitor: map drawing around Osaka on phones, stop-pattern review

Suggested split:

1. Pipeline: region constants, zone, budget profile, second dataset; Yamanote inner loop
2. Preview with JR West, Osaka Metro and the Shinkansen on a real phone
3. Remaining Keihanshin operators, transfers, labels, colours
4. Engine and wording: start check, loop name, goals, achievements
5. Simulation, E2E, documents, release as a minor version
