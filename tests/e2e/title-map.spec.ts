import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import type { Page } from "@playwright/test";
import { LINE_GOALS } from "../../src/features/editions/lineGoals";
import { OPERATOR_GOALS } from "../../src/features/editions/operatorGoals";
import { DEFAULT_GAME_CONFIG } from "../../src/features/game/gameConfig";
import { createItemGame, playItemTurn, resolveItemDiscard, serializeGame } from "../../src/features/game/engine";
import { expect, test } from "./fixtures";
import { CAPITAL_GAME_SEED } from "./fixtures/capital-region/seeds";
import { FIXTURE_GAME_SEED } from "./fixtures/seeds";
import type { RailwayBundle } from "./fixtures/bundle";
import { MAP_HOST } from "./support/mapStub";
import {
  gamePanel,
  readMap,
  returnToTitle,
  startNewGame,
  titleScreen,
  writeSaveText,
} from "./support/app";

const CHOSEN_GOALS = [...LINE_GOALS, ...OPERATOR_GOALS];
const DESKTOP_VIEWPORT = { width: 1280, height: 800 };
const RESIZED_DESKTOP_VIEWPORT = { width: 1024, height: 768 };
const PHONE_VIEWPORT = { width: 320, height: 568 };
/** Half of the compact casing (14px): the least any window draws around the track. */
const LOOP_HALF_WIDTH_PX = 7;
const TAP_TARGET_MIN_PX = 44;
/** Room the goal picker keeps for its arrow. */
const PICKER_ARROW_PX = 24;
const TITLE_PADDING_PHONE_PX = 24;
/** Windows the title was drawn for, plus the smallest supported phone in both directions. */
const TITLE_VIEWPORTS = {
  "desktop and tablet": [
    { width: 1440, height: 900 }, { width: 1280, height: 800 }, { width: 1180, height: 820 }, { width: 820, height: 1180 },
  ],
  phone: [{ width: 390, height: 844 }, { width: 844, height: 390 }, PHONE_VIEWPORT, { width: 568, height: 320 }],
};
const SCREENSHOT_DIRECTORY = resolve(process.cwd(), ".claude/logs/screenshots");
/** Every goal and size frames the shipped network anew, which a software-rendered CI browser does slowly. */
const GOAL_TITLES_TIMEOUT_MS = 90_000;
const COMPLETION_TURN_LIMIT = 100;

test.use({ dataset: "capital-region", gameSeed: CAPITAL_GAME_SEED });

async function screenshot(page: Page, name: string): Promise<void> {
  mkdirSync(SCREENSHOT_DIRECTORY, { recursive: true });
  await page.screenshot({ path: resolve(SCREENSHOT_DIRECTORY, `rgts-11-${name}.png`) });
}

async function screenshot12b(page: Page, name: string): Promise<void> {
  mkdirSync(SCREENSHOT_DIRECTORY, { recursive: true });
  await page.screenshot({ path: resolve(SCREENSHOT_DIRECTORY, `rgts-12b-${name}.png`) });
}

/** With a save the ticket nearly fills the smallest phone, so the loop is framed around the whole window behind it. */
async function expectLoopCentred(page: Page, bundle: RailwayBundle, padding: number): Promise<void> {
  const target = bundle.network.servicesById.get(DEFAULT_GAME_CONFIG.targetServiceId);
  if (!target) throw new Error("The capital-region fixture needs the configured target service");
  const points = Object.values(target.platformCoordinates);
  await expect.poll(async () => {
    const projected = await page.evaluate((coordinates) => {
      const map = (window as unknown as { __sugorokuE2E: { map: { project(point: [number, number]): { x: number; y: number } } } }).__sugorokuE2E.map;
      return coordinates.map((point) => map.project(point));
    }, points);
    const viewport = page.viewportSize();
    if (!viewport || projected.length === 0) return false;
    const xs = projected.map(({ x }) => x);
    const ys = projected.map(({ y }) => y);
    const left = Math.min(...xs);
    const right = viewport.width - Math.max(...xs);
    const top = Math.min(...ys);
    const bottom = viewport.height - Math.max(...ys);
    return projected.every(({ x, y }) => x >= padding - 2 && x <= viewport.width - padding + 2 &&
      y >= padding - 2 && y <= viewport.height - padding + 2) &&
      Math.abs(left - right) <= 4 && Math.abs(top - bottom) <= 4;
  }).toBe(true);
}

