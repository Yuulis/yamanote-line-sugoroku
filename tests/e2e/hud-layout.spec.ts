import type { Page } from "@playwright/test";
import { createItemGame, playItemTurn, resolveItemDiscard, serializeGame } from "../../src/features/game/engine";
import { ITEM_GAME_CONFIG } from "../../src/features/game/gameConfig";
import type { ItemGameState } from "../../src/types/network";
import { expect, test } from "./fixtures";
import type { RailwayBundle } from "./fixtures/bundle";
import { longestRideState } from "./support/textWrappingState";
import { openPopulatedResult, populatedResultState } from "./support/turnResult";
import { closeGameLog, diceButton, gamePanel, openGameLog, openTitle, panelStat, rollOnce, startNewGame, writeSaveText } from "./support/app";

// Real data: its long line names are what overflow the phone value columns.
test.use({ dataset: "real", reducedMotion: "reduce" });

interface DicePosition {
  state: string;
  offset: number;
  viewportY: number;
}

async function measureDice(page: Page, state: string): Promise<DicePosition> {
  await expect(diceButton(page)).toHaveText("サイコロを振る");
  return page.evaluate((label) => {
    const panel = document.querySelector<HTMLElement>(".game-panel");
    const button = document.querySelector<HTMLElement>(".game-panel__roll");
    if (!panel || !button) throw new Error("HUD panel or dice button is missing");
    const body = panel.querySelector<HTMLElement>(".game-panel__body");
    if (panel.scrollTop !== 0 || body?.scrollTop !== 0) throw new Error("HUD panel scrolled before measuring");
    const panelY = panel.getBoundingClientRect().y;
    const buttonY = button.getBoundingClientRect().y;
    return { state: label, offset: buttonY - panelY, viewportY: buttonY };
  }, state);
}

async function restore(page: Page, game: ItemGameState): Promise<void> {
  await page.goto("/");
  await writeSaveText(page, serializeGame(game));
  await page.reload();
  await page.getByRole("button", { name: /つづきから/ }).click();
  await expect(gamePanel(page)).toBeVisible();
}

function gameWithActiveSuspension(bundle: RailwayBundle): ItemGameState {
  for (let seedValue: number = 0; seedValue < 128; seedValue += 1) {
    const seed: string = seedValue.toString(16).padStart(32, "0");
    let game: ItemGameState = createItemGame(ITEM_GAME_CONFIG, seed, bundle.network);
    for (let turnIndex: number = 0; turnIndex < 40 && game.status === "playing"; turnIndex += 1) {
      const result = playItemTurn(game, {}, bundle.network).state;
      game = result.pending?.kind === "discard"
        ? resolveItemDiscard(result, result.pending.item.id).state
        : result;
      const activeEffects: number = game.effects.delayDueTurns.filter((dueTurn) => dueTurn > game.turn).length
        + game.effects.suspensions.filter((entry) => entry.expiresTurn > game.turn).length;
      const activeSuspension: boolean = game.effects.suspensions.some((entry) => entry.expiresTurn > game.turn);
      if (activeSuspension && activeEffects >= 2) return game;
    }
  }
  throw new Error("No deterministic fixture seed produced two active effects including a suspension");
}

