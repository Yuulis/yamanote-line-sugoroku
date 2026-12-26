#!/usr/bin/env node
// Records the raw scenes of the announcement video, frame by frame.
//
//   node scripts/promo/capture.mjs --fonts <dir> [--formats desktop,phone]
//                                  [--scenes title,start,...] [--jobs 4]
//                                  [--fps 30] (a low value makes a quick draft)
//
// Headless Chromium draws the map in software, too slowly for screen recording.
// The page clock is therefore frozen and moved one video frame at a time: the
// result is smooth and the same on every machine. The game is real: a fixed
// seed is played by the shipped engine, and each scene resumes that one game
// from its own save, so scenes can be recorded in parallel.
//
// The map tiles come from OpenFreeMap (internet access needed). Output:
// .claude/logs/promo/raw/<format>/<scene>/00000.jpg ...

import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { parseArgs } from "node:util";
import { chromium } from "@playwright/test";
import { build, preview, runnerImport } from "vite";

const ROOT = resolve(import.meta.dirname, "../..");
const APP_DIR = join(ROOT, "node_modules/.cache/sugoroku-promo-dist");
const RAW_DIR = join(ROOT, ".claude/logs/promo/raw");
const PORT = 4183;
const MAP_HOST = "https://tiles.openfreemap.org";
const TILE_DOWNLOAD_TIMEOUT_MS = 3_000;
/** The map may need its next frame to finish a tile, so this wait has to stay short. */
const TILE_PARSE_TIMEOUT_MS = 150;

/** Turn 3 oversleeps from Shinjuku to Utsunomiya; the game clears on turn 47. */
const GAME_SEED = "00000000000000000000000000263228";
/** The only item played: picked up on turn 9 near Nikko, it goes straight back to the Yamanote Line. */
const DEADHEAD_TURN = 10;

/** The rest of the 1920x1080 and 1080x1920 pictures is the caption band (compose.mjs). */
const FORMATS = {
  desktop: { viewport: { width: 1280, height: 620 }, deviceScaleFactor: 1.5 },
  phone: { viewport: { width: 432, height: 648 }, deviceScaleFactor: 2.5, isMobile: true, hasTouch: true },
};

/** `turn` is the number of finished turns in the save the scene resumes. */
const SCENES = {
  title: { turn: null, run: titleScene },
  start: { turn: 0, run: startScene },
  oversleep: { turn: 2, run: oversleepScene },
  branch: { turn: 5, run: branchScene },
  item: { turn: 8, run: itemScene },
  clear: { turn: 46, run: clearScene },
};

const DICE = ".turn-moment-host .dice-tumble";
const ARRIVAL = ".turn-moment-host .arrival-banner";
const LOTTERY = ".lottery-reveal";
const PICKUP = ".item-pickup-moment";
const ADJUST = "button:has-text('そのまま続ける')";

const { values: args } = parseArgs({
  options: {
    fonts: { type: "string" },
    formats: { type: "string", default: Object.keys(FORMATS).join(",") },
    scenes: { type: "string", default: Object.keys(SCENES).join(",") },
    jobs: { type: "string", default: "4" },
    fps: { type: "string", default: "30" },
    "no-build": { type: "boolean", default: false },
  },
});

const FPS = Number(args.fps);

function pick(names, table) {
  return names.split(",").map((name) => {
    if (!table[name]) throw new Error(`Unknown name: ${name}`);
    return name;
  });
}

/** Plays the seeded game with the app's own engine; returns the save after each needed turn. */
async function buildSaves(turns) {
  const load = async (path) => (await runnerImport(join(ROOT, path), { root: ROOT, configFile: false })).module;
  const { loadBundle } = await load("tests/e2e/fixtures/bundle.ts");
  const { createGame, playTurn } = await load("tests/e2e/fixtures/productGame.ts");
  const { ITEM_GAME_CONFIG } = await load("src/features/game/gameConfig.ts");
  const { playItemTurn } = await load("src/features/game/engine/index.ts");
  const { network } = await loadBundle("real");
  const saves = new Map();
  let game = createGame(ITEM_GAME_CONFIG, GAME_SEED, network);
  while (true) {
    if (turns.includes(game.turn)) saves.set(game.turn, JSON.stringify(game));
    if (game.turn >= Math.max(...turns)) return saves;
    if (game.turn + 1 === DEADHEAD_TURN) {
      const { id, kind } = game.inventory.find((item) => item.kind === "deadhead");
      game = playItemTurn(game, { command: { items: [{ kind, instanceId: id }] } }, network).state;
    } else {
      game = playTurn(game, network).state;
    }
  }
}

