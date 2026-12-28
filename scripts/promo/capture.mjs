#!/usr/bin/env node
// Records the raw scenes of the v2 trailer and its still cards, frame by frame.
//
//   node scripts/promo/capture.mjs --fonts <dir> [--formats desktop,phone]
//                                  [--scenes pickup,guide,...] [--jobs 4]
//                                  [--fps 30] (a low value makes a quick draft)
//
// Headless Chromium draws the map in software, too slowly for screen recording.
// The page clock is therefore frozen and moved one video frame at a time: the
// result is smooth and the same on every machine. The games are real: fixed
// seeds are played by the shipped engine, and each scene resumes one of them
// from its own save, so scenes can be recorded in parallel.
//
// The map tiles come from OpenFreeMap (internet access needed). Output:
// .claude/logs/promo-v2/raw/<format>/<scene>/00000.jpg ...

import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { parseArgs } from "node:util";
import { chromium } from "@playwright/test";
import { build, preview, runnerImport } from "vite";

const ROOT = resolve(import.meta.dirname, "../..");
const APP_DIR = join(ROOT, "node_modules/.cache/sugoroku-promo-dist");
const RAW_DIR = join(ROOT, ".claude/logs/promo-v2/raw");
const PORT = 4183;
const MAP_HOST = "https://tiles.openfreemap.org";
const TILE_DOWNLOAD_TIMEOUT_MS = 3_000;
/** The map may need its next frame to finish a tile, so this wait has to stay short. */
const TILE_PARSE_TIMEOUT_MS = 150;

/** The filmed games. `items` names the ticket played on a turn; every other turn is a plain roll. */
const GAMES = {
  // Clears on turn 26: one stop on the Ginza Line, from Toranomon to Shimbashi, with 各停券.
  lap: { goal: null, seed: "144", items: { 7: "transfer-guide", 26: "local" } },
  // Turn 33 rerolls a 1 into a 6 and reaches Shinjuku.
  reroll: { goal: null, seed: "b6", items: { 33: "reroll" } },
  // Turn 19 reaches Tokyo Station with 乗換案内 and changes to the Yamanote Line.
  guide: { goal: null, seed: "ff", items: { 19: "transfer-guide" } },
  metro: { goal: "tokyo-metro", seed: "13", items: {} },
  // Covers all 26 Sotetsu sections on turn 12.
  sotetsu: { goal: "sotetsu", seed: "13", items: {} },
};
const GOAL_FLIP_SECONDS = 0.55;

/** The rest of the 1920x1080 and 1080x1920 pictures is the caption band (compose.mjs). */
const FORMATS = {
  desktop: { viewport: { width: 1280, height: 620 }, deviceScaleFactor: 1.5 },
  phone: { viewport: { width: 432, height: 648 }, deviceScaleFactor: 2.5, isMobile: true, hasTouch: true },
};

/** `turn` is the number of finished turns in the save the scene resumes. */
const SCENES = {
  pickup: { game: "lap", turn: 2, run: pickupScene },
  reroll: { game: "reroll", turn: 32, run: rerollScene },
  guide: { game: "guide", turn: 18, run: guideScene },
  local: { game: "lap", turn: 25, run: localScene },
  goals: { game: null, run: goalsScene },
  metro: { game: "metro", turn: 112, run: metroScene },
  sotetsu: { game: "sotetsu", turn: 11, run: sotetsuScene },
  // Not in the video: one map per operator for the still cards.
  maps: { game: null, run: mapsScene, formats: ["desktop"] },
};

const DICE = ".turn-moment-host .dice-tumble";
const ARRIVAL = ".turn-moment-host .arrival-banner";
const TOAST = "text=各停券を使った";
const PICKUP = ".item-pickup-moment";
const ROLL_DIALOG = "dialog.item-adjustment[open]";
const GOAL_SELECT = ".goal-picker select";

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

/** Plays the seeded games with the app's own engine; returns the storage entries each scene starts from. */
async function buildSaves(scenes) {
  const load = async (path) => (await runnerImport(join(ROOT, path), { root: ROOT, configFile: false })).module;
  const { loadBundle } = await load("tests/e2e/fixtures/bundle.ts");
  const { ITEM_GAME_CONFIG } = await load("src/features/game/gameConfig.ts");
  const { networkFromData } = await load("src/features/game/networkFromData.ts");
  const { OPERATOR_GOALS } = await load("src/features/editions/operatorGoals.ts");
  const { goalChoiceKey } = await load("src/features/editions/goalChoice.ts");
  const { EDITION_ID, operatorSaveKey, SAVE_STORAGE_KEY } = await load("tests/e2e/support/app.ts");
  const engine = await load("src/features/game/engine/index.ts");
  const { data } = await loadBundle("real");
  const saves = new Map();
  for (const scene of scenes) {
    if (SCENES[scene].game === null) {
      saves.set(scene, {});
      continue;
    }
    const { goal, seed, items } = GAMES[SCENES[scene].game];
    const config = goal ? OPERATOR_GOALS.find(({ id }) => id === goal).config : ITEM_GAME_CONFIG;
    const built = networkFromData(data, config);
    if (!built.ok) throw new Error(built.reason);
    let game = engine.createItemGame(config, seed.padStart(32, "0"), built.network);
    while (game.turn < SCENES[scene].turn) game = playTurn(engine, game, items[game.turn + 1], built.network);
    const save = engine.serializeGame(game);
    saves.set(scene, goal ? { [operatorSaveKey(goal)]: save, [goalChoiceKey(EDITION_ID)]: goal } : { [SAVE_STORAGE_KEY]: save });
  }
  return saves;
}

