import type { Locator, Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { diceReady, gamePanel, openTitle, startNewGame, useInventoryItem } from "./support/app";
import { OTHERS, rollWithEverybody, startGameOfFour } from "./support/raceGame";
import { TestRoom } from "./support/rooms";

const LONG_NAME = "山手線外回り大好き太郎さん".slice(0, 12);
const WIDE = [{ width: 1440, height: 900 }, { width: 1024, height: 600 }, { width: 820, height: 1180 }];
const COMPACT = [{ width: 390, height: 844 }, { width: 844, height: 390 }, { width: 320, height: 568 }, { width: 568, height: 320 }];

const board = (page: Page) => page.getByRole("region", { name: "順位と残り時間" });
const toggle = (page: Page) => board(page).locator(".race-board__toggle");
const row = (page: Page, name: string) => board(page).getByRole("button", { name: new RegExp(`位、${name}さん`) });
const clock = (within: Locator) => within.locator(".answer-clock");

/** What must never be covered or cut off while the player decides, as a list of faults. */
function faults(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const found: string[] = [];
    const box = (selector: string) => [...document.querySelectorAll<HTMLElement>(selector)].filter((element) => element.offsetParent !== null || getComputedStyle(element).position === "fixed")
      .map((element) => ({ selector, element, rect: element.getBoundingClientRect() })).filter(({ rect }) => rect.width > 1 && rect.height > 1);
    const race = box(".race-board__main")[0];
    if (!race) return ["no board"];
    const { rect } = race;
    if (rect.left < 0 || rect.top < 0 || rect.right > innerWidth || rect.bottom > innerHeight) found.push("the board leaves the window");
    const others = [".game-panel", ".maplibregl-ctrl-group", ".maplibregl-ctrl-attrib-button", ".maplibregl-compact-show .maplibregl-ctrl-attrib-inner", ".map-controls", ".toast-host__toast", ".game-panel__effects", ".first-play-hint"].flatMap(box);
    for (const { selector, rect: other } of others) {
      if (rect.left < other.right && other.left < rect.right && rect.top < other.bottom && other.top < rect.bottom) found.push(`the board meets ${selector}`);
    }
    for (const selector of [".answer-clock", document.querySelector(".race-board--line") ? ".race-board__own" : ".race-row--own .race-row__rank", ".race-board__note"]) {
      const inner = box(`.race-board ${selector}`)[0];
      if (!inner) found.push(`no ${selector}`);
      else if (inner.rect.left < rect.left || inner.rect.right > rect.right || inner.rect.bottom > rect.bottom) found.push(`${selector} is cut off`);
    }
    return found;
  });
}

for (const [size, viewports] of [["large", WIDE], ["small", COMPACT]] as const) {
  test(`dice, tickets, time and rank are visible together in every ${size} window`, { tag: "@layout" }, async ({ page, railwayBundle }) => {
    const server = new TestRoom(railwayBundle.network);
    await startGameOfFour(page, server, LONG_NAME, [LONG_NAME, LONG_NAME, LONG_NAME]);
    server.playUntil(() => server.step === "choose" && server.holds(1, "route-ticket"));
    for (const viewport of viewports) {
      await test.step(`${viewport.width}x${viewport.height}`, async () => {
        await page.setViewportSize(viewport);
        await expect(diceReady(page)).toBeInViewport({ ratio: 1 });
        await expect(gamePanel(page).getByRole("button", { name: /路線指定/ }).first()).toBeInViewport({ ratio: 1 });
        await expect.poll(() => faults(page)).toEqual([]);
        if (size === "large") return;
        // The opened credit can be read to its first line.
        await page.locator(".maplibregl-ctrl-attrib-button").click();
        await expect(page.locator(".maplibregl-compact-show")).toBeVisible();
        expect(await faults(page)).toEqual([]);
        await page.locator(".maplibregl-ctrl-attrib-button").click();
      });
    }
  });
}

test.describe("for somebody new to the game", () => {
  test.use({ firstPlayGuideSeen: false });

  test("a hint leaves the board alone in every window", { tag: "@layout" }, async ({ page, railwayBundle }) => {
    await startGameOfFour(page, new TestRoom(railwayBundle.network));
    for (const viewport of [...WIDE.slice(0, 2), ...COMPACT]) {
      await test.step(`${viewport.width}x${viewport.height}`, async () => {
        await page.setViewportSize(viewport);
        await expect(page.locator(".first-play-hint")).toBeVisible();
        await expect.poll(() => faults(page)).toEqual([]);
      });
    }
  });
});

