import type { Page } from "@playwright/test";
import { DEFAULT_GAME_CONFIG } from "../../src/features/game/gameConfig";
import { createItemGame, serializeGame } from "../../src/features/game/engine";
import type { ItemGameState, RailwayNetwork } from "../../src/features/game/engine";
import { coverageId } from "../../src/features/records/coverage";
import { personalBestKey } from "../../src/features/records/playerRecords";
import { RECORDS_STORAGE_KEY } from "../../src/features/records/recordsStore";
import { playTurn } from "./fixtures/productGame";
import { FIXTURE_GAME_SEED, FIXTURE_SCENARIO_TURNS } from "./fixtures/seeds";
import { expect, test } from "./fixtures";
import { expectWithinFirstScreen } from "./clear-replay-share-support";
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
  await expect(clear.locator(".clear-screen__record")).toHaveText(/^はじめての記録です！実績を\d+個達成！$/);
  const achieved = clear.getByRole("list", { name: "新しい実績" }).getByRole("listitem");
  await expect(achieved.first()).toHaveText("はじめての一周");
  const achievedCount = await achieved.count();
  await expect(clear.getByRole("region", { name: "記録" })).toContainText(/はじめて乗った区間は\d+、制覇率は\d+\.\d%です。/);
  await page.screenshot({ path: `${SCREENSHOT_DIRECTORY}/records-clear.png` });

  await page.reload();
  await page.getByRole("button", { name: "記録", exact: true }).click();
  await expect(bests(page)).toHaveText([`${TURNS}ターン`, "1回"]);
  await expect(page.locator("#records-achievements")).toHaveText(`実績${achievedCount}/23`);
  await expect(page.locator(".achievement--achieved")).toHaveCount(achievedCount);
});

test("the longest record line leaves the clear screen's buttons on the first phone screen", { tag: "@layout" }, async ({ page, railwayBundle }) => {
  await loadSave(page, gameAfter(TURNS - 1, railwayBundle.network));
  const best = { clears: 9, bestTurns: 1_234, lastClear: null };
  await page.evaluate(([key, value]) => localStorage.setItem(key!, value!),
    [RECORDS_STORAGE_KEY, JSON.stringify({ version: 1, bests: { [personalBestKey("tokyo-suburban", DEFAULT_GAME_CONFIG.rulesetVersion)]: best } })]);
  await page.setViewportSize(VIEWPORTS[0]);
  await page.reload();
  await page.getByRole("button", { name: /^つづきから/ }).click();
  await rollOnce(page);
  const clear = page.getByRole("region", { name: "クリア！" });
  await expect(clear.locator(".clear-screen__record")).toHaveText(/^最短記録を更新！（これまで 1,234ターン）実績を\d+個達成！$/);
  await expect(clear.locator(".clear-screen__summary")).toBeHidden();
  for (const name of ["もう一度遊ぶ", "タイトルへ"]) {
    await expectWithinFirstScreen(clear, clear.getByRole("button", { name, exact: true }), name);
  }
  await page.screenshot({ path: `${SCREENSHOT_DIRECTORY}/records-clear-320x568.png` });
  await clear.getByRole("list", { name: "新しい実績" }).scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${SCREENSHOT_DIRECTORY}/records-clear-achievements-320x568.png` });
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
    const overflow = await card.evaluate((element) => Math.max(...[element, ...element.querySelectorAll(".records-screen__body, dd, .achievement, .achievement > *")]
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

test.describe("with the shipped lines", () => {
  test.use({ dataset: "real" });

  test("coverage opens by operator and fits every line name", { tag: "@layout" }, async ({ page, railwayBundle }) => {
    // Every line name of every operator is measured.
    test.slow();
    const segmentIds = [...railwayBundle.network.segmentsById.values()]
      .filter(({ serviceId, from, to }) => (serviceId === "metro-ginza" || serviceId === "jr-yamanote") || (serviceId.startsWith("jr-") && from < to && from < "k"))
      .map(({ id }) => coverageId(id));
    await openTitle(page);
    await page.evaluate(([key, value]) => localStorage.setItem(key!, value!), [RECORDS_STORAGE_KEY, JSON.stringify({ version: 1, bests: {}, segmentIds })]);
    await page.reload();
    await page.getByRole("button", { name: "記録", exact: true }).click();
    const operators = page.locator(".coverage__operators summary");
    await expect(operators).toHaveCount(65);
    await expect(page.locator(".coverage__lines").first()).toBeHidden();
    for (const operator of await operators.all()) {
      await operator.focus();
      await page.keyboard.press("Enter");
    }
    await expect(page.locator(".coverage__lines > li")).toHaveCount(258);
    await expect(page.locator(".coverage__lines > li").filter({ has: page.getByText("山手線", { exact: true }) })).toContainText("踏破30/30");
    for (const viewport of VIEWPORTS) {
      await page.setViewportSize(viewport);
      const clipped = await page.locator(".records-screen__body, .coverage__row, .coverage__row .line-badge__name")
        .evaluateAll((nodes) => nodes.filter((node) => node.scrollWidth > node.clientWidth && getComputedStyle(node).display !== "inline").length);
      expect(clipped, `${viewport.width}x${viewport.height}`).toBe(0);
      expect(await operators.evaluateAll((rows) => Math.min(...rows.map((row) => row.getBoundingClientRect().height)))).toBeGreaterThanOrEqual(44);
      await page.locator("#records-coverage").evaluate((heading) => heading.scrollIntoView());
      await page.screenshot({ path: `${SCREENSHOT_DIRECTORY}/coverage-${viewport.width}x${viewport.height}.png` });
    }
  });
});