/** One turn with the named ticket, if any. A full inventory throws the new item away. */
function playTurn(engine, game, kind, network) {
  const ticket = game.inventory.find((item) => item.kind === kind);
  if (kind && !ticket) throw new Error(`Turn ${game.turn + 1}: no ${kind} to play`);
  const { state } = engine.playItemTurn(game, ticket ? { command: { items: [{ kind, instanceId: ticket.id }] } } : {}, network);
  return state.pending?.kind === "discard" ? engine.resolveItemDiscard(state, state.pending.item.id).state : state;
}

/** Runs in the page before the app: no first-play hints, no analytics, the scene's save, no version number. */
function preparePage(entries) {
  const prefix = "yamanote-line-sugoroku:";
  localStorage.setItem(`${prefix}analytics-opt-out`, "true");
  localStorage.setItem(`${prefix}notice:auto-resume:v1`, "1");
  localStorage.setItem(`${prefix}guide:hints-disabled:v1`, "1");
  for (const [key, value] of Object.entries(entries)) localStorage.setItem(key, value);
  // The trailer speaks of "v2" only, so the number in the corner of the title stays out of the picture.
  addEventListener("DOMContentLoaded", () => {
    document.head.append(Object.assign(document.createElement("style"), { textContent: ".title-ticket__version { visibility: hidden; }" }));
  });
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
    await this.clickBox(this.page.getByRole("button", { name }).first());
  }

  async click(selector) {
    await this.clickBox(this.page.locator(selector));
  }

  /** A real pointer: a synthetic click would leave keyboard focus rings in the picture. */
  async clickBox(locator) {
    const box = await locator.boundingBox();
    await this.page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  }
}

/** Resumes the save, lets the die fall unseen and leaves the game at the ride. `asks`: a held ticket could change the die. */
async function resumeRide(stage, { asks = false } = {}) {
  await resume(stage);
  await stage.press(/サイコロを振る/);
  if (asks) {
    await stage.skipUntil(ROLL_DIALOG);
    await stage.press("そのまま続ける");
    await stage.skipUntil(ROLL_DIALOG, { present: false });
    return;
  }
  await stage.skipUntil(DICE);
  await stage.skipUntil(DICE, { present: false });
}

async function resume(stage) {
  await stage.press("つづきから");
  await stage.settle(5);
}

/** Opens the ticket's card, then uses it for the next turn. */
async function playTicket(stage, name) {
  await stage.record(0.3);
  await stage.press(name);
  await stage.record(1.5);
  await stage.press("使う");
  await stage.record(0.4);
  await stage.press(/この内容で/);
  stage.cue("use");
}

async function pickupScene(stage) {
  await resumeRide(stage);
  await stage.recordUntil(ARRIVAL, { speed: 1.6 });
  await stage.record(0.3);
  await stage.skipUntil(PICKUP);
  stage.cue("pickup");
  await stage.record(0.8, 0.6);
  await stage.recordUntil("text=各停券を手に入れた！", { speed: 1.5 });
  await stage.record(0.9);
}

async function rerollScene(stage) {
  await resume(stage);
  await stage.record(0.2);
  await stage.press(/サイコロを振る/);
  await stage.recordUntil(ROLL_DIALOG, { speed: 1.2 });
  await stage.record(1.1);
  await stage.click(`${ROLL_DIALOG} [data-sign="reroll"]`);
  await stage.record(0.5);
  await stage.click(`${ROLL_DIALOG} .button-primary`);
  stage.cue("again");
  await stage.recordUntil(DICE);
  await stage.recordUntil(DICE, { present: false, speed: 0.9 });
  await stage.recordUntil(ARRIVAL, { speed: 2.2 });
  await stage.record(0.8);
}

async function guideScene(stage) {
  await resume(stage);
  await playTicket(stage, /乗換案内/);
  await stage.skipUntil(DICE);
  await stage.skipUntil(DICE, { present: false });
  await stage.recordUntil(ARRIVAL, { speed: 1.5 });
  // The next line is certain, so the game shows no draw: the panel turns to the Yamanote Line.
  await stage.recordUntil("text=乗換案内を使った", { speed: 1.2 });
  stage.cue("change");
  await stage.record(1.6);
}

