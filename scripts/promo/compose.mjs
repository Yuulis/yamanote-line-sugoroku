#!/usr/bin/env node
// Cuts the scenes recorded by capture.mjs into the v2 trailer.
//
//   node scripts/promo/compose.mjs --fonts <dir> [--formats desktop,phone] [--fps 30]
//
// Adds the caption band and the cards, then encodes H.264 without sound.
// Needs ffmpeg. Output: .claude/logs/promo-v2/<format>.mp4

import { execFile } from "node:child_process";
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs, promisify } from "node:util";
import { chromium } from "@playwright/test";
import { credits, draw, itemIcons, loadModule, logo, NEW_ITEMS, numberBadge, OUT_DIR, pageHtml, pill, RELEASE_LABEL, requireFont, SITE, TOPICS } from "./layout.mjs";

const run = promisify(execFile);
const VIDEO_FPS = 30;

const FORMATS = {
  desktop: { width: 1920, height: 1080, band: 150, captionPx: 68, stacked: false },
  phone: { width: 1080, height: 1920, band: 300, captionPx: 84, stacked: true },
};

const TOPIC_SECONDS = 1.8;
const TICKET_SECONDS = 1.4;
const topic = (name) => ({ card: `topic-${name}`, seconds: TOPIC_SECONDS, html: (format) => topicHtml(format, TOPICS[name]) });
const ticket = (kind) => ({ card: `ticket-${kind}`, seconds: TICKET_SECONDS, html: (format) => ticketHtml(format, kind) });

/** A scene of capture.mjs, or a still card with its length in seconds. A heading alone opens every topic and every new ticket. */
const TIMELINE = [
  { card: "opening", seconds: 1.8, html: openingHtml },
  topic("pickup"), { scene: "pickup" },
  topic("tickets"),
  ticket("reroll"), { scene: "reroll" },
  ticket("transfer-guide"), { scene: "guide" },
  ticket("local"), { scene: "local" },
  topic("goals"), { scene: "goals" }, { scene: "metro" }, { scene: "sotetsu" },
  { card: "notice", seconds: TOPIC_SECONDS, html: noticeHtml },
  { card: "saves", seconds: 3, html: savesHtml },
  { card: "end", seconds: 3, html: endHtml },
];

/** `from` is a cue saved by capture.mjs (default: the start of the scene); a caption lasts until the next one or the scene's end. */
const CAPTIONS = [
  { scene: "pickup", text: ["拾う確率が", "30%から60%に"] },
  { scene: "reroll", text: ["出目が1でも……"] },
  { scene: "reroll", from: "again", text: ["振り直し券で", "もう一回！"] },
  { scene: "guide", text: ["乗換案内を", "使うと……"] },
  { scene: "guide", from: "change", text: ["東京駅から", "確実に山手線へ！"] },
  { scene: "local", text: ["あと1駅なら", "各停券で……"] },
  { scene: "local", from: "clear", text: ["ぴったり", "新橋に到着！"] },
  { scene: "goals", text: ["好きな鉄道会社を", "目標に選べます"], accent: true },
  { scene: "metro", text: ["東京メトロは", "全176区間"], accent: true },
  { scene: "sotetsu", text: ["残り2区間に", "乗れば……"], accent: true },
  { scene: "sotetsu", from: "clear", text: ["相鉄の全線を踏破！"], accent: true },
];

const { values: args } = parseArgs({
  options: {
    fonts: { type: "string" },
    formats: { type: "string", default: Object.keys(FORMATS).join(",") },
    fps: { type: "string", default: String(VIDEO_FPS) },
  },
});

const isTall = (format) => format.width < format.height;

function captionHtml(format, { text, accent }) {
  return `<p style="width:100%;height:100%;display:grid;place-content:center;background:${accent ? "#d9502f" : "#263238"};color:#fff;font-size:${format.captionPx}px">${text.join(format.stacked ? "<br>" : "")}</p>`;
}

function openingHtml(format) {
  const tall = isTall(format);
  return `${logo(tall ? 960 : 1100)}
    <p style="margin-top:${tall ? 60 : 10}px;font-size:${tall ? 300 : 260}px;line-height:1.1;color:#d9502f">v2</p>
    <div style="margin-top:${tall ? 50 : 20}px">${pill(RELEASE_LABEL, tall ? 76 : 64, "#263238")}</div>`;
}

function topicHtml(format, { number, text }) {
  const tall = isTall(format);
  return `${numberBadge(number, tall ? 260 : 220)}
    <p style="margin-top:${tall ? 80 : 50}px;font-size:${tall ? 116 : 112}px">${text.join(tall ? "<br>" : "")}</p>`;
}

function ticketHtml(format, kind) {
  const tall = isTall(format);
  return `<div style="width:100%;height:100%;display:grid;place-content:center;justify-items:center;background:#dcefcb">${icon(kind, tall ? 380 : 320)}
    <p style="margin-top:${tall ? 60 : 40}px;font-size:${tall ? 130 : 124}px">${ITEM_DESCRIPTIONS[kind].name}</p>
    <p style="margin-top:${tall ? 30 : 16}px;font-size:${tall ? 56 : 48}px;color:#2f8f3a">新しい券 ${NEW_ITEMS.indexOf(kind) + 1}/${NEW_ITEMS.length}</p></div>`;
}

