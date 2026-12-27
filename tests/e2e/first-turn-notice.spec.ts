import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import type { Page } from "@playwright/test";
import { DEFAULT_GAME_CONFIG } from "../../src/features/game/gameConfig";
import {
  createItemGame,
  playItemTurn,
  resolveItemDiscard,
  serializeGame,
} from "../../src/features/game/engine";
import type { ItemGameState, RailwayNetwork } from "../../src/features/game/engine";
import { FIRST_PLAY_HINT_IDS } from "../../src/features/game/firstPlayGuide";
import { guideHintStorageKey } from "../../src/features/game/store/guide";
import { FIXTURE_GAME_SEED } from "./fixtures/seeds";
import { APP_VERSION, expect, test } from "./fixtures";
import {
  diceButton,
  diceMoment,
  freezeClock,
  gamePanel,
  openGameMenu,
  openTitle,
  panelStat,
  readSave,
  startNewGame,
  titleScreen,
  writeSaveText,
} from "./support/app";
import { advanceMovement, advanceTumble } from "./support/turnMoments";
import { expectFixedPhonePanel } from "./support/layout";

const FIRST_TURN_NOTICE_KEY = "yamanote-line-sugoroku:notice:auto-resume:v1";
const FIRST_TURN_NOTICE_TEXT = "自動で保存しています。閉じても続きから遊べます";
const FIRST_PLAY_GUIDE_KEYS = FIRST_PLAY_HINT_IDS.map(guideHintStorageKey);
const NOTICE_SCREENSHOT_DIRECTORY = resolve(process.cwd(), ".claude/logs/screenshots");
const DESKTOP_VIEWPORT = { width: 1280, height: 800 };
const PHONE_VIEWPORT = { width: 320, height: 568 };
const BASELINE_TURN_COUNT = 3;
/** The whole movement is capped at 6,000 ms. */
const PAST_ANY_MOVEMENT_MS = 6_100;
/** Arrival, lottery flip and settle, and pickup add up to 4,340 ms at normal speed. */
const PAST_ANY_REVEAL_MS = 5_000;
const IDLE_BEHIND_RULES_MS = 20_000;

test.use({ dataset: "fixture", firstTurnNoticeSeen: false, reducedMotion: "reduce" });

function baselineGame(network: RailwayNetwork): ItemGameState {
  let game = createItemGame(DEFAULT_GAME_CONFIG, FIXTURE_GAME_SEED, network);
  while (game.turn < BASELINE_TURN_COUNT && game.status === "playing") {
    const result = playItemTurn(game, {}, network);
    game = result.state.pending?.kind === "discard"
      ? resolveItemDiscard(result.state, result.state.pending.item.id).state
      : result.state;
  }
  if (game.turn !== BASELINE_TURN_COUNT || game.status !== "playing") {
    throw new Error("Fixture baseline did not reach the requested turn");
  }
  return game;
}

async function completeOneTurn(page: Page): Promise<void> {
  await diceButton(page).click();
  await expect(panelStat(page, "ターン数")).toHaveText("1");
  await expect(page.locator(".game-panel [role=status]")).not.toHaveText("");
}

async function expectAnnounced(page: Page): Promise<void> {
  await expect(gamePanel(page).locator('[role="status"]')).toHaveText(FIRST_TURN_NOTICE_TEXT);
  await expect.poll(() => page.evaluate((key) => localStorage.getItem(key), FIRST_TURN_NOTICE_KEY)).toBe("1");
}

async function observeStatusAnnouncements(page: Page): Promise<void> {
  await page.evaluate(() => {
    type Observation = { text: string; turn: number };
    const observations: Observation[] = [];
    const record = () => {
      const status = document.querySelector<HTMLElement>(".game-panel [role=status]");
      const turn = Number(document.querySelector<HTMLElement>('[data-stat="turn"]')?.textContent);
      const text = status?.textContent?.trim() ?? "";
      if (!text || !Number.isInteger(turn)) return;
      const previous = observations.at(-1);
      if (previous?.text === text && previous.turn === turn) return;
      observations.push({ text, turn });
    };
    const observer = new MutationObserver(record);
    observer.observe(document.body, { subtree: true, childList: true, characterData: true });
    Object.assign(window, { __firstTurnNoticeObservations: observations, __firstTurnNoticeObserver: observer });
    record();
  });
}

