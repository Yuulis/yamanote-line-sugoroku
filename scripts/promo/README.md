# Announcement video and still images

Rebuilds the v2 trailer and the four still images from the app on this branch.
Run it again after any visible change. The storyboard and the texts are
described in `docs/manual/public-launch/announcement-v2.md` (Japanese). The
scripts of the v1 video are in the `v1.1.1` tag: its game replays only there.

Needs Playwright's Chromium, ffmpeg and internet access (map tiles from
OpenFreeMap). The fonts are licensed under the SIL Open Font License 1.1 and are
not committed; download them once, from the commit `brand/README.md` pins:

```bash
FONT_DIR="$HOME/.cache/sugoroku-promo-fonts" && mkdir -p "$FONT_DIR"
BASE=https://raw.githubusercontent.com/google/fonts/92503f07b74eab956c1abf4956fbf46170716caa/ofl
curl -fsSL -o "$FONT_DIR/NotoSansJP.ttf" "$BASE/notosansjp/NotoSansJP%5Bwght%5D.ttf"
curl -fsSL -o "$FONT_DIR/ZenMaruGothic-Bold.ttf" "$BASE/zenmarugothic/ZenMaruGothic-Bold.ttf"

node scripts/promo/capture.mjs --fonts "$FONT_DIR"   # several minutes
node scripts/promo/compose.mjs --fonts "$FONT_DIR"   # the two videos
node scripts/promo/stills.mjs --fonts "$FONT_DIR"    # the four images
```

Output (not tracked) under `.claude/logs/promo-v2/`: `desktop.mp4`, `phone.mp4`,
`stills/` and the raw frames.

- Quick draft: pass `--fps 4` to `capture.mjs` and `compose.mjs`. One format or
  scene: `--formats desktop --scenes local,goals`. The images only need
  `--formats desktop --scenes maps`.
- Caption texts are in `compose.mjs`, the announced date is `RELEASE_LABEL` in
  `layout.mjs`; changing them needs no new capture.
- The games are fixed seeds of `tokyo-suburban-items-4` and
  `tokyo-operators-1` (`GAMES` in `capture.mjs`). A change to the rules or the
  railway data changes their course: `capture.mjs` then fails or shows other
  stations, and the captions need other games.

## 「みんなで遊ぶ」

The still images of the game for 2 to 4 players (texts:
`docs/manual/public-launch/announcement-play-together.md`). Same needs and fonts:

```bash
node scripts/promo/race-capture.mjs --fonts "$FONT_DIR"   # about 2 minutes
node scripts/promo/race-stills.mjs --fonts "$FONT_DIR"
```

Output (not tracked): `.claude/logs/promo-race/stills/`. No room server is
needed: its rules run inside the script (`TestRoom` of the E2E tests). The game
is the fixed `SEED` in `race-capture.mjs`; after a change to the rules or the
railway data, choose a seed and a turn with the four pieces apart again. The
date is `RELEASE_LABELS` in `race-stills.mjs`.
