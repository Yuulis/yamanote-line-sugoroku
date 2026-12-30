#!/usr/bin/env node
// Draws the four still images that announce v2 (1600x900, for one post).
//
//   node scripts/promo/capture.mjs --fonts <dir> --formats desktop --scenes maps
//   node scripts/promo/stills.mjs --fonts <dir>
//
// Item names, effects and icons, and the goals' names and lengths come from the
// app's own modules. Output: .claude/logs/promo-v2/stills/*.png

import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { chromium } from "@playwright/test";
import { credits, dataUrl, draw, itemIcons, loadModule, logo, NEW_ITEMS, numberBadge, OUT_DIR, pageHtml, pill, RELEASE_LABEL, requireFont, SITE, TOPICS } from "./layout.mjs";

const WIDTH = 1600;
const HEIGHT = 900;
/** Small text stays sharp when the images are drawn larger. */
const PIXEL_RATIO = 2;
/** The part of a maps/*.png (1920x930) that the title ticket leaves free. */
const MAP_CROP = { left: 1210, width: 710, height: 930, sourceWidth: 1920 };

const { values: args } = parseArgs({ options: { fonts: { type: "string" } } });

/** The map of one goal, scaled to cover the box. */
function mapHtml(goalId, width, height, style = "") {
  const scale = Math.max(width / MAP_CROP.width, height / MAP_CROP.height);
  const x = MAP_CROP.left * scale + (MAP_CROP.width * scale - width) / 2;
  const y = (MAP_CROP.height * scale - height) / 2;
  return `<div style="width:${width}px;height:${height}px;${style};background:url(${dataUrl(join(OUT_DIR, "raw/desktop/maps", `${goalId}.png`), "image/png")}) -${x}px -${y}px / ${MAP_CROP.sourceWidth * scale}px auto"></div>`;
}

const badge = (px) => `<span style="color:#d9502f;font-size:${px}px">v2</span>`;
/** The numbered heading of a topic. */
const heading = ({ number, text }, px) =>
  `<p style="display:flex;align-items:center;gap:${px * 0.36}px;font-size:${px}px">${numberBadge(number, px * 1.3)}${text.join("")}</p>`;
const footer = `<div style="position:absolute;bottom:16px;left:0;width:100%">${credits(17, "　")}</div>`;

function overview() {
  const row = (topic, detail) => `<li style="margin-top:26px">${heading(topic, 42)}<p style="margin:2px 0 0 70px;font-size:26px;color:#5b666b">${detail}</p></li>`;
  return `${mapHtml("tokyo-metro", 660, HEIGHT, "position:absolute;right:0;top:0")}
    <div style="position:absolute;left:0;top:0;width:940px;height:100%;padding:34px 0 0 70px;text-align:left;background:#faf7ef">
      ${logo(560)}
      <div style="display:flex;align-items:center;gap:32px;margin-top:-6px"><span style="line-height:1">${badge(160)}</span>${pill(RELEASE_LABEL, 48, "#263238")}</div>
      <ul style="list-style:none;padding:0;margin-top:4px">
        ${row(TOPICS.pickup, "拾う確率が30%から60%に上がります")}
        ${row(TOPICS.tickets, "振り直し券・乗換案内・各停券")}
        ${row(TOPICS.goals, "山手線一周のほかに東京メトロや東急なども選べます")}
      </ul>
      <div style="display:flex;margin-top:28px">${pill(SITE, 28)}</div>
      <div style="position:absolute;bottom:14px">${credits(15)}</div>
    </div>`;
}

function items(icon, presentation) {
  const card = (kind) => {
    const { name, effect } = presentation[kind];
    return `<div style="width:460px;height:430px;padding:28px 30px;border-radius:32px;border:5px solid #2f8f3a;background:#dcefcb">
      ${icon(kind, 160)}
      <p style="margin-top:16px;font-size:54px">${name}</p><p style="margin-top:14px;font-size:29px;line-height:1.5;text-wrap:balance;word-break:auto-phrase">${effect.replace("（", "<br>（")}</p></div>`;
  };
  return `<div style="width:1448px;display:flex;align-items:center;justify-content:space-between">${heading(TOPICS.pickup, 58)}
      <p style="font-size:44px;color:#5b666b">30% → <span style="font-size:72px;color:#d9502f">60%</span></p></div>
    <div style="width:1448px;margin:22px 0 26px;border-top:4px dashed #c9c3b2"></div>
    <div style="width:1448px">${heading(TOPICS.tickets, 58)}</div>
    <div lang="ja" style="display:flex;gap:34px;margin-top:24px">${NEW_ITEMS.map(card).join("")}</div>
    <div style="display:flex;align-items:center;gap:30px;margin-top:28px"><span style="font-size:40px">${badge(48)} ${RELEASE_LABEL}</span>${pill(SITE, 30)}</div>`;
}

function goals(operatorGoals) {
  const tile = ({ id, label, typicalTurns, ticket }) => `<div style="width:492px;height:212px;display:flex;border-radius:22px;overflow:hidden;background:#fff;border:3px solid #263238;text-align:left">
      ${mapHtml(id, 160, 206)}<div style="flex:1;padding:0 0 0 22px;align-self:center"><p style="font-size:${label.length > 6 ? 32 : 42}px;white-space:nowrap">${label}</p>
      <p style="margin-top:8px;font-size:30px;color:#d9502f">${ticket.distance}</p><p style="font-size:24px;color:#5b666b">約${typicalTurns}ターン</p></div></div>`;
  return `<div style="display:flex;align-items:center;gap:34px;margin-top:-34px">${heading(TOPICS.goals, 60)}${pill(`v2 ${RELEASE_LABEL}`, 34, "#263238")}</div>
    <div style="display:grid;grid-template-columns:repeat(3,492px);gap:18px;margin-top:18px">${operatorGoals.map(tile).join("")}</div>${footer}`;
}

function saves() {
  return `${pill("公開前のお知らせ", 44, "#263238")}
    <p style="margin-top:26px;font-size:40px;color:#5b666b">山手線すごろく ${badge(54)} ${RELEASE_LABEL}</p>
    <p style="margin-top:40px;font-size:66px">いま遊んでいるゲームはv2に引き継げません</p>
    <p style="margin-top:34px;font-size:104px;color:#d9502f">公開までに新橋へ戻ろう！</p>
    <p style="margin-top:44px;padding:.5em 1.2em;border-radius:24px;background:#dcefcb;font-size:40px">制覇率と実績は引き継がれます</p>
    <div style="margin-top:40px">${pill(SITE, 32)}</div>`;
}

requireFont(args.fonts);
const { ITEM_DESCRIPTIONS } = await loadModule("src/features/game/itemPresentation.ts");
const { OPERATOR_GOALS } = await loadModule("src/features/editions/operatorGoals.ts");
const directory = join(OUT_DIR, "stills");
mkdirSync(directory, { recursive: true });
const browser = await chromium.launch();
const images = { "1-overview": overview(), "2-items": items(await itemIcons(), ITEM_DESCRIPTIONS), "3-goals": goals(OPERATOR_GOALS), "4-saves": saves() };
for (const [name, body] of Object.entries(images)) {
  console.log(await draw(browser, WIDTH, HEIGHT, pageHtml(args.fonts, WIDTH, HEIGHT, body), join(directory, `${name}.png`), PIXEL_RATIO));
}
await browser.close();
process.exit();
