import type { Page } from "@playwright/test";
import { goalChoiceKey } from "../../src/features/editions/goalChoice";
import { LINE_GOALS } from "../../src/features/editions/lineGoals";
import { OPERATOR_GOALS } from "../../src/features/editions/operatorGoals";
import { serializeGame } from "../../src/features/game/engine";
import { DEFAULT_GAME_CONFIG } from "../../src/features/game/gameConfig";
import { networkFromData } from "../../src/features/game/networkFromData";
import type { GameConfig } from "../../src/types/network";
import type { RailwayBundle } from "./fixtures/bundle";
import { createGame, playTurn } from "./fixtures/productGame";
import { OPERATOR_GOAL_SCENARIO_TURNS, OPERATOR_GOAL_SEED } from "./fixtures/seeds";
import { expect, test } from "./fixtures";
import {
  EDITION_ID, openGameMenu, openTitle, operatorSaveKey, panelStat, readMap, readSave, returnToTitle, rollOnce,
  SAVE_STORAGE_KEY, startNewGame, titleScreen,
} from "./support/app";

// A goal other than the lap (Issue #239) on the shipped data. A turn takes about a second there in a
// software-rendered browser, so games start from a save; full-game.spec.ts rolls a whole one.

const TURNS = OPERATOR_GOAL_SCENARIO_TURNS.completed;
const SAVED_TURNS = 3;
const LAP_ID = "yamanote-loop";
const SOTETSU = OPERATOR_GOALS.find(({ id }) => id === "sotetsu")!;
const SECTIONS = 26;
const OSAKA_LOOP = LINE_GOALS.find(({ id }) => id === "osaka-loop")!;
const OSAKA_SECTIONS = 19;

test.use({ dataset: "real", gameSeed: OPERATOR_GOAL_SEED });

/** The game of the seed, turn by turn, until `stop`. */
function playUntil(bundle: RailwayBundle, config: GameConfig, stop: (next: ReturnType<typeof createGame>) => boolean) {
  const built = networkFromData(bundle.data, config);
  if (!built.ok) throw new Error(built.reason);
  let game = createGame(config, OPERATOR_GOAL_SEED, built.network);
  let next = game;
  while (!stop(next)) {
    game = next;
    next = playTurn(game, built.network).state;
  }
  return { before: game, game: next };
}

/** What the engine makes of the seed after `turns` turns. */
function gameAfter(bundle: RailwayBundle, turns: number, config: GameConfig = SOTETSU.config) {
  return playUntil(bundle, config, ({ turn }) => turn >= turns).game;
}

/** Puts values in storage before the app first reads it; later loads keep what the app wrote. */
async function store(page: Page, entries: Record<string, string>): Promise<void> {
  await page.addInitScript((values) => {
    for (const [key, value] of Object.entries(values)) if (localStorage.getItem(key) === null) localStorage.setItem(key, value);
  }, entries);
}

function goalPicker(page: Page) {
  return titleScreen(page).getByRole("combobox", { name: "目標", exact: true });
}

test("a goal chosen on the title starts a game of its own and leaves the lap's alone", async ({ page, railwayBundle }) => {
  const lap = serializeGame(gameAfter(railwayBundle, 1, DEFAULT_GAME_CONFIG));
  await store(page, { [SAVE_STORAGE_KEY]: lap });
  await openTitle(page);
  await expect(titleScreen(page).getByRole("button", { name: /^つづきから/ })).toBeVisible();
  await goalPicker(page).selectOption(SOTETSU.id);
  await expect(titleScreen(page).getByRole("button", { name: /^つづきから/ })).toHaveCount(0);

  await startNewGame(page);
  await expect(panelStat(page, "現在駅")).toHaveText("横浜");
  await expect(panelStat(page, "踏破区間")).toHaveText(`0/${SECTIONS}`);
  await rollOnce(page);
  expect(await readSave(page)).toEqual(gameAfter(railwayBundle, 1));
  expect(await page.evaluate((key) => localStorage.getItem(key), SAVE_STORAGE_KEY)).toBe(lap);

  await openGameMenu(page);
  await returnToTitle(page);
  await goalPicker(page).selectOption(LAP_ID);
  await titleScreen(page).getByRole("button", { name: /^つづきから .+・2ターン目・踏破 \d+\/30$/ }).click();
  await expect(panelStat(page, "ターン数")).toHaveText("1");
  await expect(panelStat(page, "踏破区間")).toHaveText(/\/30$/);
});