async function localScene(stage) {
  await resume(stage);
  await playTicket(stage, /各停券/);
  await stage.recordUntil(".clear-screen", { speed: 1.2 });
  // The item notice covers the heading for a moment.
  await stage.skipUntil(TOAST);
  await stage.skipUntil(TOAST, { present: false, limit: 30 });
  stage.cue("clear");
  await stage.record(2.2);
}

async function chooseGoal(stage, id) {
  await stage.page.locator(GOAL_SELECT).selectOption(id);
}

async function operatorGoalIds(stage) {
  const ids = await stage.page.locator(`${GOAL_SELECT} option`).evaluateAll((options) => options.map(({ value }) => value));
  return ids.slice(1);
}

async function goalsScene(stage) {
  const ids = await operatorGoalIds(stage);
  // Once around unseen, so that every map tile is loaded.
  for (const id of ids) {
    await chooseGoal(stage, id);
    await stage.settle(1);
  }
  await chooseGoal(stage, "yamanote-loop");
  await stage.settle(2);
  await stage.record(1);
  for (const id of ids) {
    await chooseGoal(stage, id);
    // The map flies to the new lines unseen: at this pace it would never arrive.
    await stage.settle(1);
    await stage.record(GOAL_FLIP_SECONDS);
  }
  await stage.record(0.5);
}

async function mapsScene(stage) {
  // The button that opens the map credits; the images print them in full.
  await stage.page.addStyleTag({ content: ".maplibregl-ctrl-attrib { visibility: hidden; }" });
  for (const id of await operatorGoalIds(stage)) {
    await chooseGoal(stage, id);
    await stage.settle(3);
    await stage.page.screenshot({ path: join(stage.directory, `${id}.png`), animations: "allow" });
  }
}

async function metroScene(stage) {
  await resumeRide(stage, { asks: true });
  await stage.recordUntil(ARRIVAL, { speed: 1.6 });
  await stage.record(0.7);
}

async function sotetsuScene(stage) {
  await resumeRide(stage, { asks: true });
  await stage.recordUntil(".clear-screen", { speed: 1.1 });
  stage.cue("clear");
  await stage.record(2.4);
}

async function captureScene(browser, format, scene, save) {
  const directory = join(RAW_DIR, format, scene);
  rmSync(directory, { recursive: true, force: true });
  mkdirSync(directory, { recursive: true });
  const context = await browser.newContext({ ...FORMATS[format], locale: "ja-JP", timezoneId: "Asia/Tokyo" });
  const page = await context.newPage();
  page.on("pageerror", (error) => console.error(`${format}/${scene}: ${error.message}`));
  await context.addInitScript(preparePage, save);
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
  const path = join(ROOT, ".claude/logs/promo-v2/fonts.conf");
  mkdirSync(join(ROOT, ".claude/logs/promo-v2"), { recursive: true });
  const aliases = ["system-ui", "sans-serif", "Arial", "Helvetica"].map((family) =>
    `<match target="pattern"><test name="family"><string>${family}</string></test>` +
    `<edit name="family" mode="assign" binding="strong"><string>Noto Sans JP</string></edit></match>`);
  writeFileSync(path, `<?xml version="1.0"?><!DOCTYPE fontconfig SYSTEM "fonts.dtd"><fontconfig>` +
    `<dir>${resolve(args.fonts)}</dir><cachedir>${join(ROOT, ".claude/logs/promo-v2/font-cache")}</cachedir>${aliases.join("")}</fontconfig>`);
  return path;
}

async function main() {
  // Without the font the app is recorded with no text at all, and nothing else fails.
  if (!args.fonts || !existsSync(join(args.fonts, "NotoSansJP.ttf"))) {
    throw new Error("--fonts <dir> with NotoSansJP.ttf is required (see scripts/promo/README.md)");
  }
  const scenes = pick(args.scenes, SCENES);
  const tasks = pick(args.formats, FORMATS).flatMap((format) =>
    scenes.filter((scene) => SCENES[scene].formats?.includes(format) ?? true).map((scene) => ({ format, scene })));
  if (!args["no-build"]) {
    await build({ root: ROOT, mode: "e2e", logLevel: "error", build: { outDir: APP_DIR, emptyOutDir: true } });
  }
  const saves = await buildSaves(scenes);
  const server = await preview({ root: ROOT, mode: "e2e", logLevel: "error", build: { outDir: APP_DIR },
    preview: { port: PORT, strictPort: true, host: "localhost" } });
  const fonts = fontConfig();
  const workers = Array.from({ length: Math.min(Number(args.jobs), tasks.length) }, async () => {
    const browser = await chromium.launch({ env: { ...process.env, FONTCONFIG_FILE: fonts } });
    for (let task = tasks.shift(); task; task = tasks.shift()) {
      // One failed scene must not throw the others away.
      await captureScene(browser, task.format, task.scene, saves.get(task.scene)).catch((error) => {
        console.error(error.message);
        process.exitCode = 1;
      });
    }
    await browser.close();
  });
  await Promise.all(workers);
  await server.close();
}

await main();
