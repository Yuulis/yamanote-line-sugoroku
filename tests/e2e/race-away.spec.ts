import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { diceReady, gamePanel, openGameMenu } from "./support/app";
import { startGameOfFour } from "./support/raceGame";
import { TestRoom } from "./support/rooms";

const LONG_NAME = "山手線外回り大好き太郎さん".slice(0, 12);
const VIEWPORTS = [
  { width: 1440, height: 900 }, { width: 1024, height: 600 }, { width: 820, height: 1180 },
  { width: 390, height: 844 }, { width: 844, height: 390 }, { width: 320, height: 568 }, { width: 568, height: 320 },
];

const board = (page: Page) => page.getByRole("region", { name: "順位と残り時間" });
const row = (page: Page, name: string) => board(page).getByRole("button", { name: new RegExp(`位、${name}さん`) });
const comeBack = (page: Page) => board(page).getByRole("button", { name: /操作に戻る$/ });
const toast = (page: Page, text: string) => page.locator(".toast-host__toast").filter({ hasText: text });
const alone = (page: Page) => page.getByRole("alertdialog", { name: "ほかの人が全員抜けました" });

/** Time limits pass until the game waits for the next choice. */
function turnPasses(server: TestRoom): void {
  server.timeLimitPasses();
  server.playUntil(() => server.step === "choose" || server.step === "over");
}

test("a player who does nothing is played automatically and can always come back", { tag: "@layout" }, async ({ page, railwayBundle }) => {
  // Many windows in one game: up to 30 s on a slow CI runner.
  test.setTimeout(60_000);
  const server = new TestRoom(railwayBundle.network, { idleTurns: 2 });
  await startGameOfFour(page, server, LONG_NAME, [LONG_NAME, "ミナ", "そら"]);
  turnPasses(server);
  await expect(comeBack(page)).toHaveCount(0);
  turnPasses(server);
  await expect(comeBack(page)).toContainText("操作がないので、止まっています");
  await expect(board(page).getByText(/^時間切れ/)).toHaveCount(0);
  await expect(board(page).locator(".answer-clock")).toHaveText("停止中");
  for (const viewport of VIEWPORTS) {
    await test.step(`${viewport.width}x${viewport.height}`, async () => {
      await page.setViewportSize(viewport);
      await expect(comeBack(page)).toBeInViewport({ ratio: 1 });
      await expect(diceReady(page)).toBeInViewport({ ratio: 1 });
      // Nothing lies over it, and it lies over nothing that is needed.
      await expect.poll(() => comeBack(page).evaluate((button) => {
        const own = button.getBoundingClientRect();
        return [".game-panel", ".map-controls", ".maplibregl-ctrl-group", ".maplibregl-ctrl-attrib-button", ".toast-host__toast", ".race-board__main"].filter((selector) =>
          [...document.querySelectorAll(selector)].some((element) => {
            const other = element.getBoundingClientRect();
            return other.width > 1 && own.left < other.right && other.left < own.right && own.top < other.bottom - 1 && other.top < own.bottom - 1;
          }));
      })).toEqual([]);
    });
  }
  await comeBack(page).click();
  await expect(comeBack(page)).toHaveCount(0);
  await expect(board(page).locator(".answer-clock")).toHaveText(/^残り\d+秒$/);
  // The dice count as coming back too, and nobody else is waited for.
  turnPasses(server);
  turnPasses(server);
  await expect(comeBack(page)).toBeVisible();
  await expect(diceReady(page)).toBeVisible();
  const { turn } = server;
  await diceReady(page).click();
  await expect(comeBack(page)).toHaveCount(0);
  await expect.poll(() => server.turn).toBeGreaterThan(turn);
});

test("the others hear of a broken line, a return and a leaver", async ({ page, railwayBundle }) => {
  const server = new TestRoom(railwayBundle.network);
  await startGameOfFour(page, server);
  server.disconnect(2);
  await expect(toast(page, "けんたさんの接続が切れました")).toBeVisible();
  await expect(row(page, "けんた")).toHaveAccessibleName(/切断中/);
  server.reconnect(2);
  await expect(toast(page, "けんたさんが戻りました")).toBeVisible();
  await expect(row(page, "けんた")).toHaveAccessibleName(/選択中/);
  // Somebody who only reloads is back before anybody needs to know.
  server.disconnect(3);
  server.reconnect(3);
  server.removePlayer(4);
  await expect(toast(page, "そらさんが抜けました")).toBeVisible();
  await expect(toast(page, "ミナさん")).toHaveCount(0);
  await expect(row(page, "そら")).toHaveAccessibleName(/抜けました/);
  await expect(page.getByRole("button", { name: /そらさん.*：/ })).toHaveCount(1);
  await diceReady(page).click();
  await expect(board(page).getByText("2人を待っています")).toBeVisible();
});

