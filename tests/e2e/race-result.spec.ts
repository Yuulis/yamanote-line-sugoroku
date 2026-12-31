import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { diceReady, gamePanel, panelStat } from "./support/app";
import { OTHERS, startGameOfFour } from "./support/raceGame";
import { ROOM_CODE, TestRoom } from "./support/rooms";

const LONG_NAME = "山手線外回り大好き太郎さん".slice(0, 12);
const VIEWPORTS = [
  { width: 1440, height: 900 }, { width: 1024, height: 600 }, { width: 820, height: 1180 },
  { width: 390, height: 844 }, { width: 844, height: 390 }, { width: 320, height: 568 }, { width: 568, height: 320 },
];

const result = (page: Page, rank: string) => page.getByRole("region", { name: rank, exact: true });
const standings = (page: Page) => page.getByRole("list", { name: "順位" });
const again = (page: Page) => page.getByRole("button", { name: "同じメンバーでもう一度" });

async function playToResult(page: Page, server: TestRoom, name?: string, others?: readonly string[]): Promise<void> {
  await startGameOfFour(page, server, name, others);
  server.playUntil(() => server.step === "over");
  await expect(standings(page)).toBeVisible({ timeout: 15_000 });
}

/** Everything of the ranking can be read, and the ways on are reached by scrolling the card alone. */
async function expectResultFits(page: Page): Promise<void> {
  const faults = await page.locator(".clear-screen").evaluate((card) => {
    const found: string[] = [];
    const { left, top, right, bottom } = card.getBoundingClientRect();
    if (left < 0 || top < 0 || right > innerWidth || bottom > innerHeight) found.push(`card ${[left, top, right, bottom].map(Math.round)}`);
    if (card.scrollWidth > card.clientWidth) found.push("scrolls sideways");
    const rows = [...card.querySelectorAll<HTMLElement>(".race-standings__row")];
    const list = card.querySelector(".race-standings__list")!.getBoundingClientRect();
    if (rows.length !== 4) found.push(`${rows.length} rows`);
    if (innerHeight > 400 && list.bottom > bottom) found.push("the ranking is cut off");
    for (const row of rows) {
      const parts = [...row.children].map((part) => part.getBoundingClientRect()).filter(({ width }) => width > 0);
      parts.forEach((part, index) => {
        if (index > 0 && part.left < parts[index - 1]!.right - 0.5) found.push(`parts meet in: ${row.textContent}`);
        if (part.right > list.right) found.push(`cut off: ${row.textContent}`);
      });
      if (row.querySelector(".race-standings__name")!.getBoundingClientRect().width < 28) found.push(`no room for the name: ${row.textContent}`);
    }
    const title = card.querySelector(".clear-screen__title")!.getBoundingClientRect();
    const detail = card.querySelector(".clear-screen__detail")!.getBoundingClientRect();
    if (detail.left < title.right || detail.right > right || title.height > 48) found.push("the head is too narrow");
    return found;
  });
  expect(faults).toEqual([]);
}

for (const [firstPlayer, title] of [["wins", "1位"], ["comes-last", "4位"], ["ties", "1位（同着）"]] as const) {
  test(`the result of a player who ${firstPlayer} fits every window`, { tag: "@layout" }, async ({ page, railwayBundle }) => {
    const server = new TestRoom(railwayBundle.network, { startAtLastTurn: true, firstPlayer });
    await playToResult(page, server, LONG_NAME, [LONG_NAME, LONG_NAME, LONG_NAME]);
    await expect(result(page, title)).toBeVisible();
    await expect(page.locator(".race-board, .piece-tag, .game-panel")).toHaveCount(0);
    for (const viewport of VIEWPORTS) {
      await page.setViewportSize(viewport);
      await test.step(`${viewport.width}x${viewport.height}`, async () => {
        await expectResultFits(page);
        await again(page).scrollIntoViewIfNeeded();
        // The card scrolls by whole pixels and its text has a fractional height: less than half a pixel may stay outside.
        await expect(again(page)).toBeInViewport({ ratio: 0.99 });
        await page.locator(".clear-screen").evaluate((card) => { card.scrollTop = 0; });
      });
    }
  });
}

