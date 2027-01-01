import type { Page } from "@playwright/test";
import { expect } from "../fixtures";
import { diceReady, gamePanel, openTitle } from "./app";
import type { TestRoom } from "./rooms";

export const OTHERS = ["けんた", "ミナ", "そら"];

/** A game of four in which only this page answers by itself. */
export async function startGameOfFour(page: Page, server: TestRoom, name = "あおい", others: readonly string[] = OTHERS): Promise<void> {
  await server.serve(page);
  await openTitle(page);
  await page.getByRole("button", { name: /みんなで遊ぶ/ }).click();
  await page.getByRole("textbox", { name: /^プレイヤー名/ }).fill(name);
  await page.getByRole("button", { name: "ルームを作成" }).click();
  await expect(page.getByRole("heading", { name: "参加者 1 / 4人" })).toBeVisible();
  for (const other of others) server.addPlayer(other);
  await page.getByRole("button", { name: "4人で出発" }).click();
  await expect(gamePanel(page)).toBeVisible();
  // One tag at the start; as many as stations when the game begins near its end.
  await expect(page.locator(".piece-tag")).not.toHaveCount(0);
}

export async function rollWithEverybody(page: Page, server: TestRoom): Promise<void> {
  await diceReady(page).click();
  await expect.poll(() => server.waiting.length).toBe(OTHERS.length);
  server.timeLimitPasses();
}
