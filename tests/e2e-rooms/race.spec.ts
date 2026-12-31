import type { BrowserContext, Page, WebSocketRoute } from "@playwright/test";
import { expect, test } from "../e2e/fixtures";
import { diceReady, gamePanel, openGameMenu, openTitle, panelStat } from "../e2e/support/app";
import { installMapStub } from "../e2e/support/mapStub";
import { ROOM_SERVER_URL } from "./roomServer";

// Two browsers, the real room server and its real time limits. How the screens
// look and every rare case are tested in tests/e2e with a server inside the
// test; this one only shows that app and server fit together.

/** The dice, the longest move, a lottery, and one decision that runs into its time limit. */
const TURN_TIMEOUT_MS = 45_000;
const RECONNECT_TIMEOUT_MS = 20_000;

const button = (page: Page, name: string | RegExp) => page.getByRole("button", { name });
const turnOf = async (page: Page) => Number(await panelStat(page, "ターン数").textContent());

/** The map stub aborts whatever is not the app; the later route comes first. */
async function reachRoomServer(context: BrowserContext): Promise<void> {
  await context.route(`${ROOM_SERVER_URL}/**`, (route) => route.continue());
}

/** Everybody rolls, and everybody sees the same turn end. */
async function playTurn(players: readonly Page[]): Promise<void> {
  const before = await turnOf(players[0]!);
  for (const player of players) await diceReady(player).click({ timeout: TURN_TIMEOUT_MS });
  for (const player of players) await expect.poll(() => turnOf(player), { timeout: TURN_TIMEOUT_MS }).toBe(before + 1);
}

test("two browsers play from the invitation to the result and return to the room", async ({ page, context, browser, baseURL }) => {
  test.setTimeout(240_000);
  await reachRoomServer(context);
  const friendContext = await browser.newContext({ baseURL, reducedMotion: "reduce", locale: "ja-JP" });
  await installMapStub(friendContext, baseURL!);
  await reachRoomServer(friendContext);
  const friend = await friendContext.newPage();
  const lines: { app: WebSocketRoute; server: WebSocketRoute }[] = [];
  await friend.routeWebSocket(`${ROOM_SERVER_URL.replace("http", "ws")}/rooms/*/ws`, (app) => {
    lines.push({ app, server: app.connectToServer() });
  });
  const players = [page, friend];

  await test.step("a room, and a friend who follows the invitation", async () => {
    await openTitle(page);
    await button(page, /みんなで遊ぶ/).click();
    await page.getByRole("textbox", { name: /^プレイヤー名/ }).fill("あおい");
    await button(page, "ルームを作成").click();
    const heading = page.getByRole("heading", { name: /^ルームコード/ });
    await expect(heading).toBeVisible();
    const code = (await heading.textContent())!.replace(/^ルームコード|\s/g, "");
    expect(code).toMatch(/^[0-9A-Z]{6}$/);

    await friend.goto(`/#room=${code}`);
    await friend.getByRole("textbox", { name: /^プレイヤー名/ }).fill("けんた");
    await button(friend, "このルームに参加").click();
    await expect(friend.getByText("あおいさんの出発を待っています")).toBeVisible();
    await button(page, "2人で出発").click();
    for (const player of players) await expect(gamePanel(player)).toBeVisible();
  });

  await test.step("two turns", async () => {
    await playTurn(players);
    await playTurn(players);
  });

  await test.step("a broken line comes back by itself", async () => {
    expect(lines).toHaveLength(1);
    await lines[0]!.server.close();
    await lines[0]!.app.close({ code: 1011 });
    await expect.poll(() => lines.length, { timeout: RECONNECT_TIMEOUT_MS }).toBe(2);
    await playTurn(players);
  });

  await test.step("a reloaded page returns to its seat", async () => {
    await friend.reload();
    await button(friend, "ルームに戻る").click();
    await expect(gamePanel(friend)).toBeVisible();
    expect(await turnOf(friend)).toBe(await turnOf(page));
    await playTurn(players);
  });

  await test.step("the friend leaves, and the game ends with a result", async () => {
    await openGameMenu(friend);
    await button(friend, "タイトルに戻る").click();
    await friend.getByRole("alertdialog", { name: "ルームを抜けますか？" }).getByRole("button", { name: "抜ける" }).click();
    await expect(button(friend, /みんなで遊ぶ/)).toBeVisible();
    await page.getByRole("alertdialog", { name: "ほかの人が全員抜けました" }).getByRole("button", { name: "ここで終わる" }).click();
    const rows = page.getByRole("region", { name: "1位", exact: true }).getByRole("list", { name: "順位" }).getByRole("listitem");
    await expect(rows).toHaveCount(2);
    await expect(rows.nth(0)).toContainText("あおい");
    await expect(rows.nth(1)).toContainText("けんた");
    await expect(rows.nth(1)).toContainText("途中で抜けた");
  });

  await test.step("the room is open for the next game", async () => {
    await button(page, "同じメンバーでもう一度").click();
    await expect(page.getByRole("heading", { name: "参加者 1 / 4人" })).toBeVisible();
  });
  await friendContext.close();
});