test("the board folds to one line on large windows, and that is remembered", { tag: "@layout" }, async ({ page, railwayBundle }) => {
  await page.setViewportSize(WIDE[1]!);
  const server = new TestRoom(railwayBundle.network);
  await startGameOfFour(page, server, LONG_NAME);
  const open = (await board(page).boundingBox())!;
  await expect(row(page, OTHERS[0]!)).toBeVisible();
  await toggle(page).click();
  for (const viewport of WIDE) {
    await test.step(`${viewport.width}x${viewport.height}`, async () => {
      await page.setViewportSize(viewport);
      await expect(row(page, OTHERS[0]!)).toBeHidden();
      await expect(board(page).locator(".race-board__own")).toHaveText("1位/4人");
      await expect.poll(() => faults(page)).toEqual([]);
      expect((await board(page).boundingBox())!.height).toBeLessThan(open.height / 3);
    });
  }
  expect(await page.evaluate(() => localStorage.getItem("yamanote-line-sugoroku:race-board:v1"))).toBe("folded");
  await toggle(page).click();
  await expect(row(page, OTHERS[0]!)).toBeVisible();
});

test("two pieces of news come one after the other", { tag: "@layout" }, async ({ page, railwayBundle }) => {
  const server = new TestRoom(railwayBundle.network);
  await startGameOfFour(page, server);
  const toasts = page.locator(".toast-host__toast");
  server.disconnect(3);
  server.disconnect(4);
  await expect(toasts).toHaveCount(1);
  const seen = new Set<string>();
  await expect.poll(async () => {
    const texts = await toasts.allTextContents();
    expect(texts.length).toBeLessThanOrEqual(1);
    if (texts[0]) seen.add(texts[0]);
    return [...seen].filter((text) => text.includes("接続が切れました")).length;
  }, { timeout: 12_000, intervals: [200] }).toBe(2);
});

test("the opened list fits every small window and names everybody", { tag: "@layout" }, async ({ page, railwayBundle }) => {
  await startGameOfFour(page, new TestRoom(railwayBundle.network), LONG_NAME);
  for (const viewport of COMPACT) {
    await test.step(`${viewport.width}x${viewport.height}`, async () => {
      await page.setViewportSize(viewport);
      await toggle(page).click();
      for (const name of [LONG_NAME, ...OTHERS]) await expect(row(page, name)).toBeInViewport({ ratio: 1 });
      const line = (await toggle(page).boundingBox())!;
      const list = (await board(page).locator(".race-board__list").boundingBox())!;
      expect(list.y).toBeGreaterThanOrEqual(line.y + line.height);
      await page.keyboard.press("Escape");
      await expect(row(page, OTHERS[0]!)).toBeHidden();
      await expect(toggle(page)).toBeFocused();
    });
  }
});

test("the time left is told inside every decision, which still fits", { tag: "@layout" }, async ({ page, railwayBundle }) => {
  // Many windows in one game: up to 30 s on a slow CI runner.
  test.setTimeout(60_000);
  // In this game the first player gets every kind of decision, in this order.
  const server = new TestRoom(railwayBundle.network, { seed: "seed-12" });
  await startGameOfFour(page, server);
  const { width, height } = page.viewportSize()!;
  const check = async (text: string, action: Locator) => {
    const dialog = page.locator("dialog[open]");
    for (const viewport of [{ width, height }, { width: height, height: width }, { width: 320, height: 568 }]) {
      await page.setViewportSize(viewport);
      await expect(clock(dialog)).toBeInViewport({ ratio: 1 });
      // Exact: in the last seconds a hidden status reads the same text out.
      await expect(dialog.getByText(text, { exact: true })).toBeInViewport({ ratio: 1 });
      await expect(action).toBeInViewport({ ratio: 1 });
    }
    await page.setViewportSize({ width, height });
  };
  server.playUntil(() => server.step === "choose" && server.holds(1, "route-ticket"));
  await useInventoryItem(page, "路線指定券");
  await check("時間切れ：券を使わずに振る", page.locator("dialog[open]").getByRole("button", { name: /やめる|閉じる|キャンセル/ }).first());
  await page.keyboard.press("Escape");
  server.playUntil(() => server.step === "adjust" && server.waiting.includes(1));
  await check("時間切れ：出目を変えない", page.locator("dialog[open] .item-adjustment__actions, dialog[open] .dialog__actions").first());
  server.playUntil(() => server.step === "discard" && server.waiting.includes(1));
  await check("時間切れ：新しい券を捨てる", page.locator("dialog[open]").getByRole("button", { name: /捨てる/ }).last());
});

test("the board tells whom the game waits for, and the dice say so too", async ({ page, railwayBundle }) => {
  const server = new TestRoom(railwayBundle.network);
  await startGameOfFour(page, server);
  await expect(clock(board(page))).toHaveText(/^残り\d+秒$/);
  await expect(board(page).getByText("時間切れ：券を使わずに振る", { exact: true })).toBeVisible();
  await expect(row(page, "あおい")).toHaveAccessibleName("1位、あおいさん（あなた）、新橋、30区間のうち0区間、乗換0回、選択中、地図で見る");
  await diceReady(page).click();
  await expect(gamePanel(page).getByRole("button", { name: "ほかの人待ち…" })).toBeVisible();
  await expect(board(page).getByText("3人を待っています")).toBeVisible();
  await expect(row(page, "あおい")).toHaveAccessibleName(/選んだ/);
  server.disconnect(3);
  server.disconnect(4);
  await expect(board(page).getByText("けんたさんを待っています")).toBeVisible();
  await expect(row(page, "ミナ")).toHaveAccessibleName(/切断中/);
  server.timeLimitPasses();
  await expect(board(page).getByText("時間切れ：券を使わずに振る", { exact: true })).toBeVisible();
  await expect(row(page, "あおい")).not.toHaveAccessibleName(/新橋/);
});