async function readStatusAnnouncements(page: Page): Promise<Array<{ text: string; turn: number }>> {
  return page.evaluate(() => {
    const browserWindow = window as Window & {
      __firstTurnNoticeObservations?: Array<{ text: string; turn: number }>;
      __firstTurnNoticeObserver?: MutationObserver;
    };
    browserWindow.__firstTurnNoticeObserver?.disconnect();
    return browserWindow.__firstTurnNoticeObservations ?? [];
  });
}

async function isPhoneInventoryEmpty(page: Page): Promise<boolean> {
  return page.evaluate(() =>
    document.querySelectorAll(".game-panel .item-slot:not(.item-slot--empty)").length === 0);
}

async function expectPhoneNoticeToastClear(page: Page): Promise<void> {
  const toast = page.locator(".toast-host__toast", { hasText: FIRST_TURN_NOTICE_TEXT });
  await expect(toast).toBeVisible();
  const geometry = await page.evaluate((noticeText) => {
    const panel = document.querySelector<HTMLElement>(".game-panel");
    const toastElement = [...document.querySelectorAll<HTMLElement>(".toast-host__toast")]
      .find((element) => element.textContent?.includes(noticeText));
    if (!panel || !toastElement) throw new Error("Phone notice toast or HUD panel is missing");
    const box = (element: Element) => {
      const { left, right, top, bottom } = element.getBoundingClientRect();
      return { left, right, top, bottom };
    };
    const toast = box(toastElement);
    const hud = box(panel);
    return {
      toast,
      hud,
      overlapsHud: toast.left < hud.right && toast.right > hud.left && toast.top < hud.bottom && toast.bottom > hud.top,
      withinViewport: toast.left >= 0 && toast.right <= document.documentElement.clientWidth,
      documentWidth: { client: document.documentElement.clientWidth, scroll: document.documentElement.scrollWidth },
      bodyWidth: { client: document.body.clientWidth, scroll: document.body.scrollWidth },
    };
  }, FIRST_TURN_NOTICE_TEXT);
  expect(geometry.overlapsHud, JSON.stringify(geometry)).toBe(false);
  expect(geometry.withinViewport, JSON.stringify(geometry)).toBe(true);
  expect(geometry.documentWidth.scroll, JSON.stringify(geometry)).toBeLessThanOrEqual(geometry.documentWidth.client);
  expect(geometry.bodyWidth.scroll, JSON.stringify(geometry)).toBeLessThanOrEqual(geometry.bodyWidth.client);
}

async function expectToastPhraseOnOneLine(page: Page, phrase: string): Promise<void> {
  const toastText = page.locator(".toast-host__toast", { hasText: FIRST_TURN_NOTICE_TEXT }).locator(".toast-host__text");
  const lineCount = await toastText.evaluate((element, text) => {
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    const nodes: Text[] = [];
    while (walker.nextNode()) nodes.push(walker.currentNode as Text);
    const content = nodes.map((node) => node.data).join("");
    const start = content.indexOf(text);
    if (start < 0) throw new Error(`Notice copy is missing ${text}`);
    const boundary = (offset: number): { node: Text; offset: number } => {
      let consumed = 0;
      for (const node of nodes) {
        if (offset <= consumed + node.data.length) return { node, offset: offset - consumed };
        consumed += node.data.length;
      }
      throw new Error(`Notice copy boundary ${offset} is out of range`);
    };
    const range = document.createRange();
    const rangeStart = boundary(start);
    const rangeEnd = boundary(start + text.length);
    range.setStart(rangeStart.node, rangeStart.offset);
    range.setEnd(rangeEnd.node, rangeEnd.offset);
    return new Set([...range.getClientRects()].filter((rect) => rect.width > 0).map((rect) => Math.round(rect.top))).size;
  }, phrase);
  expect(lineCount, `${phrase} should stay together in the notice`).toBe(1);
}

async function captureNotice(page: Page, filename: string): Promise<void> {
  mkdirSync(NOTICE_SCREENSHOT_DIRECTORY, { recursive: true });
  await page.screenshot({ path: resolve(NOTICE_SCREENSHOT_DIRECTORY, filename), scale: "css" });
}