/** The drawn loop and the start pin lie in the open map area: inside the window and clear of the ticket. */
async function expectLoopBesideTicket(page: Page, bundle: RailwayBundle): Promise<void> {
  const target = bundle.network.servicesById.get(DEFAULT_GAME_CONFIG.targetServiceId);
  if (!target) throw new Error("The capital-region fixture needs the configured target service");
  await expectLinesBesideTicket(page, Object.values(target.platformCoordinates));
}

async function expectLinesBesideTicket(page: Page, points: readonly (readonly [number, number])[]): Promise<void> {
  await expect.poll(() => page.evaluate(({ coordinates, halfWidth }) => {
    const map = (window as unknown as { __sugorokuE2E: { map: { project(point: [number, number]): { x: number; y: number } } } }).__sugorokuE2E.map;
    const ticket = document.querySelector(".title-ticket")?.getBoundingClientRect();
    const pin = ["ring", "name"].map((part) => document.querySelector(`.map-title-pin__${part}`)?.getBoundingClientRect());
    if (!ticket || !pin[0] || !pin[1]) return "ticket or pin missing";
    const projected = coordinates.map(([x, y]) => map.project([x, y]));
    const xs = projected.map(({ x }) => x);
    const ys = projected.map(({ y }) => y);
    const loop = {
      left: Math.min(...xs) - halfWidth, right: Math.max(...xs) + halfWidth,
      top: Math.min(...ys) - halfWidth, bottom: Math.max(...ys) + halfWidth,
    };
    for (const [name, box] of [["loop", loop], ["pin", pin[0]], ["pin name", pin[1]]] as const) {
      if (box.left < 0 || box.top < 0 || box.right > innerWidth || box.bottom > innerHeight) return `${name} leaves the window`;
      if (box.left < ticket.right && box.right > ticket.left && box.top < ticket.bottom && box.bottom > ticket.top) return `${name} meets the ticket`;
    }
    return "framed";
  }, { coordinates: points, halfWidth: LOOP_HALF_WIDTH_PX })).toBe("framed");
}

/** Every title action can be brought into the window, is large enough to tap, and is not covered. */
async function expectActionsReachable(page: Page, names: readonly RegExp[]): Promise<void> {
  await expect(page.locator(".title-ticket__gate").getByRole("button")).toHaveCount(names.length);
  for (const name of names) {
    const button = titleScreen(page).getByRole("button", { name });
    await button.scrollIntoViewIfNeeded();
    await button.click({ trial: true });
    // Firefox reports 44px as 43.99997.
    expect(Number((await button.boundingBox())!.height.toFixed(2))).toBeGreaterThanOrEqual(TAP_TARGET_MIN_PX);
  }
}

test("network failure keeps the title, disabled play and reload", { tag: "@layout" }, async ({ page, mapStub }, testInfo) => {
  mapStub.failStyle = true;
  let stationRequests = 0;
  await page.route("**/data/stations.json", (route) => {
    stationRequests += 1;
    return route.fulfill({ status: 500, body: "" });
  });
  await page.setViewportSize(testInfo.project.name === "desktop-chromium" ? DESKTOP_VIEWPORT : PHONE_VIEWPORT);
  await page.goto("/");

  await expect(titleScreen(page)).toBeVisible();
  await expect(titleScreen(page).getByRole("button", { name: "はじめから", exact: true })).toBeDisabled();
  await expect(titleScreen(page).getByRole("button", { name: "遊び方", exact: true })).toBeVisible();
  await expect(page.locator(".title-map-placeholder")).toHaveCount(0);
  await expect(page.locator(".maplibregl-ctrl-attrib")).toBeVisible();
  await expect(page.getByText("ゲームを開始できません", { exact: false })).toBeVisible();
  await expect(page.getByText("データの読み込みに失敗しました", { exact: false })).toBeVisible();
  const reloadButton = titleScreen(page).getByRole("button", { name: "再読み込み", exact: true });
  await expect(reloadButton).toBeVisible();
  await reloadButton.click();
  await expect.poll(() => stationRequests).toBe(2);
  await expect(titleScreen(page).getByRole("button", { name: "再読み込み", exact: true })).toBeVisible();
});

