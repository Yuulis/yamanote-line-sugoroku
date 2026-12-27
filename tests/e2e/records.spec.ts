import type { Page } from "@playwright/test";
import { DEFAULT_GAME_CONFIG } from "../../src/features/game/gameConfig";
import { createItemGame, serializeGame } from "../../src/features/game/engine";
import type { ItemGameState, RailwayNetwork } from "../../src/features/game/engine";
import { playTurn } from "./fixtures/productGame";
import { FIXTURE_GAME_SEED, FIXTURE_SCENARIO_TURNS } from "./fixtures/seeds";
import { expect, test } from "./fixtures";
import { openTitle, rollOnce, titleScreen, writeSaveText } from "./support/app";

const TURNS = FIXTURE_SCENARIO_TURNS.completed;
/** Git-ignored; for looking at the result. */
const SCREENSHOT_DIRECTORY = ".claude/logs/screenshots";
const VIEWPORTS = [{ width: 320, height: 568 }, { width: 568, height: 320 }, { width: 667, height: 375 }, { width: 1280, height: 800 }] as const;

test.use({ dataset: "fixture" });

/** The fixture game stopped after `turns` turns. */
function gameAfter(turns: number, network: RailwayNetwork): ItemGameState {
  let game = createItemGame(DEFAULT_GAME_CONFIG, FIXTURE_GAME_SEED, network);
  while (game.turn < turns) game = playTurn(game, network).state;
  return game;
}

async function loadSave(page: Page, game: ItemGameState): Promise<void> {
  await openTitle(page);
  await writeSaveText(page, serializeGame(game));
  await page.reload();
  await expect(titleScreen(page)).toBeVisible();
}

function bests(page: Page) {
  return page.locator(".records-screen__bests dd");
}

test("a resumed game is recorded when it is cleared, once", async ({ page, railwayBundle }) => {
  await loadSave(page, gameAfter(TURNS - 1, railwayBundle.network));
  await page.getByRole("button", { name: "記録", exact: true }).click();
  await expect(bests(page)).toHaveText(["—", "0回"]);
  await page.getByRole("button", { name: "タイトルへ戻る" }).click();

  await page.getByRole("button", { name: /^つづきから/ }).click();
  await rollOnce(page);
  const clear = page.getByRole("region", { name: "クリア！" });
  await expect(clear.locator(".clear-screen__record")).toHaveText("はじめての記録です！");
  await page.screenshot({ path: `${SCREENSHOT_DIRECTORY}/records-clear.png` });

  await page.reload();
  await page.getByRole("button", { name: "記録", exact: true }).click();
  await expect(bests(page)).toHaveText([`${TURNS}ターン`, "1回"]);
});

test("records can be read and erased at every size", { tag: "@layout" }, async ({ page, railwayBundle }) => {
  await loadSave(page, gameAfter(TURNS, railwayBundle.network));
  const guides = page.locator(".title-ticket__guides");
  for (const viewport of VIEWPORTS) {
    await page.setViewportSize(viewport);
    const fits = await guides.evaluate((row) => [row, ...row.children].every((node) => node.scrollWidth <= node.clientWidth)
      && new Set([...row.children].map((node) => node.getBoundingClientRect().height)).size === 1);
    expect(fits, `${viewport.width}x${viewport.height}`).toBe(true);
    await page.screenshot({ path: `${SCREENSHOT_DIRECTORY}/records-title-${viewport.width}x${viewport.height}.png` });
  }
  await page.getByRole("button", { name: "記録", exact: true }).click();
  const card = page.locator(".title-screen__card");
  for (const viewport of VIEWPORTS) {
    await page.setViewportSize(viewport);
    await expect(card.getByRole("button", { name: "タイトルへ戻る" })).toBeInViewport({ ratio: 1 });
    const overflow = await card.evaluate((element) => Math.max(...[element, ...element.querySelectorAll(".records-screen__body, dd")]
      .map((node) => node.scrollWidth - node.clientWidth)));
    expect(overflow).toBeLessThanOrEqual(0);
    await card.getByRole("button", { name: "記録をすべて消す" }).scrollIntoViewIfNeeded();
    // The scroll position is a whole pixel, the button's is not.
    await expect(card.getByRole("button", { name: "記録をすべて消す" })).toBeInViewport({ ratio: 0.95 });
    await card.locator(".records-screen__body").evaluate((body) => { body.scrollTop = 0; });
    await page.screenshot({ path: `${SCREENSHOT_DIRECTORY}/records-${viewport.width}x${viewport.height}.png` });
  }
  await card.getByRole("button", { name: "記録をすべて消す" }).click();
  await page.keyboard.press("Escape");
  await expect(bests(page)).toHaveText([`${TURNS}ターン`, "1回"]);
  await card.getByRole("button", { name: "記録をすべて消す" }).click();
  await page.getByRole("button", { name: "消す", exact: true }).click();
  await expect(bests(page)).toHaveText(["—", "0回"]);

  // The finished save is still on the title; it must not come back as a record.
  await page.reload();
  await page.getByRole("button", { name: "記録", exact: true }).click();
  await expect(bests(page)).toHaveText(["—", "0回"]);
});
