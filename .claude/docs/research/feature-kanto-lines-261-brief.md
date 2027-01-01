## Feature Brief: Kanto lines, true termini and branched lines (#261, v3.0.0)

### Current State
- Architecture: the Python pipeline builds `public/data/` from reviewed `data/overrides/`; the TypeScript engine plays on linear or circular services. A service is one station list, so every branch line is a separate service (135 services, 134 UI line groups, 1,586 stations).
- Relevant files: `src/features/game/engine/{network,movement,landing,itemMovement,itemOptions,goal,config,save,saveSchema}.ts`, `src/types/network.ts`, `src/data/guards.ts`, `scripts/data_pipeline/{export,validate,rules,override_*}.py`, `data/overrides/`, `src/features/{records,editions}/`, `server/src/`.
- Patterns: reviewed overrides pinned by `expected-catalog.json`; segment ids `<service>:<from>:<to>` are permanent record keys; save and protocol changes carry a version bump.

### Feature Goal
Every railway line of the seven Kanto prefectures that connects to the network is playable to its real terminus, and lines that share a name are one line with through trains.

### Scope
- Include (user decisions 2026-12-31):
  - the 33 services of Issue #261, plus JR Central's Gotemba Line (Kozu-Numazu), the Hakone cable car (Gora-Sounzan) and the Takao cable car (Kiyotaki-Takaosan, Kiyotaki merged with Takaosanguchi as a walking transfer);
  - Yagan Railway to Aizukogen-Ozeguchi instead of the truncation at Ojika-Kogen;
  - operational termini: Joban to Sendai, Joetsu to Nagaoka, Suigun to Koriyama, Kashima to Kashima-Soccer-Stadium, Koumi to Komoro, Oito to Minami-Otari (JR East end);
  - ten merges: Oedo, Musashino (Takaya, Futamata), Tsurumi (Umi-Shibaura, Okawa), Nambu (Hama-Kawasaki), Marunouchi (Honancho), Narita (Abiko, Airport), Chuo Main (Tatsuno), Suigun (Hitachi-Ota), Tobu Koizumi, Tobu Isesaki (Oshiage-Hikifune);
  - a merged line holds one lottery slot; the landing draws the next stop (closer to farther 3:2) and then the destination evenly, every turn; a change of destination is not a transfer;
  - with all 30 loop sections done, reaching a line that ends at Shimbashi clears the game even with pips left (decided 2026-12-28).
- Exclude: Shinkansen (Kansai edition #238), Disney Resort Line, Kururi Line beyond Kururi (closes 2027-04-01), Mitake, Oyama and Tsukuba cable cars (no rail connection), Gala-Yuzawa and Kairakuen (seasonal). Utsunomiya Line stays at Kuroiso, its operational end inside Tochigi. Kawagoe Line west of Kawagoe stays separate from the Saikyo Line.

### Complexity Classification
- Classification: COMPLEX
- Estimated files: about 60 code and test files, plus about 40 new override directories and the generated bundle
- Estimated LOC: 2,000-3,500 excluding data
- Implementation route: lead direct, in dependency order
- Extra review: team-execute --review-only on the engine step

### Integration Points
- Engine: `direction` becomes the id of a course (a directed stop list); +1 and -1 stay forward and backward of an unbranched service.
- Pipeline: component services stay linear; a reviewed grouping file publishes them as one service with courses. Segment and geometry ids do not change, so ridden sections stay in the records.
- Records and goals: Toei goal and achievement are bound to the subway services, not to the operator name, because Toden Arakawa and Nippori-Toneri share the operator.
- Multiplayer: `PROTOCOL_VERSION`, ruleset and data version change together; app and room server deploy together.

### Risks
- Longer games from the long extensions: re-measure each goal with 1,000 games; report before release if the loop median moves by more than 10 percent.
- Raw size caps (GeoJSON 1.5 MiB, total 3 MiB) are likely exceeded; gzip stays near 0.55 MB of 0.92 MB. Raise only the raw caps, with measured values.
- Wrong transfers: every shared station is checked against official guidance and recorded in the overrides.
- v2.1.0 ships on 2027-01-01 from `develop`: nothing of this work merges into `develop` before that release.
- Saves cannot be resumed after the update: major version, announced in advance.

### Success Criteria
- Every N02 line of the seven prefectures is in the bundle or on the Exclude list, checked by a script against N02.
- No service endpoint is an `area-boundary` except a reviewed one.
- A ride from Hikarigaoka passes Tochomae and one from Fuchu-Hommachi passes Nishi-Funabashi without stopping.
- Each of the ten groups has one lottery slot, one badge and one line in the records; sections ridden before v3.0.0 still count.
- Pipeline build is deterministic and validated; typecheck, Vitest, pytest, room server tests and the Playwright matrix pass.