/** Runs in the page before the app: quiet first-play hints, no analytics, the scene's save, a steady seed. */
function preparePage({ save, appVersion, seed }) {
  const prefix = "yamanote-line-sugoroku:";
  localStorage.setItem(`${prefix}analytics-opt-out`, "true");
  localStorage.setItem(`${prefix}notice:auto-resume:v1`, "1");
  for (const hint of ["start", "lottery", "off-target", "item", "harmful-item", "terminus"]) {
    localStorage.setItem(`${prefix}guide:hint:${hint}:v1`, appVersion);
  }
  if (save) localStorage.setItem(`${prefix}save:v1`, save);
  const original = crypto.getRandomValues.bind(crypto);
  const bytes = seed.match(/../g).map((byte) => Number.parseInt(byte, 16));
  crypto.getRandomValues = (array) => {
    if (!(array instanceof Uint8Array)) return original(array);
    array.forEach((_, index) => { array[index] = bytes[index % bytes.length]; });
    return array;
  };
}

/** CSS animations ignore the fake page clock: hold them and move them by hand. */
function stepAnimations(milliseconds) {
  window.promoAnimations ??= new WeakSet();
  for (const animation of document.getAnimations()) {
    if (!window.promoAnimations.has(animation)) {
      window.promoAnimations.add(animation);
      animation.pause();
      animation.currentTime = 0;
      continue;
    }
    if (animation.playState === "finished") continue;
    const next = Number(animation.currentTime ?? 0) + milliseconds;
    if (next >= Number(animation.effect?.getComputedTiming().endTime ?? 0)) animation.finish();
    else animation.currentTime = next;
  }
}

/** The fake clock redraws every 16 ms; queue the redraws instead, so one video frame costs one map render. */
function queueRedraws() {
  let nextId = 1_000_000;
  const queue = new Map();
  const cancel = window.cancelAnimationFrame.bind(window);
  window.requestAnimationFrame = (callback) => {
    nextId += 1;
    queue.set(nextId, callback);
    return nextId;
  };
  window.cancelAnimationFrame = (id) => { if (!queue.delete(id)) cancel(id); };
  window.promoRedraw = () => {
    const callbacks = [...queue.values()];
    queue.clear();
    for (const callback of callbacks) callback(performance.now());
  };
}

class Stage {
  constructor(page, directory) {
    this.page = page;
    this.directory = directory;
    this.frame = 0;
    this.clockMs = 0;
    this.cues = {};
    this.downloads = new Set();
    page.on("request", (request) => { if (request.url().startsWith(MAP_HOST)) this.downloads.add(request); });
    for (const event of ["requestfinished", "requestfailed"]) page.on(event, (request) => this.downloads.delete(request));
  }

  async mapReady() {
    const deadline = Date.now() + TILE_DOWNLOAD_TIMEOUT_MS;
    while (this.downloads.size > 0 && Date.now() < deadline) await delay(10);
    await this.page.waitForFunction(() => window.__sugorokuE2E?.map?.areTilesLoaded() ?? true, null,
      { timeout: TILE_PARSE_TIMEOUT_MS, polling: 10 }).catch(() => undefined);
  }

  /** Moves the page by `milliseconds`, then lets the map finish loading what it now shows. */
  async advance(milliseconds) {
    this.clockMs += milliseconds;
    const whole = Math.floor(this.clockMs);
    this.clockMs -= whole;
    await this.page.clock.runFor(whole);
    await this.page.evaluate(() => window.promoRedraw());
    // Last: a timer that replaces a finished animation must run before the animation ends, or one frame flickers.
    await this.page.evaluate(stepAnimations, whole);
    await this.mapReady();
  }

  /** Records `seconds` of video; `speed` > 1 makes a time lapse. */
  async record(seconds, speed = 1) {
    for (let index = 0; index < Math.round(seconds * FPS); index += 1) {
      await this.advance((1000 / FPS) * speed);
      const name = `${String(this.frame).padStart(5, "0")}.jpg`;
      await this.page.screenshot({ path: join(this.directory, name), type: "jpeg", quality: 95, animations: "allow" });
      this.frame += 1;
    }
  }

