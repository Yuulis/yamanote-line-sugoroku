#!/usr/bin/env node
// Cuts the scenes recorded by capture.mjs into the announcement video.
//
//   node scripts/promo/compose.mjs --fonts <dir> [--formats desktop,phone] [--fps 30]
//
// Adds the caption band and the closing cards, then encodes H.264 without sound.
// Needs ffmpeg. Output: .claude/logs/promo/<format>.mp4

import { execFile } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs, promisify } from "node:util";
import { chromium } from "@playwright/test";

const run = promisify(execFile);
const ROOT = resolve(import.meta.dirname, "../..");
const OUT_DIR = join(ROOT, ".claude/logs/promo");
const VIDEO_FPS = 30;
const ROUTE_CARD_SECONDS = 2.4;
const END_CARD_SECONDS = 3;

const FORMATS = {
  desktop: { width: 1920, height: 1080, band: 150, captionPx: 68, stacked: false },
  phone: { width: 1080, height: 1920, band: 300, captionPx: 84, stacked: true },
};

/** `from` is a cue saved by capture.mjs (default: the start of the scene); a caption lasts until the next one. */
const CAPTIONS = [
  { scene: "title", text: ["山手線を1周するだけ", "のはずが……"] },
  { scene: "start", text: ["サイコロを振って", "電車で進む"] },
  { scene: "start", from: "lottery", text: ["次に乗る路線は", "抽選しだい"] },
  { scene: "oversleep", text: ["次は……"] },
  { scene: "oversleep", from: "ride", text: ["寝過ごした！"], alarm: true },
  { scene: "oversleep", from: "arrival", text: ["3ターン目で宇都宮"], alarm: true },
  { scene: "branch", text: ["気づけば日光"] },
  { scene: "item", text: ["でもアイテムを", "拾えば……"] },
  { scene: "item", from: "pickup", text: ["回送列車を", "使うと……"] },
  { scene: "item", from: "use", text: ["山手線まで", "ひとっ飛び！"] },
  { scene: "clear", text: ["あとは新橋に", "着けば……"] },
  { scene: "clear", from: "clear", text: ["47ターンで", "山手線を1周！"] },
  { scene: "route", text: ["寄り道した軌跡は", "画像で残せます"] },
];
const SCENES = ["title", "start", "oversleep", "branch", "item", "clear"];

/** Frames kept as screenshots: seconds after a cue. */
const STILLS = {
  desktop: [["title", null, 0.5], ["start", "lottery", 1.6], ["oversleep", "arrival", 1.2], ["item", "pickup", 2.2], ["clear", "clear", 1.8]],
  phone: [["oversleep", "ride", 1], ["clear", "clear", 1.8]],
};

const { values: args } = parseArgs({
  options: {
    fonts: { type: "string" },
    formats: { type: "string", default: Object.keys(FORMATS).join(",") },
    fps: { type: "string", default: String(VIDEO_FPS) },
  },
});

const dataUrl = (path, type) => `data:${type};base64,${readFileSync(path).toString("base64")}`;

function pageHtml(width, height, body) {
  return `<style>
    @font-face { font-family: Zen; font-weight: 700; src: url(${dataUrl(join(args.fonts, "ZenMaruGothic-Bold.ttf"), "font/ttf")}); }
    * { box-sizing: border-box; margin: 0; }
    body { width: ${width}px; height: ${height}px; font: 700 40px/1.3 Zen; color: #263238; background: #faf7ef; overflow: hidden; }
    main { width: 100%; height: 100%; display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center; }
  </style><main>${body}</main>`;
}

function captionHtml(format, { text, alarm }) {
  const color = alarm ? "#d9502f" : "#263238";
  return pageHtml(format.width, format.band,
    `<p style="width:100%;height:100%;display:grid;place-content:center;background:${color};color:#fff;font-size:${format.captionPx}px">${text.join(format.stacked ? "<br>" : "")}</p>`);
}

function routeHtml(format, image) {
  return pageHtml(format.width, format.height - format.band, `<img src="${dataUrl(image, "image/png")}" style="width:100%;height:100%;object-fit:contain">`);
}

function endHtml(format) {
  const small = format.width < format.height;
  return pageHtml(format.width, format.height, `
    <img src="${dataUrl(join(ROOT, "public/logo.png"), "image/png")}" style="width:${small ? 960 : 1100}px">
    <p style="margin-top:${small ? 90 : 40}px;font-size:${small ? 62 : 58}px">スマホでもPCでも${small ? "<br>" : ""}無料で遊べます</p>
    <p style="margin-top:${small ? 70 : 44}px;padding:.35em .9em;border-radius:99px;background:#d9502f;color:#fff;font-size:${small ? 44 : 52}px">yamanote-line-sugoroku.vercel.app</p>
    <p style="margin-top:${small ? 150 : 70}px;font-size:${small ? 25 : 24}px;line-height:1.7;color:#5b666b">地図：OpenFreeMap © OpenMapTiles © OpenStreetMap contributors<br>
      鉄道データ：「国土数値情報（鉄道データ）」（国土交通省）を加工して作成<br>個人が作った非公式のゲームです</p>`);
}

