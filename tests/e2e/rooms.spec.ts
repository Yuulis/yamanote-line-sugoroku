import type { Page } from "@playwright/test";
import { goalChoiceKey } from "../../src/features/editions/goalChoice";
import { OPERATOR_GOALS } from "../../src/features/editions/operatorGoals";
import { SEAT_STORAGE_KEY } from "../../src/features/multiplayer/loadMultiplayer";
import { expect, test } from "./fixtures";
import { diceReady, EDITION_ID, gamePanel, openGameMenu, openTitle, panelStat, titleScreen } from "./support/app";
import { installMapStub } from "./support/mapStub";
import { ROOM_CODE, TestRoom } from "./support/rooms";

test.use({ dataset: "fixture" });

const SPACED_CODE = "K7M 4QX";
/** Twelve wide characters: the longest name the server accepts. */
const LONG_NAME = "山手線外回り大好き太郎さん".slice(0, 12);
const VIEWPORTS = [
  { width: 1440, height: 900 }, { width: 1280, height: 800 }, { width: 820, height: 1180 },
  { width: 390, height: 844 }, { width: 844, height: 390 }, { width: 320, height: 568 }, { width: 568, height: 320 },
];

const room = (page: Page) => page.getByRole("main", { name: `ルームコード ${SPACED_CODE}` });
const menu = (page: Page) => page.getByRole("main", { name: "みんなで遊ぶ" });
const nameField = (page: Page) => page.getByRole("textbox", { name: /^プレイヤー名/ });
const button = (page: Page, name: string | RegExp) => page.getByRole("button", { name });
const news = (page: Page) => page.locator("main > [role=status]");

async function openMenu(page: Page): Promise<void> {
  await openTitle(page);
  await button(page, /みんなで遊ぶ/).click();
  await expect(menu(page)).toBeVisible();
}

async function openRoom(page: Page, name = "あおい"): Promise<void> {
  await openMenu(page);
  await nameField(page).fill(name);
  await button(page, "ルームを作成").click();
  await expect(room(page)).toBeVisible();
}

/** Nothing of the ticket is cut off, and nothing has to be scrolled to. */
async function expectTicketFits(page: Page): Promise<void> {
  const faults = await page.locator(".title-ticket").evaluate((ticket) => {
    const found: string[] = [];
    const { left, top, right, bottom } = ticket.getBoundingClientRect();
    if (left < 0 || top < 0 || right > window.innerWidth || bottom > window.innerHeight) {
      found.push(`ticket ${[left, top, right, bottom].map(Math.round)} in ${window.innerWidth}x${window.innerHeight}`);
    }
    for (const half of ticket.children) {
      const box = half.getBoundingClientRect();
      for (const element of half.querySelectorAll("*")) {
        const inner = element.getBoundingClientRect();
        if (inner.width <= 1 || element.closest("svg")) continue;
        if (element.matches("button, input") && Math.round(inner.height) < 44) found.push(`only ${inner.height}px high: ${element.textContent}`);
        if (inner.left < box.left || inner.right > box.right + 1 || inner.bottom > box.bottom + 1) found.push(`${element.className}: ${element.textContent}`);
      }
    }
    return found;
  });
  expect(faults).toEqual([]);
}

async function fitsEverywhere(page: Page): Promise<void> {
  for (const viewport of VIEWPORTS) {
    await page.setViewportSize(viewport);
    await test.step(`${viewport.width}x${viewport.height}`, () => expectTicketFits(page));
  }
}

test("an invitation leads a second browser into the room and into the first turn", async ({ page, browser, baseURL, railwayBundle }) => {
  const server = new TestRoom(railwayBundle.network);
  await server.serve(page);
  await openRoom(page);
  await expect(button(page, "あと1人で出発できます")).toBeDisabled();

  const context = await browser.newContext({ baseURL, reducedMotion: "reduce", locale: "ja-JP" });
  await installMapStub(context, baseURL!);
  const friend = await context.newPage();
  await friend.route(`${baseURL}data/*`, (route) => route.fulfill({
    contentType: "application/json", body: railwayBundle.payloads[new URL(route.request().url()).pathname.split("/").at(-1)!],
  }));
  await server.serve(friend);
  await friend.goto(`/#room=${ROOM_CODE}`);
  await nameField(friend).fill("けんた");
  await button(friend, "このルームに参加").click();
  await expect(friend.getByText("あおいさんの出発を待っています")).toBeVisible();
  // The address no longer invites: a reload must not take a second seat.
  expect(new URL(friend.url()).hash).toBe("");

  await expect(news(page)).toHaveText("けんたさんが入りました。参加者は2人です。");
  await button(page, "2人で出発").click();
  for (const player of [page, friend]) await expect(gamePanel(player)).toBeVisible();
  for (const player of [page, friend]) await diceReady(player).click();
  for (const player of [page, friend]) await expect(panelStat(player, "ターン数")).toHaveText("1");
  await context.close();
});