test("map navigation follows title game and clear modes", { tag: "@layout" }, async ({ page, railwayBundle }) => {
  let completed = createItemGame(DEFAULT_GAME_CONFIG, FIXTURE_GAME_SEED, railwayBundle.network);
  while (completed.status === "playing" && completed.turn < COMPLETION_TURN_LIMIT) {
    const result = playItemTurn(completed, {}, railwayBundle.network);
    completed = result.state.pending?.kind === "discard"
      ? resolveItemDiscard(result.state, result.state.pending.item.id).state
      : result.state;
  }
  if (completed.status !== "completed") throw new Error("Fixture trajectory did not complete");

  await page.setViewportSize(DESKTOP_VIEWPORT);
  await page.goto("/");
  await expect(titleScreen(page)).toBeVisible();
  await expect(page.locator(".map-overview")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Zoom in", exact: true })).toHaveCount(0);
  await expect(page.locator(".maplibregl-ctrl-attrib")).toBeVisible();
  await expect.poll(async () => (await readMap(page))?.styleLoaded).toBe(true);
  await expect(page.locator(".title-map-placeholder")).toHaveCount(0);
  await screenshot12b(page, "title-desktop");

  await page.setViewportSize(PHONE_VIEWPORT);
  await expect(page.locator(".map-overview")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Zoom in", exact: true })).toHaveCount(0);
  await screenshot12b(page, "title-320x568");

  await page.setViewportSize(DESKTOP_VIEWPORT);
  await startNewGame(page);
  await expect.poll(async () => (await readMap(page))?.styleLoaded).toBe(true);
  await expect(page.locator(".map-overview")).toBeVisible();
  await expect(page.getByRole("button", { name: "Zoom in", exact: true })).toBeVisible();
  await screenshot12b(page, "game-desktop");

  await writeSaveText(page, serializeGame(completed));
  await page.reload();
  await expect.poll(async () => (await readMap(page))?.styleLoaded).toBe(true);
  const clearButton = page.getByRole("button", { name: `クリア結果を見る ${completed.turn}ターンでクリア`, exact: true });
  await expect(clearButton).toBeVisible();
  await clearButton.click();
  await expect(page.getByRole("region", { name: "クリア！" })).toBeVisible();
  await expect(page.locator(".map-overview")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Zoom in", exact: true })).toHaveCount(0);
  await expect(page.locator(".maplibregl-ctrl-attrib")).toBeVisible();
  await screenshot12b(page, "clear-desktop");
});

test("title refits target loop on return and resize", { tag: "@layout" }, async ({ page, railwayBundle }) => {
  await page.setViewportSize(DESKTOP_VIEWPORT);
  await page.goto("/");
  await expect(titleScreen(page)).toBeVisible();
  await expect.poll(async () => (await readMap(page))?.styleLoaded).toBe(true);
  await expectLoopBesideTicket(page, railwayBundle);
  await screenshot(page, "title-desktop");

  await startNewGame(page);
  await expect.poll(async () => (await readMap(page))?.styleLoaded).toBe(true);
  await screenshot(page, "game-from-title-desktop");

  await gamePanel(page).getByRole("button", { name: "メニュー", exact: true }).click();
  await returnToTitle(page);
  await expect(titleScreen(page)).toBeVisible();
  await expectLoopBesideTicket(page, railwayBundle);

  await page.setViewportSize(RESIZED_DESKTOP_VIEWPORT);
  await expectLoopBesideTicket(page, railwayBundle);
  await screenshot(page, "title-resized-desktop");

  await page.setViewportSize(PHONE_VIEWPORT);
  await expectLoopCentred(page, railwayBundle, TITLE_PADDING_PHONE_PX);
  await screenshot(page, "title-320x568");
});

for (const [group, viewports] of Object.entries(TITLE_VIEWPORTS)) {
  for (const withSave of [false, true]) {
    test(`${group} titles ${withSave ? "with" : "without"} a save show the loop beside the ticket and reach every action`, { tag: "@layout" }, async ({ page, railwayBundle }) => {
      await page.goto("/");
      if (withSave) {
        await writeSaveText(page, serializeGame(createItemGame(DEFAULT_GAME_CONFIG, FIXTURE_GAME_SEED, railwayBundle.network)));
        await page.reload();
      }
      await expect.poll(async () => (await readMap(page))?.styleLoaded).toBe(true);
      for (const viewport of viewports) {
        // Short landscape has no height for the version line; クレジット leads to 更新情報 there.
        const shortLandscape = viewport.width >= 540 && viewport.width > viewport.height && viewport.height <= 500;
        const always = [/^はじめから$/, /^みんなで遊ぶ/, /^遊び方$/, /^記録$/, /^クレジット$/, ...(shortLandscape ? [] : [/^v[\d.]+ 更新情報$/])];
        await page.setViewportSize(viewport);
        if (withSave && viewport === PHONE_VIEWPORT) await expectLoopCentred(page, railwayBundle, TITLE_PADDING_PHONE_PX);
        else await expectLoopBesideTicket(page, railwayBundle);
        await expectActionsReachable(page, withSave ? [/^つづきから/, ...always, /^セーブを削除$/] : always);
      }
    });
  }
}

test.describe("goals beside the lap", () => {
  test.use({ dataset: "real" });
  for (const [group, viewports] of Object.entries(TITLE_VIEWPORTS)) {
    test(`${group} titles show the lines of the chosen goal beside the ticket`, { tag: "@layout" }, async ({ page, railwayBundle }) => {
      test.setTimeout(GOAL_TITLES_TIMEOUT_MS);
      await page.goto("/");
      await expect.poll(async () => (await readMap(page))?.styleLoaded).toBe(true);
      const picker = titleScreen(page).getByRole("combobox", { name: "目標", exact: true });
      // The most lines, the longest name, and the widest area.
      for (const id of ["tokyo-metro", "yokohama-subway", "both-loops"]) {
        const { config, ticket, starts } = CHOSEN_GOALS.find((goal) => goal.id === id)!;
        const points = config.coverServiceIds!.flatMap((serviceId) =>
          Object.values(railwayBundle.network.servicesById.get(serviceId)!.platformCoordinates));
        await picker.selectOption(id);
        const stops = titleScreen(page).locator(".title-ticket__stop");
        const startPicker = titleScreen(page).getByRole("combobox", { name: "スタート", exact: true });
        if (starts) {
          await expect(startPicker.getByRole("option")).toHaveText(starts.map((start) => start.ticket.start));
          await expect(startPicker).toHaveValue(config.startStationId);
          await expect(stops.last()).toHaveText(`ゴール ${ticket.goal}`);
        } else await expect(stops).toHaveText([`スタート ${ticket.start}`, `ゴール ${ticket.goal}`]);
        await expect(titleScreen(page).locator(".title-ticket__course")).toContainText(ticket.distance);
        for (const viewport of viewports) {
          await page.setViewportSize(viewport);
          await expectLinesBesideTicket(page, points);
          const box = (await picker.boundingBox())!;
          expect(Number(box.height.toFixed(2))).toBeGreaterThanOrEqual(TAP_TARGET_MIN_PX);
          if (starts) {
            const startBox = (await startPicker.boundingBox())!;
            expect(Number(startBox.height.toFixed(2))).toBeGreaterThanOrEqual(TAP_TARGET_MIN_PX);
            expect(startBox.y).toBeGreaterThanOrEqual(box.y + box.height);
            const course = (await page.locator(".title-ticket__course").boundingBox())!;
            const printed = (await page.locator(".title-ticket__route").boundingBox())!;
            expect(course.x + course.width).toBeLessThanOrEqual(printed.x + printed.width);
          }
          // The name is never cut, whatever happens to the length beside it.
          const name = (await page.locator(".goal-picker__value > span").first().boundingBox())!;
          expect(name.x + name.width).toBeLessThanOrEqual(box.x + box.width - PICKER_ARROW_PX);
          await titleScreen(page).getByRole("button", { name: "はじめから", exact: true }).click({ trial: true });
        }
      }
    });
  }
});

test("the loop is framed again after a view change or a deleted save", { tag: "@layout" }, async ({ page, railwayBundle }) => {
  const saved = createItemGame(DEFAULT_GAME_CONFIG, FIXTURE_GAME_SEED, railwayBundle.network);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await writeSaveText(page, serializeGame(saved));
  await page.reload();
  await expect.poll(async () => (await readMap(page))?.styleLoaded).toBe(true);
  await expectLoopBesideTicket(page, railwayBundle);
  const zoom = () => page.evaluate(() => (window as unknown as { __sugorokuE2E: { map: { getZoom(): number } } }).__sugorokuE2E.map.getZoom());
  const zoomWithSave = await zoom();

  await titleScreen(page).getByRole("button", { name: "クレジット", exact: true }).click();
  await expect(page.locator(".title-ticket")).toHaveCount(0);
  expect(await zoom()).toBe(zoomWithSave);
  await page.getByRole("button", { name: "タイトルへ戻る", exact: true }).click();
  await expectLoopBesideTicket(page, railwayBundle);

  // The ticket gets shorter without the save, so the loop is drawn larger.
  await titleScreen(page).getByRole("button", { name: "セーブを削除", exact: true }).click();
  await page.getByRole("button", { name: "削除する", exact: true }).click();
  await expect.poll(zoom).toBeGreaterThan(zoomWithSave);
  await expectLoopBesideTicket(page, railwayBundle);
});

test("title stays readable through delayed paint and map failure", { tag: "@layout" }, async ({ page }) => {
  mkdirSync(SCREENSHOT_DIRECTORY, { recursive: true });
  let releaseFirstStyle: () => void = () => undefined;
  const firstStyleGate = new Promise<void>((resolve) => { releaseFirstStyle = resolve; });
  let styleRequests = 0;
  await page.route(`${MAP_HOST}/styles/**`, async (route) => {
    styleRequests += 1;
    if (styleRequests === 1) await firstStyleGate;
    if (styleRequests === 2) {
      await route.abort("connectionrefused");
      return;
    }
    await route.fallback();
  });

  await page.setViewportSize(DESKTOP_VIEWPORT);
  await page.goto("/");
  const placeholder = page.locator(".title-map-placeholder");
  await expect(titleScreen(page)).toBeVisible();
  await expect(placeholder).toHaveCount(0);
  await page.screenshot({ path: resolve(SCREENSHOT_DIRECTORY, "rgts-12a-title-readable-desktop.png") });

  await page.setViewportSize(PHONE_VIEWPORT);
  await expect(titleScreen(page)).toBeVisible();
  await expect(placeholder).toHaveCount(0);
  await page.screenshot({ path: resolve(SCREENSHOT_DIRECTORY, "rgts-12a-title-readable-320x568.png") });

  releaseFirstStyle();
  await expect.poll(async () => (await readMap(page))?.styleLoaded).toBe(true);
  await expect(titleScreen(page)).toBeVisible();
  await expect(placeholder).toHaveCount(0);

  await page.setViewportSize(DESKTOP_VIEWPORT);
  await page.reload();
  const errorBanner = page.getByRole("alert").filter({ hasText: "地図の読み込みに失敗しました。" });
  await expect(errorBanner).toBeVisible();
  await expect(titleScreen(page)).toBeVisible();
  await expect(placeholder).toHaveCount(0);
  await page.screenshot({ path: resolve(SCREENSHOT_DIRECTORY, "rgts-12a-title-readable-failure-desktop.png") });

  await errorBanner.getByRole("button", { name: "再試行" }).click();
  await expect(errorBanner).toBeHidden();
  await expect.poll(async () => (await readMap(page))?.styleLoaded).toBe(true);
  await expect(titleScreen(page)).toBeVisible();
  await expect(placeholder).toHaveCount(0);
  expect(styleRequests).toBe(3);
});
