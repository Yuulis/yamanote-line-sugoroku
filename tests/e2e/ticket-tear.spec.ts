import type { Page } from "@playwright/test";
import { DEFAULT_GAME_CONFIG } from "../../src/features/game/gameConfig";
import { createItemGame, playItemTurn, serializeGame } from "../../src/features/game/engine";
import { expect, test } from "./fixtures";
import { FIXTURE_GAME_SEED } from "./fixtures/seeds";
import { gamePanel, openTitle, writeSaveText } from "./support/app";

declare global {
  interface Window { __ticketTears?: string[] }
}

test.use({ dataset: "fixture", reducedMotion: "no-preference" });

/** Note every torn ticket as it is added, so a slow machine cannot miss a short animation. */
async function recordTears(page: Page): Promise<void> {
  await page.evaluate(() => {
    window.__ticketTears = [];
    new MutationObserver((records) => {
      for (const node of records.flatMap((record) => [...record.addedNodes])) {
        if (node instanceof HTMLElement && node.className === "ticket-tear") window.__ticketTears?.push(node.dataset.direction ?? "");
      }
    }).observe(document.body, { childList: true });
  });
}

const tears = (page: Page) => page.evaluate(() => window.__ticketTears);

test("starting a game tears the ticket along its line and leaves nothing behind", { tag: "@layout" }, async ({ page }) => {
  for (const [viewport, direction] of [
    [{ width: 1280, height: 800 }, "horizontal"],
    [{ width: 390, height: 844 }, "vertical"],
  ] as const) {
    await page.setViewportSize(viewport);
    await openTitle(page);
    await recordTears(page);
    await page.getByRole("button", { name: "はじめから", exact: true }).click();
    await expect(gamePanel(page)).toBeVisible();
    await expect.poll(() => tears(page)).toEqual([direction]);
    await expect(page.locator(".ticket-tear")).toHaveCount(0);
  }
});

test("a cancelled overwrite keeps the ticket whole; the confirmed one tears it", async ({ page, railwayBundle }) => {
  const played = playItemTurn(createItemGame(DEFAULT_GAME_CONFIG, FIXTURE_GAME_SEED, railwayBundle.network), {}, railwayBundle.network).state;
  await page.goto("/");
  await writeSaveText(page, serializeGame(played));
  await page.reload();
  await recordTears(page);
  const start = page.getByRole("button", { name: "はじめから", exact: true });
  await start.click();
  await page.getByRole("button", { name: "キャンセル", exact: true }).click();
  await expect(start).toBeVisible();
  expect(await tears(page)).toEqual([]);

  await start.click();
  await page.getByRole("button", { name: "新しく始める", exact: true }).click();
  await expect(gamePanel(page)).toBeVisible();
  expect(await tears(page)).toEqual(["horizontal"]);
});

test.describe("first play", () => {
  test.use({ firstPlayGuideSeen: false, firstTurnNoticeSeen: false });
  test("the guide waits until the torn ticket is gone", async ({ page }) => {
    await openTitle(page);
    await page.evaluate(() => {
      window.__ticketTears = [];
      new MutationObserver((records) => {
        const shown = records.flatMap((record) => [...record.addedNodes])
          .some((node) => node instanceof HTMLElement && node.matches(".first-play-hint"));
        if (shown) window.__ticketTears?.push(document.querySelector(".ticket-tear") ? "covered" : "clear");
      }).observe(document.body, { childList: true, subtree: true });
    });
    await page.getByRole("button", { name: "はじめから", exact: true }).click();
    await expect(page.locator(".first-play-hint")).toBeVisible();
    expect(await tears(page)).toEqual(["clear"]);
  });
});

test.describe("reduced motion", () => {
  test.use({ reducedMotion: "reduce" });
  test("the game starts without the animation", async ({ page }) => {
    await openTitle(page);
    await recordTears(page);
    await page.getByRole("button", { name: "はじめから", exact: true }).click();
    await expect(gamePanel(page)).toBeVisible();
    expect(await tears(page)).toEqual([]);
  });
});
