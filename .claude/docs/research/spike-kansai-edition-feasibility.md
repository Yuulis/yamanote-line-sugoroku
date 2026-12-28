# Feasibility: Kansai edition (Issue #238)

Prototype: a generator that builds the five data files straight from N02, joined to the shipped Kanto bundle. It is rough: through running, transfers and rapid stops are approximations, so lengths are a guide. Simulations use the real engine with `tokyo-suburban-items-4` and the policies of `tests/simulation/item-engine` ("skilled" = greedy, "casual" = random). The prototype is not in the repository.

## Game length

| Goal, start | Skilled median / 90% | Casual median / 90% | Games |
|---|---|---|---|
| Tokyo today: Yamanote loop | 47 / 101 | 89 / 198 | 1,000 each |
| Osaka Loop, Osaka (Kodama + Nozomi) | 15 / 46 | 27 / 101 | 1,000 / 600 |
| Same with the Yamatoji and Kansai Airport rapids | 19 / 51 | 34 / 92 | 500 each |
| JR special rapid (Himeji to Maibara, 23 stops), every section | 35 / 80 | 58 / 122 | 200 each |
| Midosuji Line, every section | 29 / 64 | 45 / 97 | 300 each |
| **Osaka Loop and Yamanote, every section of both** | **92 / 148** | **153 / 254** | 200 each |
| Hankyu, every section | 157 / 241 | 251 / 356 | 150 each |
| Osaka Metro, every section | 176 / 250 | 284 / 408 | 120 each |

- The Osaka Loop alone is about a third of the Yamanote's length: 19 sections instead of 30, and seven of its stations have no other line, so players stay on it. The issue's estimate (56 / 188) copied the Kanto network and did not show this.
- The last five rows use the coverage goals of Issue #239, where either direction counts and no return is needed.

Adding Kansai's trams, monorails and people movers (Hankai, Keifuku, Eizan, Osaka Monorail, Kobe New Transit, Nanko Port Town Line) changes neither length: Osaka Loop 19 / 34, both loops 93 / 154.

## Shinkansen

Share of Osaka Loop games that reach a Kanto line (skilled / casual):

| Service | Boarded it | Reached Kanto |
|---|---|---|
| Kodama, 17 stops | 1.6% / 5.2% | 0.2% / 1.0% |
| Nozomi, 6 stops | 1.5% / 5.2% | 1.0% / 3.0% |
| Both | 3.9% / 8.0% | 1.5% / 4.2% |

Length does not change with the choice. With a loop goal, almost nobody sees Tokyo; the two-loop goal needs both regions in every game and takes the same time with the Nozomi alone or with both services (91 or 92 skilled, 152 or 153 casual).

## Data size and map

| Bundle | Stations | gzip (without the manifest) |
|---|---|---|
| Today | 1,586 | 401 KB |
| + Shinkansen + Keihanshin | 2,508 | 587 to 593 KB |
| + JR main line to Himeji and Maibara | 2,535 | 603 KB |
| + trams, monorails and people movers as well | 2,644 | 618 KB |
| + Shinkansen + wide, without trams and monorails | 2,785 | 648 KB |
| Keihanshin + Shinkansen without Kanto | 927 | 184 to 191 KB |

All fit the 921,600-byte cap; the raw caps of the `capital-region` profile do not, as the issue already decided to drop them.

`measure-map.mjs`, 3 runs, wide bundle against today's: map load 3.03 s against 3.05 s on the throttled phone profile, 0.54 s against 0.47 s on desktop; panning at similar frame rates. Main-thread work for spreading overlapping lines rose from a median of 304 to 501 ms on the phone profile (noisy: 106 to 1,216 ms today), and the script's own gate fails for both. Not covered: the camera stayed on Tokyo, so the dense Osaka view was not panned, and no real phone was used.

## Pipeline

- Reusable (about 6,900 lines): `build`, `validate`, routing, export, overrides. They read one override directory and write one output directory, so a second dataset needs no redesign.
- Not reusable (about 10,800 lines): `stage_suburban_*` and `product_suburban*`, one-off assembly for the Tokyo edition.
- Region constants to generalise: `ALLOWED_RAILWAY_PREFECTURES`, the metric CRS (zone IX overstates distances at Osaka by 0.18%, which is within tolerance but should be checked), the budget profile, `STAGE_TARGET_SERVICE_ID`.
- The inner loop of the Yamanote must be added, and Kanto segment ids must stay identical so that coverage records carry over (Issue #236).

## Engine and app

- `validateConfig` rejects a start station where another service ends. Osaka is such a station once it is joined with Umeda, so the Osaka Loop goal needs that check relaxed or another start (Shin-Imamiya works unchanged, 14 / 24 turns). Coverage goals have no such limit.
- With Issue #239 merged, goal wording lives in `goalCopy.ts`, but its loop wording is written for the Yamanote (about 16 strings), as are three item descriptions, six achievements, the share hashtag and `index.html`. The loop's line name has to become a parameter, as `LOOP_NAME` already begins to.
- Line badges, colours, operator names and achievements for Kansai are new content. The rule on official line symbols (`official-line-symbols-usage.md`) applies to the new operators too.
