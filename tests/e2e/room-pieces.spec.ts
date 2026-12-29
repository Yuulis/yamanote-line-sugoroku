import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { diceReady, gamePanel, openTitle, panelStat, startNewGame } from "./support/app";
import { TestRoom } from "./support/rooms";

const OTHERS = ["けんた", "ミナ", "そら"];
const tags = (page: Page) => page.locator(".piece-tag");
const ownPiece = (page: Page) => page.locator("[data-map-position-marker]");

/** A game of four in which only this page answers by itself. */
async function startGameOfFour(page: Page, server: TestRoom): Promise<void> {
  await server.serve(page);
  await openTitle(page);
  await page.getByRole("button", { name: /みんなで遊ぶ/ }).click();
  await page.getByRole("textbox", { name: /^名前/ }).fill("あおい");
  await page.getByRole("button", { name: "部屋を立てる" }).click();
  await expect(page.getByRole("heading", { name: "参加者 1 / 4人" })).toBeVisible();
  for (const name of OTHERS) server.addPlayer(name);
  await page.getByRole("button", { name: "4人で出発" }).click();
  await expect(gamePanel(page)).toBeVisible();
  await expect(tags(page)).toHaveCount(1);
}

async function rollWithEverybody(page: Page, server: TestRoom): Promise<void> {
  await diceReady(page).click();
  await expect.poll(() => server.waiting.length).toBe(OTHERS.length);
  server.timeLimitPasses();
}

test("four at one station stay apart, and a press tells the names", { tag: "@layout" }, async ({ page, railwayBundle }) => {
  await startGameOfFour(page, new TestRoom(railwayBundle.network));
  const { width, height } = page.viewportSize()!;
  for (const viewport of [{ width, height }, { width: height, height: width }]) {
    await page.setViewportSize(viewport);
    await expect(async () => {
      const tag = (await tags(page).boundingBox())!;
      const own = (await ownPiece(page).boundingBox())!;
      expect(tag.x).toBeGreaterThanOrEqual(0);
      expect(tag.x + tag.width).toBeLessThanOrEqual(viewport.width);
      expect(tag.y).toBeGreaterThanOrEqual(0);
      expect(tag.y + tag.height).toBeLessThan(own.y);
      expect(Math.abs(tag.x + tag.width / 2 - (own.x + own.width / 2))).toBeLessThan(2);
    }).toPass();
  }
  await expect(page.getByRole("button", { name: "けんたさん、ミナさん、そらさん：新橋" })).toBeVisible();
  await tags(page).click();
  for (const name of OTHERS) await expect(tags(page).getByText(name, { exact: true })).toBeVisible();
  // The station below was not pressed.
  await expect(page.locator(".maplibregl-popup")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(tags(page).getByText(OTHERS[0]!)).toHaveCount(0);
});

test("a game alone keeps its map", async ({ page }) => {
  await openTitle(page);
  await startNewGame(page);
  await expect(page.locator("[data-map-heading-marker]")).toBeVisible();
  await expect(ownPiece(page)).toHaveCount(0);
  await expect(tags(page)).toHaveCount(0);
});

test("without motion everybody is there at once", async ({ page, railwayBundle }) => {
  const server = new TestRoom(railwayBundle.network);
  await startGameOfFour(page, server);
  await rollWithEverybody(page, server);
  await expect(panelStat(page, "ターン数")).toHaveText("1");
  await expect(page.getByRole("button", { name: /^けんたさん.*：(?!新橋|移動中)/ })).toBeVisible();
});

test.describe("with motion", () => {
  test.use({ reducedMotion: "no-preference" });

  test("everybody rides at the same time, and nobody comes after the own piece", async ({ page, railwayBundle }) => {
    const server = new TestRoom(railwayBundle.network);
    await startGameOfFour(page, server);
    await page.evaluate(() => {
      const seen: { riding: number; ownRides: boolean; at: (string | null)[] }[] = [];
      Object.assign(window, { seen });
      const look = () => {
        const at = [...document.querySelectorAll(".piece-tag")].map((tag) => tag.getAttribute("aria-label"));
        seen.push({
          riding: at.filter((label) => label?.endsWith("移動中")).length, at,
          ownRides: document.body.textContent!.includes("移動中…"),
        });
        requestAnimationFrame(look);
      };
      look();
    });
    await rollWithEverybody(page, server);
    await expect(diceReady(page)).toBeVisible({ timeout: 15_000 });
    const seen = await page.evaluate(() => (window as unknown as { seen: { riding: number; ownRides: boolean; at: string[] }[] }).seen);
    expect(Math.max(...seen.map(({ riding }) => riding))).toBe(3);
    const lastRide = seen.findLastIndex(({ riding }) => riding > 0);
    expect(seen[lastRide + 1]).toMatchObject({ riding: 0, ownRides: true });
    // Until the ride begins they are all where they were.
    const firstRide = seen.findIndex(({ riding }) => riding > 0);
    expect(seen[firstRide]).toMatchObject({ riding: 3, ownRides: true });
    expect(new Set(seen.slice(0, firstRide).map(({ at }) => at.join()))).toEqual(new Set(["けんたさん、ミナさん、そらさん：新橋"]));
  });

  test("skipping puts everybody at their destination", async ({ page, railwayBundle }) => {
    const server = new TestRoom(railwayBundle.network);
    await startGameOfFour(page, server);
    await rollWithEverybody(page, server);
    await expect(page.getByRole("button", { name: /さん：移動中$/ })).toHaveCount(3);
    await gamePanel(page).getByRole("button", { name: "スキップ" }).click();
    await expect(page.getByRole("button", { name: /さん：移動中$/ })).toHaveCount(0, { timeout: 300 });
    const places = () => tags(page).evaluateAll((all) => all.map((tag) => tag.getAttribute("aria-label")));
    const arrived = await places();
    for (const name of OTHERS) expect(arrived.join()).toContain(name);
    expect(arrived).not.toContain("けんたさん、ミナさん、そらさん：新橋");
    await page.waitForTimeout(1500);
    expect(await places()).toEqual(arrived);
  });
});