test("the room works by keyboard alone and tells who comes and goes", async ({ page, railwayBundle }) => {
  const server = new TestRoom(railwayBundle.network);
  await server.serve(page);
  await openTitle(page);
  await button(page, /みんなで遊ぶ/).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: "みんなで遊ぶ" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(button(page, "遊び方")).toBeFocused();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await expect(nameField(page)).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("alert")).toHaveText("プレイヤー名は1〜12文字で入力してください。");
  await expect(nameField(page)).toBeFocused();
  await page.keyboard.type("あおい");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: `ルームコード ${SPACED_CODE}` })).toBeFocused();

  const mina = server.addPlayer("ミナ");
  await expect(news(page)).toHaveText("ミナさんが入りました。参加者は2人です。");
  server.disconnect(mina);
  await expect(news(page)).toHaveText("ミナさんの接続が切れました。参加者は2人です。");
  // The server starts without those who are away.
  await expect(button(page, "あと1人で出発できます")).toBeDisabled();
  server.removePlayer(mina);
  await expect(news(page)).toHaveText("ミナさんが抜けました。参加者は1人です。");

  await button(page, "ルームを抜ける").focus();
  await page.keyboard.press("Enter");
  await expect(button(page, /みんなで遊ぶ/)).toBeFocused();
  expect(server.playerNames).toEqual([]);
});

test("the name is kept, and a reload offers the way back to the seat", async ({ page, railwayBundle }) => {
  const server = new TestRoom(railwayBundle.network);
  server.addPlayer("ミナ");
  await server.serve(page);
  await openRoom(page);
  await page.reload();
  await button(page, "ルームに戻る").click();
  await expect(room(page)).toBeVisible();
  expect(server.playerNames).toEqual(["ミナ", "あおい"]);
  // The same invitation once more: this browser already has a seat.
  await page.goto("about:blank");
  await page.goto(`/#room=${ROOM_CODE}`);
  await expect(nameField(page)).toHaveCount(0);
  await button(page, "ルームに戻る").click();
  await expect(button(page, "ルームを抜ける")).toBeVisible();
  expect(server.playerNames).toEqual(["ミナ", "あおい"]);
  await button(page, "ルームを抜ける").click();
  await button(page, /みんなで遊ぶ/).click();
  await expect(nameField(page)).toHaveValue("あおい");
});

test("every way of not getting in is explained and leaves playing alone possible", async ({ page, railwayBundle }) => {
  const server = new TestRoom(railwayBundle.network);
  await server.serve(page);
  await openMenu(page);
  await nameField(page).fill("あおい");
  await page.getByRole("textbox", { name: /ルームコード/ }).fill("K7M");
  await button(page, "参加").click();
  await expect(page.getByRole("alert")).toContainText("ルームコードは6文字の英数字です");
  await page.getByRole("textbox", { name: /ルームコード/ }).fill("bcd-fgh");
  await button(page, "参加").click();
  await expect(page.getByRole("heading", { name: "ルームが見つかりません" })).toBeFocused();
  await button(page, "戻る").click();

  server.outage = "unavailable";
  await button(page, "ルームを作成").click();
  await expect(page.getByRole("heading", { name: "いまはルームを使えません" })).toBeVisible();
  server.outage = "unreachable";
  await button(page, "もう一度試す").click();
  await expect(page.getByRole("heading", { name: "サーバーにつながりません" })).toBeVisible();
  server.outage = null;
  for (const name of ["A", "B", "C", "D"]) server.addPlayer(name);
  await button(page, "もう一度試す").click();
  await expect(page.getByRole("heading", { name: "このルームは満員です" })).toBeVisible();

  await button(page, "1人で遊ぶ").click();
  await expect(titleScreen(page)).toBeVisible();
  await button(page, "はじめから").click();
  await expect(gamePanel(page)).toBeVisible();
});

test("leaving a running game gives the seat up at once", async ({ page, railwayBundle }) => {
  const server = new TestRoom(railwayBundle.network);
  await server.serve(page);
  await openRoom(page);
  server.addPlayer("ミナ");
  await button(page, "2人で出発").click();
  await openGameMenu(page);
  await button(page, "タイトルに戻る").click();
  await button(page, "抜ける").click();
  // Not ルームに戻る, although the server still counts the player.
  await expect(button(page, /みんなで遊ぶ/)).toBeFocused();
  expect(await page.evaluate((key) => localStorage.getItem(key), SEAT_STORAGE_KEY)).toBeNull();
  await button(page, "はじめから").click();
  await expect(panelStat(page, "ターン数")).toHaveText("0");
});

