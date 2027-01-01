## Feature Brief: Kansai on the same network (#238, v3.0.0)

### Current State
- Architecture: one reviewed override set (`data/overrides/`, 173 services) builds one bundle (`public/data/`, 2,095 stations, 158 lines, 541 KB gzip) that the app and the room server share. Goals (a loop, or covering services) are data on top of it (`src/features/editions/`).
- Relevant files: see `feature-kansai-edition-238-codebase.md`.
- Patterns: a new line is a directory under `data/overrides/services/` plus rows in the shared tables, compared with N02 and an operator page (as in #304); segment ids are permanent record keys.

### Feature Goal
Kansai joins the existing network through the Tokaido Shinkansen, and the player can choose goals there. One network for every goal, so a Yamanote game can also end up in Kansai.

### Scope
- Include (user decisions 2027-01-01):
  - one network instead of a separate edition; it ships together with #261 as v3.0.0, so saves break once;
  - Tokaido Shinkansen as the Kodama only, calling at all 17 stations (user 2027-01-01, no Nozomi);
  - every line that runs through Keihanshin, to its real terminus, with trams, monorails and people movers: about 96 N02 lines and 1,180 stations;
  - goals: covering the Osaka Loop and the Yamanote (headline), one lap of the Osaka Loop, covering the special rapid (Himeji-Maibara);
  - Kansai goals in multiplayer rooms from the first release.
- Exclude: other lines of the six prefectures (Ohmi, Kisei, Bantan, Kitakinki and others), Sanyo and other Shinkansen, operator goals of Kansai (possible later), funiculars without a railway station, seasonal and sightseeing lines (Sagano), private-railway expresses.

### Complexity Classification
- Classification: COMPLEX
- Estimated files: about 60 code, test and document files, plus about 100 new override directories and the generated bundle
- Estimated LOC: 1,500-2,500 excluding data
- Implementation route: lead direct, in dependency order; the review of line tables may run in parallel per operator group
- Extra review: team-execute --review-only on the multiplayer step

### Integration Points
- Pipeline: `ALLOWED_RAILWAY_PREFECTURES`, dataset area and boxes, raw size caps, the window and table of `line_coverage`.
- Goals: loop copy and achievements name the Yamanote; they need the line, direction and place of the goal in play.
- Engine network: `bothDirections` adds the missing inner Yamanote sections when the Yamanote is not the target.
- Map: 「全体」 would show Sendai to Himeji; title loop, camera and basemap labels follow the goal.
- Multiplayer: the room carries a goal; match, race board, result and protocol version follow it.
- Records: coverage totals grow; laps count per loop line.

### Risks
- Longer games: rough data gives 46 / 96 turns (skilled / casual) for the Yamanote against 47 / 89 today, with 5% / 13% of games reaching Kansai. Measure again on reviewed data; ask the user if the median moves by more than 10 percent.
- Download for everybody grows from 541 KB to about 780 KB gzip (cap 921,600 bytes); load time and map smoothness around Osaka are checked on the user's phone after the first step.
- Wrong stop patterns or transfers: operator pages and timetables are the source; differently named transfers get a reviewed table.
- Server: a bigger bundle and network on the Cloudflare Free plan; measure start-up and CPU time on staging.
- v3.0.0 waits for Kansai.

### Success Criteria
- Every N02 station of the chosen area is served or listed with its reason in `n02_left_out.csv`.
- All segment ids that v2.1.0 and #261 publish still exist.
- The three new goals can be started, resumed, cleared, shared and recorded; the Yamanote goal and the nine operator goals still work.
- A room can be played to the end with a Kansai goal, in `tests/e2e-rooms`.
- gzip total stays under 921,600 bytes; phone load time stays within 10 percent of v3.0.0 without Kansai, or the user accepts the measured value.
- Pipeline build is deterministic; typecheck, Vitest, pytest, room server tests and the Playwright matrix pass.