test("first completed save notices once across reload", async ({ page }) => {
  await page.setViewportSize(DESKTOP_VIEWPORT);
  await openTitle(page);
  expect(await page.evaluate((keys) => keys.map((key) => localStorage.getItem(key)), FIRST_PLAY_GUIDE_KEYS))
    .toEqual(FIRST_PLAY_GUIDE_KEYS.map(() => APP_VERSION));
  expect(await page.evaluate((key) => localStorage.getItem(key), FIRST_TURN_NOTICE_KEY)).toBeNull();
  await startNewGame(page);
  await completeOneTurn(page);
  await expectAnnounced(page);
  await expect(gamePanel(page).locator('[role="status"]')).toHaveCount(1);
  await expect(page.locator(".toast-host")).toHaveAttribute("aria-hidden", "true");
  await captureNotice(page, "rgts-10b-notice-desktop.png");
  await captureNotice(page, "rgts-14-first-turn-notice-desktop.png");

  await page.reload();
  await expect(titleScreen(page)).toBeVisible();
  await page.getByRole("button", { name: /^つづきから/ }).click();
  await expect(gamePanel(page)).toBeVisible();
  await expect(page.locator(".toast-host__text", { hasText: FIRST_TURN_NOTICE_TEXT })).toHaveCount(0);
  await expect(gamePanel(page).locator('[role="status"]')).not.toHaveText(FIRST_TURN_NOTICE_TEXT);
  await expect.poll(() => page.evaluate((key) => localStorage.getItem(key), FIRST_TURN_NOTICE_KEY)).toBe("1");
});

test.describe("first-play guide fixture opt-out", () => {
  test.use({ firstPlayGuideSeen: false });

  test("does not clear guide values already in storage", async ({ page }) => {
    await openTitle(page);
    expect(await page.evaluate((keys) => keys.map((key) => localStorage.getItem(key)), FIRST_PLAY_GUIDE_KEYS))
      .toEqual(FIRST_PLAY_GUIDE_KEYS.map(() => null));
    await page.evaluate((key) => localStorage.setItem(key, "custom"), guideHintStorageKey("start"));
    await page.reload();
    await expect(titleScreen(page)).toBeVisible();
    expect(await page.evaluate((key) => localStorage.getItem(key), guideHintStorageKey("start"))).toBe("custom");
  });
});

test("restored baseline waits for newly completed progress", async ({ page, railwayBundle }) => {
  await openTitle(page);
  const baseline = baselineGame(railwayBundle.network);
  await writeSaveText(page, serializeGame(baseline));
  await page.reload();
  await titleScreen(page).getByRole("button", { name: /^つづきから/ }).click();
  await expect(panelStat(page, "ターン数")).toHaveText(String(BASELINE_TURN_COUNT));
  await expect(page.locator(".toast-host__text", { hasText: FIRST_TURN_NOTICE_TEXT })).toHaveCount(0);
  await expect(gamePanel(page).locator('[role="status"]')).not.toHaveText(FIRST_TURN_NOTICE_TEXT);

  await diceButton(page).click();
  await expect(panelStat(page, "ターン数")).toHaveText(String(BASELINE_TURN_COUNT + 1));
  await expectAnnounced(page);
});

