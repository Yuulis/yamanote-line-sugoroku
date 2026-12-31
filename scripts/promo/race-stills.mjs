#!/usr/bin/env node
// Draws the still images that announce 「みんなで遊ぶ」 (1600x900, for one post).
//
//   node scripts/promo/race-capture.mjs --fonts <dir>
//   node scripts/promo/race-stills.mjs --fonts <dir>
//
// Output: .claude/logs/promo-race/stills/*.png. The first image is drawn twice:
// for before and for after the release.

import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { chromium } from "@playwright/test";
import { credits, dataUrl, draw, logo, numberBadge, pageHtml, pill, RACE_OUT_DIR, requireFont, SITE } from "./layout.mjs";

const WIDTH = 1600;
const HEIGHT = 900;
/** Small text stays sharp when the images are drawn larger. */
const PIXEL_RATIO = 2;
const RELEASE_LABELS = { before: "1月1日公開", after: "公開中" };
const INK = "#263238";
const GREY = "#5b666b";
const RED = "#d9502f";

const { values: args } = parseArgs({ options: { fonts: { type: "string" } } });
requireFont(args.fonts);

const raw = (name) => dataUrl(join(RACE_OUT_DIR, "raw", `${name}.png`), "image/png");
/** A screen of the app, cut off at `height`. */
const screen = (name, width, height, style = "") =>
  `<div style="flex:none;width:${width}px;height:${height}px;border-radius:24px;border:4px solid ${INK};overflow:hidden;background:url(${raw(name)}) top/100% auto;${style}"></div>`;
const footer = `<div style="position:absolute;bottom:16px;left:0;width:100%">${credits(17, "　")}</div>`;
const title = (text, note) => `<div style="display:flex;align-items:center;gap:30px;margin-top:-26px"><p style="font-size:64px">${text}</p>${pill(note, 32)}</div>`;
const point = (number, text, detail) => `<li style="display:flex;gap:18px;margin-top:38px">${numberBadge(number, 56)}
  <div><p style="font-size:36px;line-height:1.35">${text}</p><p style="margin-top:8px;font-size:25px;line-height:1.5;color:${GREY};text-wrap:balance;word-break:auto-phrase">${detail}</p></div></li>`;

function overview(label) {
  return `<div style="position:absolute;right:0;top:0;width:700px;height:100%;background:url(${raw("map")}) center/cover"></div>
    <img src="${raw("ranking")}" style="position:absolute;right:40px;bottom:44px;width:620px;border-radius:16px;box-shadow:0 8px 28px #0005">
    <div style="position:absolute;left:0;top:0;width:900px;height:100%;padding:40px 0 0 70px;text-align:left;background:#faf7ef">
      ${logo(520)}
      <div style="display:flex;margin-top:26px">${pill("新しい遊び方", 34)}</div>
      <p style="margin-top:14px;font-size:124px;line-height:1.2">みんなで遊ぶ</p>
      <p style="margin-top:10px;font-size:46px;color:${RED}">2〜4人で山手線一周を競争！</p>
      <p style="margin-top:22px;font-size:33px;line-height:1.6;color:${GREY}">招待リンクを送るだけで集まれます<br>無料・登録不要・ブラウザだけで遊べます</p>
      <div style="display:flex;align-items:center;gap:22px;margin-top:34px">${pill(label, 40, INK)}${pill(SITE, 28)}</div>
      <div style="position:absolute;bottom:14px">${credits(15)}</div>
    </div>`;
}

function game() {
  return `${title("全員同時にサイコロを振る", "みんなで遊ぶ")}
    <div style="display:flex;align-items:flex-start;gap:32px;width:1500px;margin-top:26px">
      <ul lang="ja" style="flex:1;list-style:none;padding:0;text-align:left;margin-top:-14px">
        ${point(1, "そろえば一斉に進む", "自分の番を待つことはありません")}
        ${point(2, "全員の駒が見える", "寄り道も追い上げもひと目で分かります")}
        ${point(3, "順位もすぐ分かる", "今いる駅と踏破した区間の数も並びます")}
      </ul>
      ${screen("desktop-game", 1030, 612)}
    </div>${footer}`;
}

function start() {
  const step = (number, text, detail, name) => `<div style="width:460px"><div style="display:flex;justify-content:center;align-items:center;gap:14px;font-size:40px">${numberBadge(number, 54)}${text}</div>
    <p style="margin:6px 0 14px;font-size:25px;color:${GREY}">${detail}</p>${screen(name, 330, 584, "margin:0 auto")}</div>`;
  return `${title("始め方はかんたん", "みんなで遊ぶ")}
    <div style="display:flex;gap:30px;margin-top:16px">
      ${step(1, "ルームを作成", "プレイヤー名を入れるだけ", "phone-entrance")}
      ${step(2, "リンクを友達に送る", "ルームコードでも参加できます", "phone-lobby")}
      ${step(3, "2人以上で出発！", "PCとスマホが混ざっても遊べます", "phone-start")}
    </div>${footer}`;
}

function result() {
  return `<div style="display:flex;align-items:center;gap:60px;width:1450px;margin-top:-40px">
      <div style="flex:1;text-align:left"><div style="display:flex">${pill("みんなで遊ぶ", 32)}</div>
        <p style="margin-top:20px;font-size:68px;line-height:1.3">最初に<span style="color:${RED}">一周</span>した人が<br>勝ち！</p>
        <ul style="list-style:none;padding:0">
          ${point(1, "だれかが一周したらゲーム終了", "2位からは踏破した区間が多い順です")}
          ${point(2, "通信が切れても戻れる", "戻るまでは自動で進みます")}
          ${point(3, "同じメンバーでもう一度", "ルームを作り直さずに続けて遊べます")}
        </ul></div>
      ${screen("result-card", 600, 740)}
    </div>${footer}`;
}

const directory = join(RACE_OUT_DIR, "stills");
mkdirSync(directory, { recursive: true });
const images = {
  "1-overview-before": overview(RELEASE_LABELS.before),
  "1-overview-after": overview(RELEASE_LABELS.after),
  "2-game": game(),
  "3-start": start(),
  "4-result": result(),
};
const browser = await chromium.launch();
await Promise.all(Object.entries(images).map(async ([name, body]) =>
  console.log(await draw(browser, WIDTH, HEIGHT, pageHtml(args.fonts, WIDTH, HEIGHT, body), join(directory, `${name}.png`), PIXEL_RATIO))));
await browser.close();
process.exit();