test("the last seconds stand out and are read out once", async ({ page, railwayBundle }) => {
  await startGameOfFour(page, new TestRoom(railwayBundle.network));
  const spoken = board(page).getByRole("status").filter({ hasText: "残り5秒です。" });
  await expect(clock(board(page))).toHaveText(/残り1\d秒/);
  const frame = () => clock(board(page)).evaluate((element) => getComputedStyle(element).borderTopColor);
  const calm = await frame();
  await expect(spoken).toHaveCount(0);
  await expect(clock(board(page))).toHaveText("残り5秒", { timeout: 20_000 });
  await expect(spoken).toHaveText("残り5秒です。時間切れ：券を使わずに振る");
  expect(await frame()).not.toBe(calm);
  await expect(clock(board(page))).toHaveText("残り3秒");
  await expect(spoken).toHaveText("残り5秒です。時間切れ：券を使わずに振る");
});

test("pressing a player moves the map there, and the own row follows the own piece again", async ({ page, railwayBundle }) => {
  const server = new TestRoom(railwayBundle.network);
  await startGameOfFour(page, server);
  await rollWithEverybody(page, server);
  await expect(diceReady(page)).toBeVisible();
  const tag = page.getByRole("button", { name: /^けんたさん.*：/ });
  const middle = async () => {
    const { x, y, width, height } = (await tag.boundingBox())!;
    return [x + width / 2, y + height];
  };
  const before = await middle();
  await row(page, "けんた").click();
  await expect.poll(middle).not.toEqual(before);
  // Whoever is pressed comes to the middle of the free map, where the own piece was.
  const free = (await page.locator("[data-map-position-marker]").boundingBox())!;
  expect(free.x + free.width / 2).not.toBeCloseTo(before[0]!, 0);
  await row(page, "あおい").click();
  await expect.poll(async () => (await middle()).map(Math.round)).toEqual(before.map(Math.round));
});

test.describe("with motion", () => {
  test.use({ reducedMotion: "no-preference" });

  test("the dice and the draw of the next line stay clear of the board in a low window", async ({ page, railwayBundle }) => {
    await page.setViewportSize({ width: 568, height: 320 });
    const server = new TestRoom(railwayBundle.network);
    await startGameOfFour(page, server);
    await page.evaluate(() => {
      const cards = new Map<string, boolean>();
      Object.assign(window, { cards });
      const look = () => {
        const bottom = document.querySelector(".race-board__main")!.getBoundingClientRect().bottom;
        for (const card of document.querySelectorAll(".turn-moment-host__card")) {
          const kind = card.className.includes("lottery") ? "draw" : "dice";
          if (card.getBoundingClientRect().height > 0) cards.set(kind, (cards.get(kind) ?? true) && card.getBoundingClientRect().top >= bottom - 1);
        }
        requestAnimationFrame(look);
      };
      look();
    });
    const clear = () => page.evaluate(() => Object.fromEntries((window as unknown as { cards: Map<string, boolean> }).cards));
    for (let turn = 0; turn < 3 && !("draw" in await clear()); turn += 1) {
      await rollWithEverybody(page, server);
      while (server.step !== "choose") server.timeLimitPasses();
      await expect(diceReady(page)).toBeVisible({ timeout: 12_000 });
    }
    expect(await clear()).toEqual({ dice: true, draw: true });
  });

  test("the own row goes to the piece on screen, not to where the board still has it", async ({ page, railwayBundle }) => {
    const server = new TestRoom(railwayBundle.network);
    await startGameOfFour(page, server);
    await rollWithEverybody(page, server);
    await expect(board(page).getByText("結果を表示中")).toBeVisible();
    await expect(page.locator(".arrival-banner")).toBeVisible({ timeout: 12_000 });
    const piece = page.locator("[data-map-position-marker]");
    const before = (await piece.boundingBox())!;
    await expect(row(page, "あおい")).toHaveAccessibleName(/新橋/);
    await row(page, "あおい").click();
    await expect(diceReady(page)).toBeVisible({ timeout: 12_000 });
    const after = (await piece.boundingBox())!;
    expect(Math.hypot(after.x - before.x, after.y - before.y)).toBeLessThan(3);
  });
});

test("a game alone has neither a board nor a time limit", async ({ page }) => {
  await openTitle(page);
  await startNewGame(page);
  await expect(board(page)).toHaveCount(0);
  await expect(page.locator(".answer-clock")).toHaveCount(0);
});