test("hidden tab delays the notice until visible", async ({ page }) => {
  await openTitle(page);
  await startNewGame(page);
  await page.evaluate(() => {
    Object.defineProperty(document, "visibilityState", { configurable: true, value: "hidden" });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await completeOneTurn(page);
  await expect(gamePanel(page).locator('[role="status"]')).not.toHaveText(FIRST_TURN_NOTICE_TEXT);
  await expect.poll(() => page.evaluate((key) => localStorage.getItem(key), FIRST_TURN_NOTICE_KEY)).toBeNull();

  await page.evaluate(() => {
    Object.defineProperty(document, "visibilityState", { configurable: true, value: "visible" });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await expectAnnounced(page);
});

test("a manual turn releases the notice slot after its ordinary summary", async ({ page }) => {
  await openTitle(page);
  await startNewGame(page);
  await observeStatusAnnouncements(page);
  await diceButton(page).click();
  await expect.poll(async () => (await readSave(page))?.turn).toBe(1);
  await expectAnnounced(page);
  const announcements = await readStatusAnnouncements(page);
  const ordinaryIndex = announcements.findIndex(({ text }) => text !== FIRST_TURN_NOTICE_TEXT && /\d+ターン目/.test(text));
  const noticeIndex = announcements.findIndex(({ text }) => text === FIRST_TURN_NOTICE_TEXT);
  expect(ordinaryIndex, JSON.stringify(announcements)).toBeGreaterThanOrEqual(0);
  expect(noticeIndex, JSON.stringify(announcements)).toBeGreaterThan(ordinaryIndex);
  const turnDifference = announcements[noticeIndex]!.turn - announcements[ordinaryIndex]!.turn;
  expect(turnDifference, JSON.stringify(announcements)).toBeGreaterThanOrEqual(0);
  expect(turnDifference, JSON.stringify(announcements)).toBeLessThanOrEqual(1);
});

test.describe("combined notice delivery", () => {
  test.use({ reducedMotion: "no-preference" });

  test("notice waits through rules and announces after ordinary progress", { tag: "@layout" }, async ({ page }) => {
    test.setTimeout(60_000);
    await page.clock.install();
    await openTitle(page);
    await startNewGame(page);
    await freezeClock(page);
    await observeStatusAnnouncements(page);
    await diceButton(page).click();
    await expect(diceMoment(page)).toHaveAttribute("data-stage", "tumble");
    await openGameMenu(page);
    const rulesOpener = gamePanel(page).getByRole("button", { name: "遊び方", exact: true });
    await rulesOpener.click();
    const rules = page.getByRole("dialog", { name: "遊び方" });
    await expect(rules).toBeVisible();

    await advanceTumble(page);
    // `runFor` draws one map frame per 16 ms, so it covers only the timer-driven
    // stages. The movement and the idle wait after the turn are jumped over:
    // running all 30 s frame by frame used up the test timeout on slow CI runners.
    await advanceMovement(page, PAST_ANY_MOVEMENT_MS);
    await page.clock.runFor(PAST_ANY_REVEAL_MS);
    await expect(panelStat(page, "ターン数")).toHaveText("1");
    await expect(diceMoment(page)).toBeHidden();
    await expect(page.locator(".turn-moment-host")).toHaveCount(0);
    await page.clock.fastForward(IDLE_BEHIND_RULES_MS);
    await expect(gamePanel(page).locator('[role="status"]')).not.toHaveText(FIRST_TURN_NOTICE_TEXT);
    await expect(page.locator(".toast-host__text", { hasText: FIRST_TURN_NOTICE_TEXT })).toHaveCount(0);
    await expect.poll(() => page.evaluate((key) => localStorage.getItem(key), FIRST_TURN_NOTICE_KEY)).toBeNull();

    await page.keyboard.press("Escape");
    await expect(rules).toHaveCount(0);
    await expect(rulesOpener).toBeFocused();
    await expectAnnounced(page);
    const announcements = await readStatusAnnouncements(page);
    const ordinaryIndex = announcements.findIndex(({ text }) => text !== FIRST_TURN_NOTICE_TEXT && /\d+ターン目/.test(text));
    const noticeIndex = announcements.findIndex(({ text }) => text === FIRST_TURN_NOTICE_TEXT);
    expect(ordinaryIndex, JSON.stringify(announcements)).toBeGreaterThanOrEqual(0);
    expect(noticeIndex, JSON.stringify(announcements)).toBeGreaterThan(ordinaryIndex);

    await page.setViewportSize(PHONE_VIEWPORT);
    await expectAnnounced(page);
    await expectPhoneNoticeToastClear(page);
    await expectToastPhraseOnOneLine(page, "続きから");
  });
});

test("first completed save notice fits at 320x568", { tag: "@layout" }, async ({ page }) => {
  await page.setViewportSize(PHONE_VIEWPORT);
  await openTitle(page);
  await startNewGame(page);
  await completeOneTurn(page);
  await expectAnnounced(page);
  const inventoryEmpty = await isPhoneInventoryEmpty(page);
  // The fixture's first turn grants no item: the collapsed inventory under the fixed panel (#71).
  expect(inventoryEmpty).toBe(true);
  await expectFixedPhonePanel(page);
  await expectPhoneNoticeToastClear(page);
  await captureNotice(page, "rgts-10b-notice-320x568.png");
  await captureNotice(page, "rgts-14-first-turn-notice-320x568.png");
});
