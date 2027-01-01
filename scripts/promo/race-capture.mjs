#!/usr/bin/env node
// Photographs the screens of a game for four, for race-stills.mjs.
//
//   node scripts/promo/race-capture.mjs --fonts <dir> [--no-build]
//
// The game is real: the rules of the room server run inside this script (the
// TestRoom of the E2E tests) on a fixed seed, and the others play by the default
// answer. Map tiles come from OpenFreeMap (internet access needed).
// Output: .claude/logs/promo-race/raw/*.png

import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { chromium } from "@playwright/test";
import { build, preview } from "vite";
import { appFontConfig, loadModule, RACE_OUT_DIR, requireFont, ROOT } from "./layout.mjs";

const APP_DIR = join(ROOT, "node_modules/.cache/sugoroku-promo-dist");
const RAW_DIR = join(RACE_OUT_DIR, "raw");
const PORT = 4183;
/** `あおい` completes the lap on turn 45; the others have covered 24, 18 and 12 sections by then. */
const SEED = "promo-127";
const NAMES = ["あおい", "けんた", "ミナ", "そら"];
/** On this turn the pieces stand at Shinjuku, Akihabara, Sugamo and Nippori. */
const GAME_TURN = 31;
const PIECES = [[139.695, 35.66], [139.782, 35.738]];
/** The time left on every picture of the game, and what is added to the limit to get the picture ready. */
const SECONDS_LEFT = 14;
const EXTRA_MS = 25_000;
const DESKTOP = { viewport: { width: 1280, height: 760 }, deviceScaleFactor: 2.5 };
const PHONE = { viewport: { width: 390, height: 760 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true };

const { values: args } = parseArgs({ options: { fonts: { type: "string" }, "no-build": { type: "boolean", default: false } } });
requireFont(args.fonts);

const { TestRoom } = await loadModule("tests/e2e/support/rooms.ts");
const { E2E_ROOM_SERVER_URL } = await loadModule("tests/e2e/support/roomServerUrl.ts");
const { loadBundle } = await loadModule("tests/e2e/fixtures/bundle.ts");
const { network } = await loadBundle("real");

/** Runs in the page before the app: no hints and no analytics. */
function preparePage() {
  const prefix = "yamanote-line-sugoroku:";
  localStorage.setItem(`${prefix}analytics-opt-out`, "true");
  localStorage.setItem(`${prefix}notice:auto-resume:v1`, "1");
  localStorage.setItem(`${prefix}guide:hints-disabled:v1`, "1");
  // The pictures print the map credits in full, and name no minor version.
  addEventListener("DOMContentLoaded", () => {
    document.head.append(Object.assign(document.createElement("style"), {
      textContent: ".title-ticket__version, .maplibregl-ctrl-attrib { visibility: hidden; }",
    }));
  });
}

async function openRoom(browser, format) {
  const browserContext = await browser.newContext({ ...format, locale: "ja-JP", timezoneId: "Asia/Tokyo" });
  await browserContext.addInitScript(preparePage);
  const page = await browserContext.newPage();
  page.on("pageerror", (error) => { console.error(error.message); process.exitCode = 1; });
  const room = new TestRoom(network, { seed: SEED });
  const context = Object.getOwnPropertyDescriptor(TestRoom.prototype, "context").get;
  Object.defineProperty(room, "context", { get() {
    const rules = context.call(room);
    return { ...rules, limits: { ...rules.limits, choose: rules.limits.choose + EXTRA_MS } };
  } });
  await room.serve(page);
  await page.goto(`http://localhost:${PORT}/`);
  await page.getByRole("button", { name: "はじめから" }).waitFor();
  await mapReady(page);
  return { page, room };
}

async function mapReady(page) {
  await page.waitForFunction(() => { const map = window.__sugorokuE2E?.map; return map?.isStyleLoaded() && map.areTilesLoaded() && !map.isMoving(); }, null, { timeout: 60_000 });
  await page.waitForTimeout(600);
}

async function shoot(page, name) {
  // A pressed button keeps no focus ring in the picture.
  await page.evaluate(() => document.activeElement?.blur());
  const path = join(RAW_DIR, `${name}.png`);
  await page.screenshot({ path });
  console.log(path);
}

async function clockShows(page, seconds) {
  await page.waitForFunction((left) => document.querySelector(".race-board .answer-clock b")?.textContent === String(left), seconds, { timeout: 60_000 });
}

async function showMap(page, bounds, padding) {
  // Moved by hand, the map no longer follows the own piece.
  const { width, height } = page.viewportSize();
  await page.mouse.move(width * 0.6, height * 0.8);
  await page.mouse.down();
  await page.mouse.move(width * 0.6 + 40, height * 0.8, { steps: 4 });
  await page.mouse.up();
  await page.waitForTimeout(800);
  await page.evaluate(([area, space]) => window.__sugorokuE2E.map.fitBounds(area, { padding: space, duration: 0 }), [bounds, padding]);
  await mapReady(page);
}

/** The ranking by itself, and the map with nothing but the pieces on it. */
async function shootMap(page) {
  await page.locator(".race-board__main").screenshot({ path: join(RAW_DIR, "ranking.png"), omitBackground: true });
  const style = await page.addStyleTag({ content: ".game-panel, .race-board, .toast-host, .map-overview, .maplibregl-ctrl-group { visibility: hidden !important; }" });
  await page.setViewportSize({ width: 700, height: 900 });
  await showMap(page, PIECES, { left: 90, top: 110, right: 90, bottom: 430 });
  await shoot(page, "map");
  await page.setViewportSize(DESKTOP.viewport);
  await style.evaluate((element) => element.remove());
}

async function gather({ page, room }, name) {
  await page.getByRole("button", { name: /みんなで遊ぶ/ }).click();
  await page.getByRole("textbox", { name: /^プレイヤー名/ }).fill(NAMES[0]);
  await mapReady(page);
  await shoot(page, `${name}-entrance`);
  await page.getByRole("button", { name: "ルームを作成" }).click();
  await page.getByRole("heading", { name: "参加者 1 / 4人" }).waitFor();
  for (const other of NAMES.slice(1)) room.addPlayer(other);
  await page.getByRole("button", { name: "4人で出発" }).waitFor();
  await page.waitForTimeout(800);
  await shoot(page, `${name}-lobby`);
}

async function playTo({ page, room }, turn, name) {
  await page.getByRole("button", { name: "4人で出発" }).click();
  await page.locator(".game-panel").waitFor();
  await mapReady(page);
  if (name) {
    await clockShows(page, SECONDS_LEFT);
    await shoot(page, `${name}-start`);
  }
  room.playUntil(() => room.step === "choose" && room.turn === turn - 1);
  await mapReady(page);
  room.playUntil(() => room.step === "choose" && room.turn === turn);
  // The move, its news and the draw of the next line have to end first.
  await page.waitForTimeout(9_000);
}

async function photograph(browser, name, format) {
  const stage = await openRoom(browser, format);
  await gather(stage, name);
  await playTo(stage, GAME_TURN, name === "phone" ? name : null);
  if (name === "desktop") {
    // Below the ranking and beside the panel.
    await showMap(stage.page, PIECES, { left: 380, top: 310, right: 110, bottom: 40 });
  }
  await clockShows(stage.page, SECONDS_LEFT);
  await shoot(stage.page, `${name}-game`);
  if (name === "desktop") await shootMap(stage.page);
  stage.room.playUntil(() => stage.room.step === "over");
  await stage.page.getByRole("list", { name: "順位" }).waitFor({ timeout: 30_000 });
  await stage.page.waitForTimeout(6_000);
  await mapReady(stage.page);
  await shoot(stage.page, `${name}-result`);
  if (name === "desktop") await stage.page.locator(".clear-screen").screenshot({ path: join(RAW_DIR, "result-card.png") });
  await stage.page.context().close();
}

mkdirSync(RAW_DIR, { recursive: true });
if (!args["no-build"]) {
  process.env.VITE_ROOM_SERVER_URL = E2E_ROOM_SERVER_URL;
  process.env.VITE_GA_MEASUREMENT_ID = "";
  await build({ root: ROOT, mode: "e2e", logLevel: "error", build: { outDir: APP_DIR, emptyOutDir: true } });
}
const server = await preview({ root: ROOT, mode: "e2e", logLevel: "error", build: { outDir: APP_DIR }, preview: { port: PORT, strictPort: true, host: "localhost" } });
const browser = await chromium.launch({ env: { ...process.env, FONTCONFIG_FILE: appFontConfig(args.fonts, RACE_OUT_DIR) } });
try {
  await Promise.all([photograph(browser, "desktop", DESKTOP), photograph(browser, "phone", PHONE)]);
} finally {
  await browser.close();
  await server.close();
}
process.exit();