function noticeHtml(format) {
  return `<p style="font-size:${isTall(format) ? 116 : 124}px">公開前の${isTall(format) ? "<br>" : ""}お知らせ</p>`;
}

function savesHtml(format) {
  const tall = isTall(format);
  const lineBreak = tall ? "<br>" : "";
  return `<p style="font-size:${tall ? 76 : 80}px">いま遊んでいるゲームは${lineBreak}v2に引き継げません</p>
    <p style="margin-top:${tall ? 80 : 50}px;font-size:${tall ? 88 : 96}px;color:#d9502f">公開までに${lineBreak}新橋へ戻ろう！</p>
    <p style="margin-top:${tall ? 80 : 50}px;font-size:${tall ? 54 : 52}px;color:#5b666b">制覇率と実績は引き継がれます</p>`;
}

function endHtml(format) {
  const tall = isTall(format);
  return `${logo(tall ? 960 : 1000)}
    <p style="margin-top:${tall ? 70 : 24}px;font-size:${tall ? 100 : 92}px"><span style="color:#d9502f">v2</span> ${RELEASE_LABEL}</p>
    <p style="margin-top:${tall ? 60 : 24}px;font-size:${tall ? 54 : 48}px">スマホでもPCでも${tall ? "<br>" : ""}無料で遊べます</p>
    <div style="margin:${tall ? "70px 0 150px" : "34px 0 50px"}">${pill(SITE, tall ? 44 : 48)}</div>${credits(tall ? 25 : 24)}`;
}

async function compose(browser, name) {
  const format = FORMATS[name];
  const cardDir = join(OUT_DIR, "cards", name);
  mkdirSync(cardDir, { recursive: true });
  const drawCard = (height, body, file) =>
    draw(browser, format.width, height, pageHtml(args.fonts, format.width, height, body), join(cardDir, `${file}.png`));
  const raw = (scene) => join(OUT_DIR, "raw", name, scene);
  const inputs = [];
  const filters = [];
  const scenes = {};
  let total = 0;
  for (const [index, { scene, card, seconds, html }] of TIMELINE.entries()) {
    if (card) {
      const image = await drawCard(format.height, html(format), card);
      inputs.push("-loop", "1", "-framerate", String(VIDEO_FPS), "-t", String(seconds), "-i", image);
      filters.push(`[${index}:v]fps=${VIDEO_FPS},setsar=1,format=yuv444p[c${index}]`);
      total += seconds;
      continue;
    }
    const recorded = JSON.parse(readFileSync(join(raw(scene), "cues.json"), "utf8"));
    scenes[scene] = { at: total, end: total + recorded.seconds, cues: recorded.cues };
    total += recorded.seconds;
    inputs.push("-framerate", args.fps, "-i", join(raw(scene), "%05d.jpg"));
    filters.push(`[${index}:v]fps=${VIDEO_FPS},scale=${format.width}:${format.height - format.band},pad=${format.width}:${format.height}:0:${format.band},setsar=1,format=yuv444p[c${index}]`);
  }
  filters.push(`${TIMELINE.map((_, index) => `[c${index}]`).join("")}concat=n=${TIMELINE.length}:v=1[v0]`);

  const startOf = ({ scene, from }) => {
    const cue = from === undefined ? 0 : scenes[scene].cues[from];
    if (cue === undefined) throw new Error(`${name}/${scene}: no cue "${from}"`);
    return scenes[scene].at + cue;
  };
  for (const [index, caption] of CAPTIONS.entries()) {
    const next = CAPTIONS[index + 1];
    const until = next?.scene === caption.scene ? startOf(next) : scenes[caption.scene].end;
    inputs.push("-i", await drawCard(format.band, captionHtml(format, caption), `caption-${index}`));
    filters.push(`[v${index}][${TIMELINE.length + index}:v]overlay=0:0:enable='gte(t,${startOf(caption).toFixed(3)})*lt(t,${until.toFixed(3)})'[v${index + 1}]`);
  }
  const output = join(OUT_DIR, `${name}.mp4`);
  await run("ffmpeg", ["-v", "error", "-y", ...inputs, "-filter_complex", filters.join(";"), "-map", `[v${CAPTIONS.length}]`,
    "-c:v", "libx264", "-preset", "medium", "-crf", "18", "-pix_fmt", "yuv420p", "-movflags", "+faststart", output]);
  console.log(`${output}: ${total.toFixed(1)} s`);
}

requireFont(args.fonts);
const icon = await itemIcons();
const { ITEM_DESCRIPTIONS } = await loadModule("src/features/game/itemPresentation.ts");
const browser = await chromium.launch();
await Promise.all(args.formats.split(",").map((name) => compose(browser, name)));
await browser.close();
process.exit();