test("the goal and its game are back after a reload, with its own sections on the map", async ({ page, railwayBundle }) => {
  await store(page, { [operatorSaveKey(SOTETSU.id)]: serializeGame(gameAfter(railwayBundle, SAVED_TURNS)) });
  await openTitle(page);
  await goalPicker(page).selectOption(SOTETSU.id);
  await page.reload();
  await expect(goalPicker(page)).toHaveValue(SOTETSU.id);
  await titleScreen(page).getByRole("button", { name: new RegExp(`^つづきから .+・${SAVED_TURNS + 1}ターン目・踏破 \\d+/${SECTIONS}$`) }).click();
  await expect(panelStat(page, "ターン数")).toHaveText(String(SAVED_TURNS));
  await expect.poll(async () => (await readMap(page))?.completedFilterIds.length).toBeGreaterThan(0);
  expect((await readMap(page))!.completedFilterIds.filter((id) => !id.startsWith("sotetsu-"))).toEqual([]);
  await rollOnce(page);
  expect(await readSave(page)).toEqual(gameAfter(railwayBundle, SAVED_TURNS + 1));
});

test("the last section clears the goal where it is, and is recorded apart from the lap", async ({ page, railwayBundle }) => {
  await store(page, {
    [operatorSaveKey(SOTETSU.id)]: serializeGame(gameAfter(railwayBundle, TURNS - 1)),
    [goalChoiceKey(EDITION_ID)]: SOTETSU.id,
  });
  await openTitle(page);
  await titleScreen(page).getByRole("button", { name: /^つづきから/ }).click();
  const clear = page.getByRole("region", { name: "クリア！" });
  await rollOnce(page);
  await expect(clear).toBeVisible();
  const cleared = gameAfter(railwayBundle, TURNS);
  expect(cleared.currentStationId).not.toBe(SOTETSU.config.startStationId);
  expect(await readSave(page)).toEqual(cleared);
  await expect(clear).toContainText(`相鉄の全${SECTIONS}区間を踏破しました。`);
  await expect(clear.locator("dl dt + dd").first()).toHaveText(`${TURNS}ターン`);
  await expect(clear.locator(".clear-screen__record")).toHaveText(/^はじめての記録です！/);

  await page.reload();
  await expect(titleScreen(page).getByRole("button", { name: `クリア結果を見る ${TURNS}ターンでクリア` })).toBeVisible();
  await goalPicker(page).selectOption(LAP_ID);
  await page.getByRole("button", { name: "記録", exact: true }).click();
  await expect(page.locator(".records-screen__bests dd")).toHaveText(["—", "0回"]);
  await expect(page.locator(".records-screen__other-goals")).toContainText(`相鉄最短${TURNS}ターン・1回`);
  await expect(page.locator(".achievement--achieved").filter({ hasText: "はじめての一周" })).toHaveCount(0);
});

test("a lap of the Osaka Loop ends at Osaka and is no lap of the Yamanote Line", { tag: "@layout" }, async ({ page, railwayBundle }) => {
  const { before, game: cleared } = playUntil(railwayBundle, OSAKA_LOOP.config, ({ status }) => status === "completed");
  await store(page, {
    [operatorSaveKey(OSAKA_LOOP.id)]: serializeGame(before),
    [goalChoiceKey(EDITION_ID)]: OSAKA_LOOP.id,
  });
  await openTitle(page);
  await titleScreen(page).getByRole("button", { name: /^つづきから/ }).click();
  await rollOnce(page);
  const clear = page.getByRole("region", { name: "クリア！" });
  await expect(clear).toBeVisible();
  await expect(clear).toContainText(`大阪環状線の外回り全${OSAKA_SECTIONS}区間を踏破し、大阪に戻りました。`);
  await expect(clear.locator("dl dt + dd").first()).toHaveText(`${cleared.turn}ターン`);
  expect(await readSave(page)).toEqual(cleared);

  await page.reload();
  await page.getByRole("button", { name: "記録", exact: true }).click();
  await expect(page.locator(".achievement--achieved").filter({ hasText: "はじめての一周" })).toHaveCount(0);
});