test("a broken line is announced and mended, in the room and in the game", async ({ page, railwayBundle }) => {
  const server = new TestRoom(railwayBundle.network);
  await server.serve(page);
  await openRoom(page);
  server.addPlayer("ミナ");
  await button(page, "2人で出発").focus();
  server.breakLines();
  await expect(page.getByText("つなぎ直しています…")).toBeVisible();
  // The focused button is gone.
  await expect(page.getByRole("heading", { name: `ルームコード ${SPACED_CODE}` })).toBeFocused();
  server.outage = null;
  await button(page, "2人で出発").click();
  await expect(gamePanel(page)).toBeVisible();
  const notice = page.getByText("つなぎ直しています。つながるまで操作できません。");
  await expect(notice).toHaveCount(0);
  server.breakLines();
  await expect(notice).toBeVisible();
  server.outage = null;
  await expect(notice).toHaveCount(0);
  await diceReady(page).click();
  server.timeLimitPasses();
  await expect(panelStat(page, "ターン数")).toHaveText("1");
});

test("another invitation does not inherit the trouble of the one before", async ({ page, railwayBundle }) => {
  const server = new TestRoom(railwayBundle.network);
  await server.serve(page);
  await page.goto("/#room=BCDFGH");
  await nameField(page).fill("あおい");
  await button(page, "このルームに参加").click();
  await expect(page.getByRole("heading", { name: "ルームが見つかりません" })).toBeVisible();
  await page.evaluate((code) => { window.location.hash = `#room=${code}`; }, ROOM_CODE);
  await expect(page.getByRole("heading", { name: `ルームコード ${SPACED_CODE}` })).toBeFocused();
  await button(page, "このルームに参加").click();
  await expect(button(page, "ルームを抜ける")).toBeVisible();
  expect(server.playerNames).toEqual(["あおい"]);
});

test("an invitation in the middle of a game alone keeps its save", async ({ page, railwayBundle }) => {
  const server = new TestRoom(railwayBundle.network);
  await server.serve(page);
  await openTitle(page);
  await button(page, "はじめから").click();
  await diceReady(page).click();
  await expect(panelStat(page, "ターン数")).toHaveText("1");
  await openGameMenu(page);
  await button(page, "新しく始める").click();
  await expect(page.getByRole("alertdialog")).toBeVisible();
  await page.evaluate((code) => { window.location.hash = `#room=${code}`; }, ROOM_CODE);
  await expect(button(page, "このルームに参加")).toBeVisible();
  // The question was about a game that is no longer on screen.
  await expect(page.getByRole("alertdialog")).toHaveCount(0);
  await button(page, "1人で遊ぶ").click();
  await expect(button(page, /^つづきから .*2ターン目/)).toBeVisible();
});

test("a game alone started while the rooms are loading is left alone", async ({ page }) => {
  let deliver = (): void => {};
  const held = new Promise<void>((resolve) => { deliver = resolve; });
  await page.route(/\/assets\/multiplayer-.*\.js$/, async (route) => { await held; await route.continue(); });
  await openTitle(page);
  await button(page, /みんなで遊ぶ/).click();
  await expect(button(page, "準備中…")).toBeVisible();
  await button(page, "はじめから").click();
  await expect(gamePanel(page)).toBeVisible();
  const arrived = page.waitForResponse(/\/assets\/multiplayer-.*\.js$/);
  deliver();
  await (await arrived).finished();
  await diceReady(page).click();
  await expect(menu(page)).toHaveCount(0);
  await expect(panelStat(page, "ターン数")).toHaveText("1");
});

test("the guide of a room speaks of racing, not of saves, and the name field of who sees it", async ({ page, railwayBundle }) => {
  const server = new TestRoom(railwayBundle.network);
  await server.serve(page);
  const guide = page.getByRole("main", { name: "遊び方" });
  const heading = (name: string) => page.getByRole("heading", { level: 2, name, exact: true });
  await openTitle(page);
  await button(page, "遊び方").click();
  await expect(guide.getByRole("heading", { level: 2 }).filter({ hasText: /^(セーブ|みんなで遊ぶ)$/ })).toHaveText(["セーブ", "みんなで遊ぶ"]);
  await button(page, "タイトルへ戻る").click();

  await button(page, /みんなで遊ぶ/).click();
  await expect(nameField(page)).toHaveAccessibleDescription(/プレイヤー名は他人に公開されます。/);
  await expect(page.getByRole("link", { name: "プライバシーポリシー" })).toHaveAttribute("href", "/privacy.html");
  await nameField(page).fill("あおい");
  await button(page, "遊び方").click();
  await expect(heading("みんなで遊ぶ")).toBeVisible();
  await expect(heading("セーブ")).toHaveCount(0);
  await button(page, "戻る").click();
  await expect(nameField(page)).toHaveValue("あおい");
  await button(page, "ルームを作成").click();

  // Whoever reads in the lobby stays in the room, and the start ends the reading.
  await button(page, "遊び方").click();
  await expect(guide).toBeVisible();
  server.addPlayer("ミナ");
  await button(page, "戻る").click();
  await button(page, "2人で出発").click();
  await openGameMenu(page);
  await button(page, "遊び方").click();
  await expect(page.getByRole("dialog", { name: "遊び方" })).toBeVisible();
  await expect(heading("みんなで遊ぶ")).toBeAttached();
  await expect(heading("セーブ")).toHaveCount(0);
});