  /** Records until `selector` is on screen (or gone, with `present: false`). */
  async recordUntil(selector, { present = true, speed = 1, limit = 12 } = {}) {
    for (let elapsed = 0; elapsed < limit; elapsed += 1 / FPS) {
      if ((await this.page.locator(selector).count() > 0) === present) return;
      await this.record(1 / FPS, speed);
    }
    throw new Error(`${this.directory}: ${selector} did not ${present ? "appear" : "disappear"}`);
  }

  /** Lets the game go on without recording until `selector` is on screen (or gone, with `present: false`). */
  async skipUntil(selector, { present = true, limit = 12 } = {}) {
    for (let elapsed = 0; elapsed < limit; elapsed += 1 / FPS) {
      if ((await this.page.locator(selector).count() > 0) === present) return;
      await this.advance(1000 / FPS);
    }
    throw new Error(`${this.directory}: ${selector} did not ${present ? "appear" : "disappear"}`);
  }

  /** Names the current time, so that captions can follow the scene (seconds from its start). */
  cue(name) {
    this.cues[name] = this.frame / FPS;
  }

  async settle(seconds) {
    for (let index = 0; index < seconds * 5; index += 1) await this.advance(200);
  }

  async press(name) {
    // A real pointer: a synthetic click would leave keyboard focus rings in the picture.
    const box = await this.page.getByRole("button", { name }).first().boundingBox();
    await this.page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  }
}

async function titleScene(stage) {
  await stage.record(1.8);
  await stage.press("はじめから");
  await stage.record(0.9);
}

/** Resumes the save and rolls; the recording starts just before the click. */
async function resumeAndRoll(stage, lead) {
  await stage.press("つづきから");
  await stage.settle(5);
  await stage.record(lead);
  await stage.press(/サイコロを振る/);
  await stage.recordUntil(DICE);
  stage.cue("dice");
}

/** Resumes the save and records from the ride on: a held roll ticket stops the game to ask about the dice first. */
async function resumeRide(stage) {
  await stage.press("つづきから");
  await stage.settle(5);
  await stage.press(/サイコロを振る/);
  await stage.skipUntil(ADJUST);
  await stage.press("そのまま続ける");
  await stage.skipUntil(ADJUST, { present: false });
}

async function startScene(stage) {
  await resumeAndRoll(stage, 0.4);
  await stage.recordUntil(ARRIVAL, { speed: 1.5 });
  await stage.recordUntil(LOTTERY, { speed: 1.5 });
  stage.cue("lottery");
  await stage.recordUntil(LOTTERY, { present: false, speed: 1.4 });
  await stage.record(0.3);
}

async function oversleepScene(stage) {
  await resumeAndRoll(stage, 0.3);
  await stage.recordUntil(DICE, { present: false, speed: 0.7 });
  stage.cue("ride");
  await stage.recordUntil(ARRIVAL, { speed: 1.9 });
  stage.cue("arrival");
  await stage.record(1.6, 0.45);
}

async function branchScene(stage) {
  await resumeRide(stage);
  await stage.recordUntil(ARRIVAL, { speed: 2 });
  await stage.record(0.7, 0.9);
}

/** Picks up the deadhead train and uses it on the next turn. */
async function itemScene(stage) {
  await resumeRide(stage);
  await stage.recordUntil(ARRIVAL, { speed: 1.8 });
  await stage.record(0.5);
  await stage.skipUntil(PICKUP);
  stage.cue("pickup");
  await stage.record(0.8, 0.6);
  await stage.recordUntil("text=回送列車を手に入れた！", { speed: 1.5 });
  await stage.record(0.5);
  await stage.press(/回送/);
  await stage.record(1.3);
  await stage.press("使う");
  await stage.record(0.5);
  await stage.press(/この内容で/);
  stage.cue("use");
  await stage.record(2.1);
}