test("whoever did not finish sees the ranking, the own route and a text without names", async ({ page, railwayBundle }) => {
  const server = new TestRoom(railwayBundle.network, { startAtLastTurn: true, firstPlayer: "comes-last" });
  await playToResult(page, server);
  const screen = result(page, "4位");
  await expect(screen.getByRole("heading", { name: "4位" })).toBeFocused();
  await expect(screen.getByText(/^(けんた|ミナ|そら)さんが山手線を一周しました。$/)).toBeVisible();
  await expect(screen.getByText(/クリア|踏破しました|セーブ/)).toHaveCount(0);
  const ranking = server.ranking!;
  const rows = standings(page).getByRole("listitem");
  for (const [index, { rank, coveredSections, transfers }] of ranking.entries()) {
    await expect(rows.nth(index)).toHaveText(new RegExp(`^${rank}位.*${coveredSections}/30乗換${transfers}回$`));
  }
  await expect(rows.last()).toContainText("あおいあなた");
  await screen.getByRole("button", { name: "移動履歴を見る" }).click();
  await expect(page.getByRole("dialog", { name: "移動履歴" })).toBeVisible();
  await page.keyboard.press("Escape");

  const shared = decodeURIComponent((await screen.getByRole("link", { name: /文面だけXに投稿/ }).getAttribute("href"))!);
  const own = ranking.at(-1)!;
  expect(shared).toContain("をみんなで遊んで、4人中4位でした");
  expect(shared).toContain(`踏破した区間 ${own.coveredSections}/30`);
  expect(shared).toContain(`乗換回数 ${own.transfers}`);
  for (const name of ["あおい", ...OTHERS]) expect(shared).not.toContain(name);
  await expect(screen.getByRole("button", { name: "画像を保存" })).toBeEnabled({ timeout: 20_000 });
});

test("the same people play again without a new code, each when they are done with the result", async ({ page, railwayBundle }) => {
  const server = new TestRoom(railwayBundle.network, { startAtLastTurn: true, firstPlayer: "ties" });
  await playToResult(page, server);
  // Another is quicker, and one leaves: the result stays, with everybody in it.
  server.returnPlayer(2);
  await expect(page.getByText("けんたさんが待合室で待っています。").first()).toBeVisible();
  server.removePlayer(4);
  await expect(standings(page).getByRole("listitem").filter({ hasText: "そら" })).toHaveCount(1);
  await again(page).click();

  await expect(page.getByRole("main", { name: `ルームコード ${ROOM_CODE.slice(0, 3)} ${ROOM_CODE.slice(3)}` })).toBeVisible();
  await expect(page.getByRole("heading", { name: "参加者 3 / 4人" })).toBeVisible();
  await expect(page.getByRole("listitem").filter({ hasText: "ミナ" })).toContainText("結果を見ています");
  await page.getByRole("button", { name: "2人で出発" }).click();
  const question = page.getByRole("alertdialog", { name: "このまま出発しますか？" });
  await expect(question).toContainText("ミナさんがまだ戻っていません。");
  // The question goes with the last person to start with, and does not come back by itself.
  server.disconnect(2);
  await expect(question).toHaveCount(0);
  await expect(page.getByRole("button", { name: "あと1人で出発できます" })).toBeDisabled();
  server.reconnect(2);
  await expect(page.getByRole("button", { name: "2人で出発" })).toBeEnabled();
  await expect(question).toHaveCount(0);
  // Whoever is gone from the result would lose the seat too.
  server.disconnect(3);
  await page.getByRole("button", { name: "2人で出発" }).click();
  await expect(question).toContainText("ミナさんがまだ戻っていません。");
  await question.getByRole("button", { name: "キャンセル" }).click();
  server.reconnect(3);
  server.returnPlayer(3);
  await expect(page.getByText("結果を見ています")).toHaveCount(0);
  await page.getByRole("button", { name: "3人で出発" }).click();
  await expect(gamePanel(page)).toBeVisible();
  await expect(diceReady(page)).toBeVisible();
  await expect(page.locator(".race-row")).toHaveCount(3);
});

test("a result outlives the room, and says why nobody can play again", async ({ page, railwayBundle }) => {
  const server = new TestRoom(railwayBundle.network, { startAtLastTurn: true, firstPlayer: "wins" });
  await playToResult(page, server);
  for (const id of [2, 3]) server.returnPlayer(id);
  server.startAs(2);
  await expect(page.getByText("次のゲームが始まっています。このルームにはもう戻れません。").first()).toBeVisible();
  await expect(again(page)).toBeDisabled();
  await expect(standings(page).getByRole("listitem")).toHaveCount(4);
  await page.getByRole("button", { name: "タイトルへ" }).click();
  await expect(page.getByRole("button", { name: /みんなで遊ぶ/ })).toBeFocused();
  // The game alone starts from nothing.
  await page.getByRole("button", { name: "はじめから" }).click();
  await expect(panelStat(page, "ターン数")).toHaveText("0");
});
