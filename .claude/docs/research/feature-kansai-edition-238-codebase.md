# Codebase scan: Kansai on the same network (#238)

Scanned 2027-01-01 on `feature/261-finish` (88451a4).

## Pipeline
- `config.py`: `ALLOWED_RAILWAY_PREFECTURES` (13 prefectures) is checked in `registry.py` and `override_parsing.py`. `METRIC_CRS` is zone IX; at Osaka it overstates lengths by about 0.19%, inside the length tolerances, so one CRS stays.
- `data/overrides/dataset.json`: `areaPrefectures`, `outputBbox` (137.7-141.2 E) and `candidateSearchBbox` must reach Himeji.
- `budgets.py`, profile `capital-region`: raw caps 1.75 MiB GeoJSON and 3.5 MiB total, nearly used up; gzip cap 921,600 of which 540,709 are used. The user approved dropping the raw caps (2026-12-26).
- `line_coverage.py`: one window for the seven Kanto prefectures; needs a second one for Keihanshin.
- `branched_services.json` joins parts into one line with courses; useful for Keihan, Kintetsu, Nankai, Hanshin and Kobe Kosoku through trains.
- Pattern to follow: PR #304 (34 lines): `services/<id>/{stops,scope,line_mapping}.csv`, `services.json`, `stations.csv`, `ui-presentation.json`, `expected-catalog.json`, badges in `lineBadge.ts`.

## Goals
- `editions/registry.ts` lists the goals of the one edition; `goalIds.ts` maps a goal to its records id. The id `tokyo-suburban` is part of save and record keys and must stay.
- `isLoopRecordsId` and `achievements.ts` (`onLap`, `clears`) take every non-coverage goal for a Yamanote lap: an Osaka Loop goal would count as one.
- `goalCopy.ts` `loopGoalCopy`: about 16 strings say 山手線 and one says 外回り; `itemPresentation.ts` has three descriptions, `progressMilestones.ts` assumes 30 sections, `clearResult.ts` and `targetProximity.ts` use the loop copy.
- `networkFromData` passes `bothDirections` for coverage goals only. The bundle holds the Yamanote one way, so an Osaka Loop goal fails `validateConfig` unless the option is also set there.
- `validateConfig` no longer rejects a start where other lines end (#301); Osaka works as start and goal.
- Goal names for coverage come from operators (`coverageGoalName`); covering two loops or one service needs its own name.

## Map and screens
- `mapConfig.ts`: `MAP_CENTER` and `MAP_MIN_ZOOM` 6; `RailwayMap` fits the goal's lines on entry, `MapOverviewControls` offers 全体, the goal and 現在地. The title map draws `loopServiceId(edition)`.
- Coverage screen lists operators in one column: 46 today, about 62 afterwards.
- 「東京近郊版」 is in `registry.ts`, `index.html`, `brand/build_brand.py` and the manifest text.

## Multiplayer
- `server/src/match.ts`, `versions.ts`, `serverGame.ts` and `useRoom.ts` all use `ITEM_GAME_CONFIG` directly; `coveredSections` counts loop sections only.
- `RoomView` has no goal; `PROTOCOL_VERSION` guards changes. `raceResult.ts`, `RoomScreen.tsx`, `standings.ts` and `rulesGuide.ts` name the Yamanote.
- The server imports the same `public/data` files, so one network needs no second bundle.

## Tests affected by a data change
Seeds in `tests/e2e/fixtures/seeds.ts`, pinned saves, counts in `product-data`, `coverage`, `operator-goals` and `multiplayer-room` tests (list in the memory of #261; do it once per PR).