test("a broken invitation says so", async ({ page }) => {
  await page.goto("/#room=K7M");
  await expect(page.getByRole("heading", { name: "招待リンクが正しくありません" })).toBeVisible();
  await button(page, "1人で遊ぶ").click();
  await expect(titleScreen(page)).toBeVisible();
  expect(new URL(page.url()).hash).toBe("");
});

test("leaving a running game asks first; leaving its result does not", async ({ page, railwayBundle }) => {
  const server = new TestRoom(railwayBundle.network, { startAtLastTurn: true });
  await server.serve(page);
  await openRoom(page);
  server.addPlayer("ミナ");
  await button(page, "2人で出発").click();
  await openGameMenu(page);
  await expect(button(page, "新しく始める")).toHaveCount(0);
  await expect(page.getByText(/保存/)).toHaveCount(0);
  await button(page, "タイトルに戻る").click();
  await expect(page.getByRole("alertdialog", { name: "ルームを抜けますか？" })).toBeVisible();
  await button(page, "キャンセル").click();
  await expect(gamePanel(page)).toBeVisible();

  server.playUntil(() => server.step === "over");
  const over = page.getByRole("region", { name: /^[12]位/ });
  await expect(over).toBeVisible();
  await over.getByRole("button", { name: "タイトルへ" }).click();
  await expect(button(page, /みんなで遊ぶ/)).toBeFocused();
  expect(server.playerNames).toEqual(["ミナ"]);
  // Nothing of it counts as a game played alone.
  expect(await page.evaluate(() => Object.keys(localStorage).filter((key) => /save|records/.test(key)))).toEqual([]);
});

test.describe("with another goal chosen", () => {
  test.use({ dataset: "real" });

  test("a race is the lap all the same", async ({ page, railwayBundle }) => {
    const server = new TestRoom(railwayBundle.network);
    await server.serve(page);
    await page.addInitScript(([key, value]) => { if (localStorage.getItem(key!) === null) localStorage.setItem(key!, value!); },
      [goalChoiceKey(EDITION_ID), OPERATOR_GOALS[0]!.id]);
    await openTitle(page);
    await expect(page.getByRole("combobox", { name: "目標", exact: true })).toHaveValue(OPERATOR_GOALS[0]!.id);
    await button(page, /みんなで遊ぶ/).click();
    await nameField(page).fill("あおい");
    await button(page, "ルームを作成").click();
    await expect(room(page)).toBeVisible();
    server.addPlayer("ミナ");
    await button(page, "2人で出発").click();
    await expect(panelStat(page, "現在駅")).toHaveText("新橋");
    await expect(panelStat(page, "踏破区間")).toHaveText("0/30");
  });
});

// One screen each: every window is a new map in software.
test("the way into a room fits every window", { tag: "@layout" }, async ({ page, railwayBundle }) => {
  await new TestRoom(railwayBundle.network).serve(page);
  await openMenu(page);
  await fitsEverywhere(page);
});

for (const others of [0, 3]) {
  test(`a room with ${others} others fits every window, with long names too`, { tag: "@layout" }, async ({ page, railwayBundle }) => {
    const server = new TestRoom(railwayBundle.network);
    await server.serve(page);
    await openRoom(page, LONG_NAME);
    for (let index = 0; index < others; index += 1) server.addPlayer(LONG_NAME);
    await expect(page.getByRole("heading", { name: `参加者 ${others + 1} / 4人` })).toBeVisible();
    await fitsEverywhere(page);
  });
}

test("an invitation fits every window", { tag: "@layout" }, async ({ page, railwayBundle }) => {
  await new TestRoom(railwayBundle.network).serve(page);
  await page.goto(`/#room=${ROOM_CODE}`);
  await nameField(page).fill(LONG_NAME);
  await fitsEverywhere(page);
});

test("the longest problem fits every window", { tag: "@layout" }, async ({ page, railwayBundle }) => {
  const server = new TestRoom(railwayBundle.network);
  await server.serve(page);
  await page.goto(`/#room=${ROOM_CODE}`);
  await nameField(page).fill(LONG_NAME);
  server.outage = "unavailable";
  await button(page, "このルームに参加").click();
  await expect(page.getByRole("heading", { name: "いまはルームを使えません" })).toBeVisible();
  await fitsEverywhere(page);
});