test("keeps the dice button at one HUD position across variable content and save states", { tag: "@layout" }, async ({ page, railwayBundle }, testInfo) => {
  await openTitle(page);
  await startNewGame(page);
  const positions: DicePosition[] = [await measureDice(page, "turn 0")];

  await rollOnce(page);
  positions.push(await measureDice(page, "after roll"));
  if (testInfo.project.name === "phone-chromium") {
    await openGameLog(page);
    const fullRoll = panelStat(page, "出目");
    await expect(fullRoll).toContainText("駅移動");
    const shownRoll = gamePanel(page).locator(".turn-log__roll");
    await expect(shownRoll).toBeInViewport();
    await expect.poll(() => shownRoll.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
    await closeGameLog(page);
    await expect.poll(() => gamePanel(page).evaluate((element) => element.scrollTop)).toBe(0);
  }

  await page.evaluate(() => {
    const storage = Storage.prototype as Storage & { originalSetItem?: Storage["setItem"] };
    storage.originalSetItem = storage.setItem;
    storage.setItem = function (key: string, value: string): void {
      if (key.includes("save")) throw new Error("quota");
      storage.originalSetItem?.call(this, key, value);
    };
  });
  await diceButton(page).click();
  await expect(page.locator(".game-panel__save--warning")).toContainText("失敗");
  await expect(page.locator(".game-panel__save--warning")).toBeVisible();
  await expect(diceButton(page)).toHaveText("サイコロを振る");
  positions.push(await measureDice(page, "failed save"));
  await page.evaluate(() => {
    const storage = Storage.prototype as Storage & { originalSetItem?: Storage["setItem"] };
    if (storage.originalSetItem) storage.setItem = storage.originalSetItem;
    delete storage.originalSetItem;
  });
  await diceButton(page).click();
  await expect(page.locator(".game-panel__save")).toContainText("自動保存済み");
  await expect(diceButton(page)).toHaveText("サイコロを振る");
  // Saving works again: the warning leaves the panel and only the menu states the saved state.
  await expect(page.locator(".game-panel__save--warning")).toHaveCount(0);
  positions.push(await measureDice(page, "saved"));

  const effectSave: ItemGameState = gameWithActiveSuspension(railwayBundle);
  await restore(page, effectSave);
  await expect(gamePanel(page).locator(".effect-chip").filter({ hasText: "運休" }).first()).toBeVisible();
  expect(await gamePanel(page).locator(".effect-chip").count()).toBeGreaterThanOrEqual(2);
  positions.push(await measureDice(page, "two active effect chips with suspension"));

  const longRide: ItemGameState = longestRideState(railwayBundle).game;
  await restore(page, longRide);
  const ride = panelStat(page, "乗車中");
  if (testInfo.project.name === "phone-chromium") {
    // The full name stays in the DOM and title; the strip shrinks it and may paint two lines.
    await expect.poll(() => ride.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
    // The display name can differ from the raw service name; any truncation is CSS-only, so the span keeps the
    // whole name as text and title.
    const shownName: string = (await ride.textContent()) ?? "";
    expect(shownName.length).toBeGreaterThan(0);
    await expect(ride).toHaveAttribute("title", shownName);
  }
  positions.push(await measureDice(page, "long ride name"));

  const offsets: number[] = positions.map((position) => position.offset);
  const viewportYs: number[] = positions.map((position) => position.viewportY);
  expect(offsets.every((value) => Math.abs(value - offsets[0]!) <= 1), JSON.stringify(positions)).toBe(true);
  expect(viewportYs.every((value) => Math.abs(value - viewportYs[0]!) <= 1), JSON.stringify(positions)).toBe(true);
  testInfo.annotations.push({ type: "dice-positions", description: JSON.stringify(positions) });
});

test("the dice keep one position while items, a chosen item and a log come and go", { tag: "@layout" }, async ({ page, railwayBundle }, testInfo) => {
  // Each state differs in what surrounds the dice: inventory, chosen item, effects, save warning, previous turn.
  const populated = populatedResultState(railwayBundle.network);
  await openTitle(page);
  await startNewGame(page);
  const box = async (): Promise<{ x: number; y: number; width: number; height: number }> => {
    const rect = await diceButton(page).boundingBox();
    if (!rect) throw new Error("The dice button has no box");
    return rect;
  };
  const states: { state: string; rect: Awaited<ReturnType<typeof box>> }[] = [{ state: "new game", rect: await box() }];
  await restore(page, populated.state);
  states.push({ state: "inventory", rect: await box() });
  await openPopulatedResult(page, populated);
  await expect(gamePanel(page).locator(".item-staged-summary")).toBeVisible();
  await expect(gamePanel(page).locator(".game-panel__save--warning")).toBeVisible();
  states.push({ state: "items, effects, chosen item and failed save", rect: await box() });
  if (testInfo.project.name === "phone-chromium") {
    await openGameLog(page);
    states.push({ state: "open log", rect: await box() });
  }
  for (const { state, rect } of states) {
    for (const key of ["x", "y", "width", "height"] as const) {
      expect(Math.abs(rect[key] - states[0]!.rect[key]), `${state}: ${key} ${JSON.stringify(states)}`).toBeLessThanOrEqual(1);
    }
  }
});

test("fits both action labels on one line from phone to compact landscape", { tag: "@layout" }, async ({ page }) => {
  await openTitle(page);
  await startNewGame(page);
  const actions = gamePanel(page).locator(".game-panel__actions");
  const viewports = [
    { width: 320, height: 568 },
    { width: 320, height: 720 },
    { width: 390, height: 844 },
    { width: 640, height: 400 },
    { width: 667, height: 375 },
  ];

  for (const viewport of viewports) {
    await page.setViewportSize(viewport);
    const measureLabels = async () => actions.locator("button").evaluateAll((buttons) => buttons.map((button) => {
      const range = document.createRange();
      range.selectNodeContents(button.querySelector("span")!);
      return {
        text: button.textContent?.trim(),
        widthFits: button.scrollWidth <= button.clientWidth,
        lines: new Set([...range.getClientRects()].map((rect) => Math.round(rect.top))).size,
      };
    }));
    const labels = await measureLabels();
    expect(labels.map(({ text }) => text)).toEqual(["サイコロを振る", "スキップ"]);
    expect(labels.every(({ widthFits, lines }) => widthFits && lines === 1), `${viewport.width}x${viewport.height}: ${JSON.stringify(labels)}`).toBe(true);
    expect(await actions.evaluate((element) => getComputedStyle(element).height)).toBe("52px");
    // The dice take the row; skip keeps a fixed column of its own.
    const columns = await actions.evaluate((element) => getComputedStyle(element).gridTemplateColumns.split(" ").map(Number.parseFloat));
    expect(columns).toHaveLength(2);
    expect(columns[1]).toBe(64);
    expect(columns[0]!).toBeGreaterThan(columns[1]! * 2);
  }
  await expect(actions.getByRole("button", { name: "演出をスキップ", exact: true })).toBeDisabled();
});
