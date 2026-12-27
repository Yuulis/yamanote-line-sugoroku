# Announcement video

Rebuilds the announcement video from the current app. Run it again after any
visible change. The storyboard and the texts are described in
`docs/manual/public-launch/announcement.md` (Japanese).

Needs Playwright's Chromium, ffmpeg and internet access (map tiles from
OpenFreeMap). The fonts are licensed under the SIL Open Font License 1.1 and are
not committed; download them once, from the commit `brand/README.md` pins:

```bash
FONT_DIR="$HOME/.cache/sugoroku-promo-fonts" && mkdir -p "$FONT_DIR"
BASE=https://raw.githubusercontent.com/google/fonts/92503f07b74eab956c1abf4956fbf46170716caa/ofl
curl -fsSL -o "$FONT_DIR/NotoSansJP.ttf" "$BASE/notosansjp/NotoSansJP%5Bwght%5D.ttf"
curl -fsSL -o "$FONT_DIR/ZenMaruGothic-Bold.ttf" "$BASE/zenmarugothic/ZenMaruGothic-Bold.ttf"

node scripts/promo/capture.mjs --fonts "$FONT_DIR"   # a few minutes
node scripts/promo/compose.mjs --fonts "$FONT_DIR"
```

Output (not tracked) under `.claude/logs/promo/`: `desktop.mp4`, `phone.mp4`,
`stills/` and the raw frames.

- Quick draft: pass `--fps 4` to both scripts. One format or scene:
  `--formats desktop --scenes title,clear`.
- Caption texts are in `compose.mjs`; changing them needs no new capture.
- The seed below replays the filmed game only under `tokyo-suburban-items-3`
  (v1.x). Record from the `v1.1.0` tag, or search a new seed for later rules.
- The game is seed `...263228`; the only item played is the deadhead train on
  turn 10. A change to the rules or the railway data changes its course:
  `capture.mjs` then fails or shows other stations, and the captions need
  another game.
