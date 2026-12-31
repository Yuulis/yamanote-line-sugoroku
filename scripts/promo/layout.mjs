// What the trailer (compose.mjs) and the still images (stills.mjs) share: fonts, colours, the announced date, credits.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { runnerImport } from "vite";

export const ROOT = resolve(import.meta.dirname, "../..");
export const OUT_DIR = join(ROOT, ".claude/logs/promo-v2");
/** The pictures of "みんなで遊ぶ" (race-*.mjs). */
export const RACE_OUT_DIR = join(ROOT, ".claude/logs/promo-race");
/** The pictures speak of "v2" only, never of a minor version. */
export const RELEASE_LABEL = "12月30日公開";
export const SITE = "yamanote-line-sugoroku.vercel.app";
/** The new features, numbered the same way in the trailer and in the images. */
export const TOPICS = {
  pickup: { number: 1, text: ["アイテムの", "拾いやすさが2倍に"] },
  tickets: { number: 2, text: ["新しい券が3つ"] },
  goals: { number: 3, text: ["9つの鉄道会社の", "全線踏破に挑戦"] },
};
export const NEW_ITEMS = ["reroll", "transfer-guide", "local"];
const CREDITS = `地図：OpenFreeMap © OpenMapTiles © OpenStreetMap contributors<br>
  鉄道データ：「国土数値情報（鉄道データ）」（国土交通省）を加工して作成<br>個人が作った非公式のゲームです`;

export const dataUrl = (path, type) => `data:${type};base64,${readFileSync(path).toString("base64")}`;
export const logo = (width) => `<img src="${dataUrl(join(ROOT, "public/logo.png"), "image/png")}" style="width:${width}px">`;
export const credits = (px, separator = "<br>") =>
  `<p style="font-size:${px}px;line-height:1.7;color:#5b666b">${CREDITS.replaceAll("<br>", separator)}</p>`;
export const pill = (text, px, color = "#d9502f") =>
  `<p style="padding:.35em .9em;border-radius:99px;background:${color};color:#fff;font-size:${px}px">${text}</p>`;

export const numberBadge = (number, px) =>
  `<span style="display:inline-grid;place-content:center;flex:none;width:${px}px;height:${px}px;border-radius:50%;background:#d9502f;color:#fff;font-size:${px * 0.64}px;line-height:1">${number}</span>`;

/** Loads one of the app's own modules. */
export const loadModule = async (path) => (await runnerImport(join(ROOT, path), { root: ROOT, configFile: false })).module;

/** Draws an item's icon in a white tile. */
export async function itemIcons() {
  const { ItemIcon } = await loadModule("src/features/game/components/ItemIcon.tsx");
  return (kind, px) => `<div style="display:inline-grid;place-content:center;width:${px}px;height:${px}px;border-radius:${px * 0.21}px;background:#fff">${renderToStaticMarkup(createElement(ItemIcon, { kind, size: Math.round(px * 0.74) }))}</div>`;
}

export function requireFont(directory) {
  if (!directory || !["ZenMaruGothic-Bold.ttf", "NotoSansJP.ttf"].every((file) => existsSync(join(directory, file)))) {
    throw new Error("--fonts <dir> with ZenMaruGothic-Bold.ttf and NotoSansJP.ttf is required (see scripts/promo/README.md)");
  }
}

/** Draws the app with Noto Sans JP, as many players see it, whatever this machine has installed. */
export function appFontConfig(fonts, directory) {
  const path = join(directory, "fonts.conf");
  mkdirSync(directory, { recursive: true });
  const aliases = ["system-ui", "sans-serif", "Arial", "Helvetica"].map((family) =>
    `<match target="pattern"><test name="family"><string>${family}</string></test>` +
    `<edit name="family" mode="assign" binding="strong"><string>Noto Sans JP</string></edit></match>`);
  writeFileSync(path, `<?xml version="1.0"?><!DOCTYPE fontconfig SYSTEM "fonts.dtd"><fontconfig>` +
    `<dir>${resolve(fonts)}</dir><cachedir>${join(directory, "font-cache")}</cachedir>${aliases.join("")}</fontconfig>`);
  return path;
}

export function pageHtml(fonts, width, height, body) {
  return `<style>
    @font-face { font-family: Zen; font-weight: 700; src: url(${dataUrl(join(fonts, "ZenMaruGothic-Bold.ttf"), "font/ttf")}); }
    * { box-sizing: border-box; margin: 0; }
    body { width: ${width}px; height: ${height}px; font: 700 40px/1.3 Zen; color: #263238; background: #faf7ef; overflow: hidden; }
    main { width: 100%; height: 100%; display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center; }
  </style><main>${body}</main>`;
}

export async function draw(browser, width, height, html, path, deviceScaleFactor = 1) {
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor });
  await page.setContent(html);
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path });
  await page.close();
  return path;
}