test("the last one left goes on alone or ends the game with a result", { tag: "@layout" }, async ({ page, railwayBundle }) => {
  const server = new TestRoom(railwayBundle.network);
  await startGameOfFour(page, server, LONG_NAME, [LONG_NAME, "ミナ", "そら"]);
  turnPasses(server);
  for (const id of [2, 3, 4]) server.removePlayer(id);
  await expect(alone(page)).toBeVisible();
  await alone(page).getByRole("button", { name: "1人で続ける" }).click();
  await expect(diceReady(page)).toBeVisible();
  // A broken line in between does not ask again.
  server.breakLines();
  await expect(page.locator(".line-notice p")).toBeVisible();
  server.outage = null;
  await expect(page.locator(".line-notice p")).toHaveCount(0, { timeout: 15_000 });
  await expect(diceReady(page)).toBeVisible();
  await expect(alone(page)).toHaveCount(0);
  await diceReady(page).click();
  await expect.poll(() => server.turn).toBeGreaterThan(2);
  if (server.step !== "choose") turnPasses(server);
  await expect(diceReady(page)).toBeVisible();
  await expect(alone(page)).toHaveCount(0);

  await openGameMenu(page);
  await page.getByRole("button", { name: "タイトルに戻る" }).click();
  await alone(page).getByRole("button", { name: "ここで終わる" }).click();
  const result = page.getByRole("region", { name: "1位", exact: true });
  await expect(result.getByText("ほかの人が全員抜けたので、ここで終わりました。", { exact: true })).toBeVisible();
  await expect(result.getByText("で終了")).toBeVisible();
  const rows = result.getByRole("list", { name: "順位" }).getByRole("listitem");
  await expect(rows.filter({ hasText: "途中で抜けた" })).toHaveCount(3);
  for (const viewport of VIEWPORTS) {
    await page.setViewportSize(viewport);
    await test.step(`${viewport.width}x${viewport.height}`, async () => {
      expect(await rows.evaluateAll((elements) => elements.flatMap((element) => {
        const parts = [...element.children].map((part) => part.getBoundingClientRect()).filter(({ width }) => width > 0);
        const name = element.querySelector(".race-standings__name")!.getBoundingClientRect();
        const crowded = parts.some((part, index) => index > 0 && part.left < parts[index - 1]!.right - 0.5);
        return crowded || name.width < 28 || parts.at(-1)!.right > element.getBoundingClientRect().right + 0.5 ? [element.textContent] : [];
      }))).toEqual([]);
    });
  }
  await result.getByRole("button", { name: "同じメンバーでもう一度" }).click();
  await expect(page.getByRole("heading", { name: "参加者 1 / 4人" })).toBeVisible();
});

test("leaving without a line is over at once here, and the others hear of it later", async ({ page, railwayBundle }) => {
  const server = new TestRoom(railwayBundle.network);
  await startGameOfFour(page, server);
  server.breakLines();
  await expect(page.getByText("つなぎ直しています。つながるまで操作できません。")).toBeVisible();
  await openGameMenu(page);
  await page.getByRole("button", { name: "タイトルに戻る" }).click();
  await page.getByRole("alertdialog", { name: "ルームを抜けますか？" }).getByRole("button", { name: "抜ける" }).click();
  await expect(page.getByRole("button", { name: /みんなで遊ぶ/ })).toBeFocused();
  expect(server.playerNames).toContain("あおい");
  server.outage = null;
  await expect.poll(() => server.playerNames, { timeout: 15_000 }).toEqual(["けんた", "ミナ", "そら"]);
  await expect(page.getByRole("button", { name: /みんなで遊ぶ/ })).toBeVisible();
});

test("a decision that must be answered still lets the player leave without a line", { tag: "@layout" }, async ({ page, railwayBundle }) => {
  // In this game the first player gets every kind of decision.
  const server = new TestRoom(railwayBundle.network, { seed: "seed-12" });
  await startGameOfFour(page, server);
  const out = page.locator("dialog[open]").getByRole("button", { name: "ルームを抜ける" });
  for (const step of ["adjust", "discard"] as const) {
    server.playUntil(() => server.step === step && server.waiting.includes(1));
    await expect(page.locator("dialog[open]")).toBeVisible();
    await expect(out).toHaveCount(0);
    server.breakLines();
    const size = page.viewportSize()!;
    for (const viewport of [size, { width: 320, height: 568 }, { width: 568, height: 320 }]) {
      await page.setViewportSize(viewport);
      await expect(out).toBeInViewport({ ratio: 1 });
    }
    await page.setViewportSize(size);
    await out.click();
    const question = page.getByRole("alertdialog", { name: "ルームを抜けますか？" });
    if (step === "adjust") {
      await question.getByRole("button", { name: "キャンセル" }).click();
      server.outage = null;
      await expect(out).toHaveCount(0, { timeout: 15_000 });
    } else await question.getByRole("button", { name: "抜ける" }).click();
  }
  await expect(page.getByRole("button", { name: /みんなで遊ぶ/ })).toBeFocused();
});

test("a page that got the whole rest of the game at once shows the result", async ({ page, railwayBundle }) => {
  const server = new TestRoom(railwayBundle.network);
  await startGameOfFour(page, server);
  server.playUntil(() => server.step === "over");
  await expect(page.getByRole("list", { name: "順位" })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole("region", { name: new RegExp(`^${server.ranking!.find(({ playerId }) => playerId === 1)!.rank}位`) })).toBeVisible();
});

test("a room that ends under the players says so instead of doubting the code", async ({ page, railwayBundle }) => {
  const server = new TestRoom(railwayBundle.network);
  await startGameOfFour(page, server);
  server.breakLines();
  server.outage = "room-not-found";
  await expect(page.getByRole("heading", { name: "ルームが閉じました" })).toBeFocused({ timeout: 15_000 });
  await expect(page.getByText("このルームの続きは遊べません。")).toBeVisible();
  await page.getByRole("button", { name: "1人で遊ぶ" }).click();
  await expect(gamePanel(page)).toHaveCount(0);
  await expect(page.getByRole("button", { name: "はじめから" })).toBeVisible();
});