async function clearScene(stage) {
  await resumeRide(stage);
  await stage.recordUntil(ARRIVAL, { speed: 2.4 });
  await stage.record(0.4, 1);
  await stage.recordUntil(".clear-screen", { speed: 1.5 });
  stage.cue("clear");
  await stage.record(2.2);
  const download = stage.page.waitForEvent("download", { timeout: 20_000 });
  for (let index = 0; index < 20 && !(await stage.page.getByRole("button", { name: "画像を保存" }).isEnabled()); index += 1) {
    await stage.settle(1);
  }
  await stage.press("画像を保存");
  await (await download).saveAs(join(stage.directory, "route.png"));
}

async function captureScene(browser, format, scene, save) {
  const directory = join(RAW_DIR, format, scene);
  rmSync(directory, { recursive: true, force: true });
  mkdirSync(directory, { recursive: true });
  const context = await browser.newContext({ ...FORMATS[format], locale: "ja-JP", timezoneId: "Asia/Tokyo" });
  const page = await context.newPage();
  page.on("pageerror", (error) => console.error(`${format}/${scene}: ${error.message}`));
  await context.addInitScript(preparePage, {
    save, seed: GAME_SEED, appVersion: JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")).version,
  });
  const stage = new Stage(page, directory);
  await page.clock.install();
  await page.goto(`http://localhost:${PORT}/`);
  await page.getByRole("button", { name: "はじめから" }).waitFor();
  await page.waitForFunction(() => window.__sugorokuE2E?.map?.isStyleLoaded(), null, { timeout: 60_000 });
  await page.evaluate(queueRedraws);
  await page.clock.pauseAt(Date.now() + 60_000);
  await stage.settle(3);
  const startedAt = Date.now();
  await SCENES[scene].run(stage);
  await context.close();
  writeFileSync(join(directory, "cues.json"), JSON.stringify({ seconds: stage.frame / FPS, cues: stage.cues }));
  console.log(`${format}/${scene}: ${stage.frame} frames in ${Math.round((Date.now() - startedAt) / 1000)} s`);
}

/** Draws the app with Noto Sans JP, as many players see it, whatever this machine has installed. */
function fontConfig() {
  const path = join(ROOT, ".claude/logs/promo/fonts.conf");
  mkdirSync(join(ROOT, ".claude/logs/promo"), { recursive: true });
  const aliases = ["system-ui", "sans-serif", "Arial", "Helvetica"].map((family) =>
    `<match target="pattern"><test name="family"><string>${family}</string></test>` +
    `<edit name="family" mode="assign" binding="strong"><string>Noto Sans JP</string></edit></match>`);
  writeFileSync(path, `<?xml version="1.0"?><!DOCTYPE fontconfig SYSTEM "fonts.dtd"><fontconfig>` +
    `<dir>${resolve(args.fonts)}</dir><cachedir>${join(ROOT, ".claude/logs/promo/font-cache")}</cachedir>${aliases.join("")}</fontconfig>`);
  return path;
}

async function main() {
  // Without the font the app is recorded with no text at all, and nothing else fails.
  if (!args.fonts || !existsSync(join(args.fonts, "NotoSansJP.ttf"))) {
    throw new Error("--fonts <dir> with NotoSansJP.ttf is required (see scripts/promo/README.md)");
  }
  const scenes = pick(args.scenes, SCENES);
  const tasks = pick(args.formats, FORMATS).flatMap((format) => scenes.map((scene) => ({ format, scene })));
  if (!args["no-build"]) {
    await build({ root: ROOT, mode: "e2e", logLevel: "error", build: { outDir: APP_DIR, emptyOutDir: true } });
  }
  const saves = await buildSaves(scenes.map((scene) => SCENES[scene].turn ?? 0));
  const server = await preview({ root: ROOT, mode: "e2e", logLevel: "error", build: { outDir: APP_DIR },
    preview: { port: PORT, strictPort: true, host: "localhost" } });
  const fonts = fontConfig();
  const workers = Array.from({ length: Math.min(Number(args.jobs), tasks.length) }, async () => {
    const browser = await chromium.launch({ env: { ...process.env, FONTCONFIG_FILE: fonts } });
    for (let task = tasks.shift(); task; task = tasks.shift()) {
      const { turn } = SCENES[task.scene];
      await captureScene(browser, task.format, task.scene, turn === null ? null : saves.get(turn));
    }
    await browser.close();
  });
  await Promise.all(workers);
  await server.close();
}

await main();