async function draw(browser, width, height, html, path) {
  const page = await browser.newPage({ viewport: { width, height } });
  await page.setContent(html);
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path });
  await page.close();
  return path;
}

async function compose(browser, name) {
  const format = FORMATS[name];
  const cardDir = join(OUT_DIR, "cards", name);
  mkdirSync(cardDir, { recursive: true });
  const raw = (scene) => join(OUT_DIR, "raw", name, scene);
  const stageHeight = format.height - format.band;
  const inputs = [];
  const starts = {};
  let total = 0;
  for (const scene of SCENES) {
    const { seconds, cues } = JSON.parse(readFileSync(join(raw(scene), "cues.json"), "utf8"));
    starts[scene] = { at: total, cues };
    total += seconds;
    inputs.push("-framerate", args.fps, "-i", join(raw(scene), "%05d.jpg"));
  }
  starts.route = { at: total, cues: {} };
  const route = await draw(browser, format.width, stageHeight, routeHtml(format, join(raw("clear"), "route.png")), join(cardDir, "route.png"));
  inputs.push("-loop", "1", "-framerate", String(VIDEO_FPS), "-t", String(ROUTE_CARD_SECONDS), "-i", route);
  total += ROUTE_CARD_SECONDS;
  const bandEnd = total;
  const end = await draw(browser, format.width, format.height, endHtml(format), join(cardDir, "end.png"));
  inputs.push("-loop", "1", "-framerate", String(VIDEO_FPS), "-t", String(END_CARD_SECONDS), "-i", end);

  const stillDir = join(OUT_DIR, "stills");
  mkdirSync(stillDir, { recursive: true });
  for (const [scene, cue, offset] of STILLS[name]) {
    const frame = Math.round(((cue ? starts[scene].cues[cue] : 0) + offset) * Number(args.fps));
    copyFileSync(join(raw(scene), `${String(frame).padStart(5, "0")}.jpg`), join(stillDir, `${name}-${scene}.jpg`));
  }
  copyFileSync(join(raw("clear"), "route.png"), join(stillDir, `${name}-route.png`));

  const times = CAPTIONS.map(({ scene, from }) => {
    const cue = from === undefined ? 0 : starts[scene].cues[from];
    if (cue === undefined) throw new Error(`${name}/${scene}: no cue "${from}"`);
    return starts[scene].at + cue;
  });
  const clips = [...SCENES, "route"].map((_, index) =>
    `[${index}:v]fps=${VIDEO_FPS},scale=${format.width}:${stageHeight},pad=${format.width}:${format.height}:0:${format.band},setsar=1,format=yuv444p[c${index}]`);
  const endIndex = SCENES.length + 1;
  const filters = [...clips, `[${endIndex}:v]fps=${VIDEO_FPS},setsar=1,format=yuv444p[c${endIndex}]`,
    `${[...clips, null].map((_, index) => `[c${index}]`).join("")}concat=n=${endIndex + 1}:v=1[v0]`];
  for (const [index, caption] of CAPTIONS.entries()) {
    const image = await draw(browser, format.width, format.band, captionHtml(format, caption), join(cardDir, `caption-${index}.png`));
    inputs.push("-i", image);
    const until = times[index + 1] ?? bandEnd;
    filters.push(`[v${index}][${endIndex + 1 + index}:v]overlay=0:0:enable='gte(t,${times[index].toFixed(3)})*lt(t,${until.toFixed(3)})'[v${index + 1}]`);
  }
  const output = join(OUT_DIR, `${name}.mp4`);
  await run("ffmpeg", ["-v", "error", "-y", ...inputs, "-filter_complex", filters.join(";"), "-map", `[v${CAPTIONS.length}]`,
    "-c:v", "libx264", "-preset", "medium", "-crf", "18", "-pix_fmt", "yuv420p", "-movflags", "+faststart", output]);
  console.log(`${output}: ${(total + END_CARD_SECONDS).toFixed(1)} s`);
}

if (!args.fonts || !existsSync(join(args.fonts, "ZenMaruGothic-Bold.ttf"))) throw new Error("--fonts <dir> with ZenMaruGothic-Bold.ttf is required (see scripts/promo/README.md)");
const browser = await chromium.launch();
await Promise.all(args.formats.split(",").map((name) => compose(browser, name)));
await browser.close();
