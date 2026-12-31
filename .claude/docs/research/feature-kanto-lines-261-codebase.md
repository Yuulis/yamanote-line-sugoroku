# Codebase scan: #261

## Engine
- `ServicePattern.stationIds` is unique and linear or circular; `nextStationId` looks a station up by `indexOf` (`engine/network.ts`). Tochomae appears twice on a through Oedo train, so movement must walk a course by index; a lookup by station would ride the loop again.
- Position is `(currentStationId, currentServiceId, direction)`; between moves this is only a boarding, so a course id in `direction` is enough and no stop index has to be saved.
- Mid-move walkers to change: `movement.advance`, `itemMovement.rapidHopBudget` / `oversleepHopBudget`, `clearResult.ts`, `itemSession.ts:63`, `mapGuidance.ts:65-77`, `routeRail.ts`, `GamePanel.tsx:301`.
- Exactly-two-directions assumptions: `landing.directionWeights`, `itemTurnPreparation` (direction ticket needs `length === 2`), `ItemUseDialog.tsx`, `LotteryReveal.tsx`, `saveSchema.ts` (`oneOf(1, -1)`), `gameProtocol.ts:119`, `turnResultCard.ts:257`, `presentation.ts:30`.
- `validateConfig` rejects a linear service that ends at the start station; Yurikamome ends at Shimbashi.
- `networkFromData.ts` ties each geometry feature to one station list of its owner; it must accept any course pair.

## Records and goals
- `coverageId` uses the segment id, so component prefixes (`toei-oedo-loop:...`) must stay.
- `achievements.ts` matches `東京都交通局` by operator; `operatorGoals.ts` lists services by id.

## Pipeline
- `export.py` and `validate.py` assume one published service per override service and unique stops.
- `dataset.json` limits prefectures and bounding boxes; Miyagi and Niigata and a northern bound near 38.4 are missing.
- The S2-S5 staging trees and `product_suburban*` pin the shipped catalogue; new lines are added to `data/overrides` directly, not through staging.
- UI name of `jr-chuo-takao-fujino` still says 高尾–藤野 although the service runs to 塩尻; the merge replaces it.

## Measured on N02 2025
- Missing stops: Joban 21 to Sendai, Joetsu 21 to Nagaoka, Suigun 21 to Koriyama, Koumi 26, Oito 4, Gotemba 17.
- Cable cars: Gora 65 m, Kiyotaki to Takaosanguchi 348 m, others 2.0 / 6.1 / 11.3 km from rail.
