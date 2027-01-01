import type { Page } from "@playwright/test";
import type { ItemGameState } from "../../src/types/network";
import { beginItemTurn, finishItemTurn, playItemTurn, serializeGame, shortestRoute } from "../../src/features/game/engine";
import { createPresentationResolver } from "../../src/features/game/presentationResolver";
import { advance } from "../../src/features/game/engine/movement";
import { ITEM_DESCRIPTIONS, ITEM_SHORT_NAMES, itemTiming } from "../../src/features/game/itemPresentation";
import { legalAdjustments } from "../../src/features/game/itemRollAdjust";
import { expect, test } from "./fixtures";
import { itemScenario, type ItemScenario } from "./fixtures/itemScenarios";
import type { RailwayBundle } from "./fixtures/bundle";
import { MAP_STYLE_URL, SOURCE_IDS } from "../../src/features/map/mapConfig";
import {
  closeGameLog,
  diceButton,
  diceMoment,
  followSwitch,
  freezeClock,
  gamePanel,
  inventoryItem,
  openClearHistory,
  openGameLog,
  openGameMenu,
  panelStat,
  readMap,
  SAVE_STORAGE_KEY,
  stampsExpected,
  useInventoryItem,
  writeSaveText,
  rollDecisionDialog,
} from "./support/app";
import { advanceArrival, advanceMovement, advanceStamps, advanceTumble } from "./support/turnMoments";
import { expectSavedHistoryRowFields } from "./support/clearHistory";
import { seedGameSettings } from "./support/settings";

test.use({ dataset: "fixture" });

async function itemSave(page: Page): Promise<ItemGameState> {
  return page.evaluate((key) => JSON.parse(localStorage.getItem(key)!), SAVE_STORAGE_KEY);
}

async function restore(page: Page, game: ItemGameState): Promise<void> {
  await page.goto("/");
  await writeSaveText(page, serializeGame(game));
  await page.reload();
  await page.getByRole("button", { name: /つづきから/ }).click();
  await expect(gamePanel(page)).toBeVisible();
}

async function scenario(page: Page, bundle: RailwayBundle, name: ItemScenario): Promise<ItemGameState> {
  const game = itemScenario(name, bundle.network);
  await restore(page, game);
  return game;
}

interface PreviewRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

const ORIGIN_MARKER_HALF_SIZE_PX = 15;
const VIEWPORT_TOLERANCE_PX = 1;
const PREVIEW_CAMERA_CENTER_TOLERANCE = 0.00001;

async function expectPreviewGeometryVisible(page: Page, expectedCalloutCount: number): Promise<void> {
  const geometry = await page.evaluate(async ({ markerSourceId, markerHalfSize }) => {
    interface TestMap {
      getContainer(): HTMLElement;
      getPadding(): { top: number; right: number; bottom: number; left: number };
      project(position: [number, number]): { x: number; y: number };
      isMoving(): boolean;
      on(event: "idle" | "moveend", listener: () => void): void;
      off(event: "idle" | "moveend", listener: () => void): void;
      getSource(id: string): {
        getData(): Promise<{ features: { geometry: { coordinates: [number, number] } }[] }>;
      } | undefined;
    }
    const map = (window as Window & { __sugorokuE2E?: { map?: TestMap | null } }).__sugorokuE2E?.map;
    if (!map) return null;
    const toRect = (element: Element): PreviewRect => {
      const rect = element.getBoundingClientRect();
      return { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom };
    };
    const mapRect = toRect(map.getContainer());
    const calloutElements = [...document.querySelectorAll<HTMLElement>("[data-map-adjustment-callout]")];
    const bubbles = calloutElements.flatMap((element) => {
      const bubble = element.querySelector<HTMLElement>(".map-adjustment-callout__bubble");
      const leader = element.querySelector<HTMLElement>(".map-adjustment-callout__leader");
      return [bubble, leader].filter((part): part is HTMLElement => part !== null).map(toRect);
    });
    const obstacles = [...document.querySelectorAll<HTMLElement>(
      ".game-panel, .item-adjustment, .map-overview, .maplibregl-ctrl-top-left, .maplibregl-ctrl-top-right, " +
        ".maplibregl-ctrl-bottom-left, .maplibregl-ctrl-bottom-right",
    )]
      .filter((element) => element.getClientRects().length > 0 &&
        (element instanceof HTMLDialogElement ? element.open : true))
      .map(toRect);
    const source = await map.getSource(markerSourceId)?.getData();
    const origin = source?.features[0]?.geometry.coordinates;
    const projected = origin ? map.project(origin) : null;
    const originMarker = projected
      ? {
          left: mapRect.left + projected.x - markerHalfSize,
          top: mapRect.top + projected.y - markerHalfSize,
          right: mapRect.left + projected.x + markerHalfSize,
          bottom: mapRect.top + projected.y + markerHalfSize,
        }
      : null;
    return {
      mapRect,
      bubbles,
      obstacles,
      originMarker,
      calloutCount: calloutElements.length,
      padding: map.getPadding(),
    };
  }, { markerSourceId: SOURCE_IDS.currentPosition, markerHalfSize: ORIGIN_MARKER_HALF_SIZE_PX });

  expect(geometry).not.toBeNull();
  if (!geometry) throw new Error("The map preview geometry must be available");
  expect(geometry.padding).toEqual({ top: 0, right: 0, bottom: 0, left: 0 });
  expect(geometry.calloutCount).toBe(expectedCalloutCount);
  expect(geometry.originMarker, "the origin marker must be present in the map source").not.toBeNull();
  if (!geometry.originMarker) throw new Error("The origin marker must be available for preview geometry checks");
  const targets = [...geometry.bubbles, geometry.originMarker];
  for (const target of targets) {
    expect(target.left).toBeGreaterThanOrEqual(geometry.mapRect.left - VIEWPORT_TOLERANCE_PX);
    expect(target.top).toBeGreaterThanOrEqual(geometry.mapRect.top - VIEWPORT_TOLERANCE_PX);
    expect(target.right).toBeLessThanOrEqual(geometry.mapRect.right + VIEWPORT_TOLERANCE_PX);
    expect(target.bottom).toBeLessThanOrEqual(geometry.mapRect.bottom + VIEWPORT_TOLERANCE_PX);
    for (const obstacle of geometry.obstacles) {
      const intersects = target.left < obstacle.right && target.right > obstacle.left &&
        target.top < obstacle.bottom && target.bottom > obstacle.top;
      expect(intersects, `preview target ${JSON.stringify(target)} overlaps ${JSON.stringify(obstacle)}`).toBe(false);
    }
  }
}

async function expectPreviewCalloutsVisible(page: Page, expectedCalloutCount: number): Promise<void> {
  const callouts = page.locator("[data-map-adjustment-callout]");
  await expect(callouts).toHaveCount(expectedCalloutCount);
  for (let index = 0; index < expectedCalloutCount; index += 1) {
    await expect(callouts.nth(index)).toBeVisible();
  }
  await expectPreviewGeometryVisible(page, expectedCalloutCount);
}

async function actAndWaitForPreviewMapSettled(page: Page, action: () => Promise<void>): Promise<void> {
  await page.evaluate(() => {
    interface TestMap {
      isMoving(): boolean;
      on(event: "idle" | "moveend", listener: () => void): void;
      off(event: "idle" | "moveend", listener: () => void): void;
    }
    interface MapWaiter {
      map: TestMap;
      settled: boolean;
      active: boolean;
      cleanup: () => void;
      start: () => void;
    }
    const windowWithWaiter = window as Window & { __rollAdjustmentMapWaiter?: MapWaiter };
    const map = (window as Window & { __sugorokuE2E?: { map?: TestMap | null } }).__sugorokuE2E?.map;
    if (!map) throw new Error("The map must be available before waiting for preview layout");
    const waiter: MapWaiter = {
      map,
      settled: false,
      active: false,
      cleanup: () => {},
      start: () => {},
    };
    const onSettled = () => {
      if (!waiter.active || map.isMoving()) return;
      waiter.settled = true;
    };
    waiter.cleanup = () => {
      map.off("idle", onSettled);
      map.off("moveend", onSettled);
    };
    waiter.start = () => { waiter.active = true; };
    map.on("idle", onSettled);
    map.on("moveend", onSettled);
    windowWithWaiter.__rollAdjustmentMapWaiter = waiter;
  });

  await page.evaluate(() => {
    const waiter = (window as Window & { __rollAdjustmentMapWaiter?: { start(): void } })
      .__rollAdjustmentMapWaiter;
    if (!waiter) throw new Error("The preview map settle waiter was not registered");
    waiter.start();
  });
  await action();
  await page.waitForFunction(() => {
    const waiter = (window as Window & {
      __rollAdjustmentMapWaiter?: { map: { isMoving(): boolean }; settled: boolean };
    }).__rollAdjustmentMapWaiter;
    return waiter?.settled === true && !waiter.map.isMoving();
  });
  await page.evaluate(() => {
    const windowWithWaiter = window as Window & { __rollAdjustmentMapWaiter?: { cleanup(): void } };
    windowWithWaiter.__rollAdjustmentMapWaiter?.cleanup();
    delete windowWithWaiter.__rollAdjustmentMapWaiter;
  });
}

async function finishReducedTurn(page: Page, turnBefore: number): Promise<void> {
  const adjustment = rollDecisionDialog(page);
  await expect.poll(async () => {
    const save = await itemSave(page);
    return await adjustment.isVisible() || save.turn === turnBefore + 1 || save.pending?.kind === "discard";
  }).toBe(true);
  if (await adjustment.isVisible()) await adjustment.getByRole("button", { name: "そのまま続ける" }).click();
  await expect.poll(async () => {
    const save = await itemSave(page);
    return save.pending?.kind === "discard" || save.turn === turnBefore + 1;
  }).toBe(true);
}

function notices(page: Page) {
  return page.getByRole("region", { name: "アイテムのお知らせ" });
}

test("the default edition starts an item game without a rules picker", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "はじめから" }).click();
  expect((await itemSave(page)).config.rulesetVersion).toBe("tokyo-suburban-items-5");
  await expect(page.getByRole("heading", { name: "アイテム（3枠）" })).toBeVisible();
  await expect(gamePanel(page).locator("[role=status]")).toHaveCount(1);
  await expect(gamePanel(page).getByRole("status")).toContainText("サイコロを振れます");
});

test("stages and uses a double ticket, shows physical movement and restores its notice", async ({ page, railwayBundle }) => {
  const base = await scenario(page, railwayBundle, "double");
  const slot = inventoryItem(page, "倍速券");
  await useInventoryItem(page, "倍速券");
  await expect(slot).toHaveClass(/item-slot--selected/);
  await expect(slot.getByRole("button", { name: "倍速券（選択中）の詳細" })).toBeVisible();
  await expect(gamePanel(page).locator(".item-staged-summary")).toContainText("倍速券");
  await expect(gamePanel(page).getByRole("status")).toContainText("倍速券を選択中");
  expect((await itemSave(page)).turn).toBe(base.turn);
  await diceButton(page).click();
  await finishReducedTurn(page, base.turn);
  await openGameLog(page);
  await expect(notices(page)).toContainText("倍速券を使いました");
  const arrived = await itemSave(page);
  const record = arrived.movementHistory.at(-1)!;
  if (record.kind !== "item-ride") throw new Error("Expected ride");
  expect(record.pips).toBe(record.effectiveFace * 2);
  await expect(panelStat(page, "出目")).toContainText(`${record.physicalHops}駅移動`);
  await restore(page, arrived);
  await openGameLog(page);
  await expect(notices(page)).toContainText("倍速券を使いました");
});

test("inventory shows icon slots with short names, persistent descriptions and no tooltip", { tag: "@layout" }, async ({ page, railwayBundle }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "はじめから" }).click();
  await expect(gamePanel(page).locator(".item-slot--empty")).toHaveText(["空き枠", "空き枠", "空き枠"]);
  await expect(gamePanel(page).locator(".item-slot button")).toHaveCount(0);
  const base = await scenario(page, railwayBundle, "double");
  const heading = page.getByRole("heading", { name: "アイテム（3枠）" });
  await expect(heading).toBeAttached();
  for (const item of base.inventory) {
    const slot = inventoryItem(page, ITEM_DESCRIPTIONS[item.kind].name);
    await expect(slot.locator(".item-slot__short")).toHaveText(ITEM_SHORT_NAMES[item.kind]);
    await expect(slot.getByRole("heading", { name: ITEM_DESCRIPTIONS[item.kind].name })).toBeAttached();
    const button = slot.getByRole("button");
    const box = await button.boundingBox();
    expect(box?.width).toBeGreaterThanOrEqual(44);
    expect(box?.height).toBeGreaterThanOrEqual(44);
    const description = page.locator(`#${await button.getAttribute("aria-describedby")}`);
    await expect(description).toContainText(ITEM_DESCRIPTIONS[item.kind].effect);
    await expect(description).toContainText(itemTiming(item.kind));
  }
  await expect(gamePanel(page).locator(".item-slot--empty")).toHaveCount(3 - base.inventory.length);
  const slot = inventoryItem(page, "倍速券");
  const button = slot.getByRole("button");
  await button.hover();
  await button.focus();
  await expect(page.getByRole("tooltip")).toHaveCount(0);
  await expect(gamePanel(page).getByRole("dialog", { name: "倍速券", exact: true })).toBeHidden();
});

test("Escape on a focused slot clears the staged item", async ({ page, railwayBundle }) => {
  const base = await scenario(page, railwayBundle, "double");
  const slot = inventoryItem(page, "倍速券");
  const button = slot.getByRole("button");
  await useInventoryItem(page, "倍速券");
  await expect(slot).toHaveClass(/item-slot--selected/);
  await expect(slot.getByRole("button", { name: "倍速券（選択中）の詳細" })).toBeVisible();
  await expect(gamePanel(page).getByRole("status")).toContainText("倍速券を選択中");
  const staged = gamePanel(page).locator(".item-staged-summary");
  await expect(staged).toContainText("倍速券");
  await page.mouse.move(0, 0);
  await button.evaluate((element: HTMLButtonElement) => element.blur());
  await button.focus();
  await expect(gamePanel(page).getByRole("status")).toContainText("倍速券を選択中");
  await expect(staged).toContainText("倍速券");
  await expect(slot).toHaveClass(/item-slot--selected/);
  expect((await itemSave(page)).turn).toBe(base.turn);
  await page.keyboard.press("Escape");
  await expect(staged).toHaveCount(0);
  await expect(slot).not.toHaveClass(/item-slot--selected/);
  await expect(slot.getByRole("button", { name: "倍速券の詳細" })).toBeVisible();
  await expect(gamePanel(page).getByRole("status")).not.toContainText("倍速券を選択中");
});

test("the passive certificate slot shows timing without the redundant passive hint", async ({ page, railwayBundle }) => {
  await scenario(page, railwayBundle, "certificate");
  const slot = inventoryItem(page, "遅延証明書");
  const button = slot.getByRole("button");
  const description = page.locator(`#${await button.getAttribute("aria-describedby")}`);
  await expect(description).toContainText(ITEM_DESCRIPTIONS["delay-certificate"].effect);
  await expect(description).toContainText("持っていると自動で発動");
  await expect(description).not.toContainText("持っていると自動で発動するアイテムです");
  await expect(button).not.toHaveAttribute("aria-disabled");
  await expect(button).not.toHaveAttribute("aria-pressed");
  await expect(button).toHaveAttribute("aria-expanded", "false");
  await button.click();
  const card = gamePanel(page).getByRole("dialog", { name: "遅延証明書", exact: true });
  await expect(card).toBeVisible();
  await expect(card.getByRole("button", { name: "使う" })).toHaveCount(0);
  await expect(gamePanel(page).locator(".item-staged-summary")).toHaveCount(0);
});

test("inventory height does not depend on how many slots are filled", async ({ page, railwayBundle }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "はじめから" }).click();
  const freshHeight = await gamePanel(page).locator(".item-inventory").evaluate((element) => element.getBoundingClientRect().height);
  await scenario(page, railwayBundle, "discard");
  const fullHeight = await gamePanel(page).locator(".item-inventory").evaluate((element) => element.getBoundingClientRect().height);
  expect(Math.abs(freshHeight - fullHeight)).toBeLessThanOrEqual(1);
});

test("reduced motion leaves slot buttons without transitions", async ({ page, railwayBundle }) => {
  await scenario(page, railwayBundle, "double");
  const durations = await inventoryItem(page, "倍速券").getByRole("button").evaluate((element) => getComputedStyle(element).transitionDuration);
  expect(durations.split(",").map((entry) => entry.trim())).toEqual(["0s", "0s", "0s"]);
});

test("a touch tap opens an item card and stages it", { tag: "@layout" }, async ({ page, railwayBundle }) => {
  test.skip(!test.info().project.use.hasTouch, "needs a touch device");
  await scenario(page, railwayBundle, "double");
  const slot = inventoryItem(page, "倍速券");
  await slot.getByRole("button").tap();
  const card = gamePanel(page).getByRole("dialog", { name: "倍速券", exact: true });
  await expect(card).toBeVisible();
  await card.getByRole("button", { name: "使う", exact: true }).tap();
  await expect(slot).toHaveClass(/item-slot--selected/);
  await expect(gamePanel(page).getByRole("status")).toContainText("倍速券を選択中");
});

for (const delta of [-1, 1] as const) {
  test(`pending reload retains the same die and supports adjustment ${delta}`, async ({ page, railwayBundle }) => {
    const base = await scenario(page, railwayBundle, "adjust");
    await diceButton(page).click();
    const dialog = page.getByRole("dialog", { name: "出目を調整しますか？" });
    await expect(dialog.getByRole("heading")).toBeFocused();
    const pending = await itemSave(page);
    if (pending.pending?.kind !== "roll") throw new Error("Expected pending roll");
    const raw = pending.pending.rawRoll;
    await expect(dialog.getByRole("status")).toContainText(`出目は${raw}`);
    await page.reload();
    await page.getByRole("button", { name: /つづきから/ }).click();
    await expect(dialog.getByRole("heading")).toBeFocused();
    expect((await itemSave(page)).pending).toEqual(pending.pending);
    await expect(page.locator('.game-panel [role="status"], .item-adjustment [role="status"]')).toHaveCount(1);
    await expect(dialog.locator("[role=status]")).toHaveCount(1);
    await dialog.getByRole("radio", { name: delta === -1 ? /−1/ : /\+1/ }).check();
    await dialog.getByRole("button", { name: `出目${raw + delta}で続ける` }).click();
    await expect(dialog).toBeHidden();
    await expect(diceButton(page)).toBeFocused();
    const record = (await itemSave(page)).movementHistory.at(-1)!;
    expect(record).toMatchObject({ turn: base.turn + 1, rawRoll: raw, effectiveFace: raw + delta, adjustment: { delta } });
    await expect(gamePanel(page).getByRole("status")).toContainText(`調整後${raw + delta}`);
  });
}

test("roll adjustment landing map preview", { tag: "@layout" }, async ({ page, railwayBundle }) => {
  await seedGameSettings(page, { speedId: "normal", follow: false, presentationLevel: "important" });
  const base = await scenario(page, railwayBundle, "adjust");
  await expect.poll(async () => readMap(page)).not.toBeNull();
  await page.evaluate(() => {
    interface TestMap {
      jumpTo(options: { center: [number, number]; zoom: number }): void;
    }
    const map = (window as Window & { __sugorokuE2E?: { map?: TestMap | null } }).__sugorokuE2E?.map;
    if (!map) throw new Error("The map must be available before opening the preview");
    map.jumpTo({ center: [-120, 30], zoom: 12 });
  });
  await actAndWaitForPreviewMapSettled(page, () => diceButton(page).click());
  const dialog = page.getByRole("dialog", { name: "出目を調整しますか？" });
  await expect(dialog).toBeVisible();
  const pendingGame = await itemSave(page);
  if (pendingGame.pending?.kind !== "roll") throw new Error("Expected a pending roll adjustment");
  const { rawRoll, resolvedRide } = pendingGame.pending;
  const previewPosition = {
    ...base,
    currentServiceId: resolvedRide.serviceId,
    direction: resolvedRide.direction,
  };
  const legalDeltas = legalAdjustments(rawRoll, pendingGame.inventory).map(({ delta }) => delta);
  const expectedLandings = [...legalDeltas.filter((delta) => delta < 0), 0, ...legalDeltas.filter((delta) => delta > 0)].map((delta) => {
    const pips = rawRoll + delta;
    const landing = advance(previewPosition, pips, railwayBundle.network);
    const station = railwayBundle.network.stationsById.get(landing.stationId);
    if (!station) throw new Error(`Missing landing station ${landing.stationId}`);
    const label = delta === 0 ? "そのまま" : delta < 0 ? `−${Math.abs(delta)}` : `+${delta}`;
    return {
      accessibleName: `${label}：出目 ${pips}、${landing.traversedSegmentIds.length}マス進む → ${station.name}`,
      stationId: landing.stationId,
    };
  });
  await expect(dialog.getByRole("radio")).toHaveCount(expectedLandings.length);
  for (const landing of expectedLandings) {
    await expect(dialog.getByRole("radio", { name: landing.accessibleName, exact: true })).toHaveCount(1);
  }
  const expectedCalloutCount = new Set(expectedLandings.map((landing) => landing.stationId)).size;
  await expectPreviewCalloutsVisible(page, expectedCalloutCount);

  await actAndWaitForPreviewMapSettled(page, async () => {
    await page.evaluate((styleUrl) => {
      const hook = (window as unknown as {
        __sugorokuE2E: { map: { setStyle(style: string, options: { diff: boolean }): void } };
      }).__sugorokuE2E;
      hook.map.setStyle(styleUrl, { diff: false });
    }, MAP_STYLE_URL);
  });
  await expect.poll(async () => (await readMap(page))?.styleLoaded).toBe(true);
  await expectPreviewCalloutsVisible(page, expectedCalloutCount);

  const viewport = page.viewportSize();
  if (!viewport) throw new Error("Expected a configured viewport");
  await actAndWaitForPreviewMapSettled(page, () => page.setViewportSize(viewport.width <= 600
    ? { width: 320, height: 568 }
    : { width: 1220, height: viewport.height }));
  await expectPreviewCalloutsVisible(page, expectedCalloutCount);

  const zoomBefore = await page.evaluate(() => {
    const map = (window as Window & { __sugorokuE2E?: { map?: { getZoom(): number } | null } }).__sugorokuE2E?.map;
    if (!map) throw new Error("The map must remain available while the adjustment decision is open");
    return map.getZoom();
  });
  await page.getByRole("button", { name: "Zoom in", exact: true }).click();
  await expect.poll(() => page.evaluate(() => {
    const map = (window as Window & { __sugorokuE2E?: { map?: { getZoom(): number } | null } }).__sugorokuE2E?.map;
    return map?.getZoom() ?? null;
  })).toBeGreaterThan(zoomBefore);
  await expect(diceButton(page)).toHaveAttribute("aria-disabled", "true");

  const cameraBeforeResize = await page.evaluate(() => {
    const map = (window as Window & { __sugorokuE2E?: { map?: {
      getCenter(): { lng: number; lat: number };
      getZoom(): number;
    } | null } }).__sugorokuE2E?.map;
    if (!map) throw new Error("The map must remain available during the adjustment preview");
    const center = map.getCenter();
    return { center: [center.lng, center.lat] as const, zoom: map.getZoom() };
  });
  await actAndWaitForPreviewMapSettled(page, () => page.setViewportSize(viewport.width <= 600
    ? { width: 360, height: 568 }
    : { width: 1180, height: viewport.height }));
  const resizedCallouts = page.locator("[data-map-adjustment-callout]");
  await expect(resizedCallouts).toHaveCount(expectedCalloutCount);
  for (let index = 0; index < expectedCalloutCount; index += 1) {
    await expect(resizedCallouts.nth(index)).toBeVisible();
  }
  const cameraAfterResize = await page.evaluate(() => {
    const map = (window as Window & { __sugorokuE2E?: { map?: {
      getCenter(): { lng: number; lat: number };
      getZoom(): number;
    } | null } }).__sugorokuE2E?.map;
    if (!map) throw new Error("The map must remain available during the adjustment preview");
    const center = map.getCenter();
    return { center: [center.lng, center.lat] as const, zoom: map.getZoom() };
  });
  expect(cameraAfterResize.zoom).toBeCloseTo(cameraBeforeResize.zoom, 2);
  expect(cameraAfterResize.center[0]).toBeCloseTo(cameraBeforeResize.center[0], 5);
  expect(cameraAfterResize.center[1]).toBeCloseTo(cameraBeforeResize.center[1], 5);

  const marker = (await readMap(page))?.marker;
  if (!marker) throw new Error("The displayed marker must be available during the preview");
  await actAndWaitForPreviewMapSettled(page, () => page.getByRole("button", { name: "現在地", exact: true }).click());
  const cameraDistance = async (): Promise<number> => page.evaluate((target) => {
    const map = (window as Window & {
      __sugorokuE2E?: { map?: { getCenter(): { lng: number; lat: number } } | null };
    }).__sugorokuE2E?.map;
    if (!map) throw new Error("The map must remain available during the adjustment preview");
    const center = map.getCenter();
    return Math.max(Math.abs(center.lng - target[0]), Math.abs(center.lat - target[1]));
  }, marker);
  await expect.poll(cameraDistance).toBeLessThan(PREVIEW_CAMERA_CENTER_TOLERANCE);
  const paddingOwnedByCurrentLocation = await page.evaluate(() => {
    const map = (window as Window & {
      __sugorokuE2E?: { map?: { getPadding(): { top: number; right: number; bottom: number; left: number } } | null };
    }).__sugorokuE2E?.map;
    if (!map) throw new Error("The map must remain available while reading follow padding");
    return map.getPadding();
  });

  await dialog.getByRole("button", { name: "そのまま続ける" }).click();
  await expect(dialog).toBeHidden();
  await openGameMenu(page);
  await expect(followSwitch(page)).toBeChecked();
  await expect(page.locator("[data-map-adjustment-callout]")).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => {
    const map = (window as Window & {
      __sugorokuE2E?: { map?: { getPadding(): { top: number; right: number; bottom: number; left: number } } | null };
    }).__sugorokuE2E?.map;
    return map?.getPadding() ?? null;
  })).toEqual(paddingOwnedByCurrentLocation);
});

test("adjust-wide uses +3 above six without truncating the ride", async ({ page, railwayBundle }) => {
  const base = await scenario(page, railwayBundle, "adjust-wide");
  expect(new Set(base.inventory.map((item) => item.kind))).toEqual(new Set([
    "roll-adjust", "roll-adjust-2", "roll-adjust-3",
  ]));
  const pending = beginItemTurn(base, { items: [] }, railwayBundle.network).state.pending;
  if (pending?.kind !== "roll") throw new Error("Expected an actionable adjustment roll");
  expect(pending.rawRoll).toBeGreaterThanOrEqual(4);
  const ticket = base.inventory.find((item) => item.kind === "roll-adjust-3");
  if (!ticket) throw new Error("Expected the +3 adjustment ticket");
  const adjusted = finishItemTurn({ ...base, pending }, { instanceId: ticket.id, delta: 3 }, railwayBundle.network);
  expect(adjusted.record).toMatchObject({
    kind: "item-ride", rawRoll: pending.rawRoll, effectiveFace: pending.rawRoll + 3,
    pips: pending.rawRoll + 3, physicalHops: pending.rawRoll + 3, stopReason: "roll", unusedPips: 0,
  });

  await diceButton(page).click();
  const dialog = page.getByRole("dialog", { name: "出目を調整しますか？" });
  await expect(dialog.getByRole("radio", { name: /\+3/ })).toBeVisible();
  const livePending = await itemSave(page);
  if (livePending.pending?.kind !== "roll") throw new Error("Expected the browser's pending adjustment roll");
  await dialog.getByRole("radio", { name: /\+3/ }).check();
  await dialog.getByRole("button", { name: `出目${livePending.pending.rawRoll + 3}で続ける` }).click();
  const record = (await itemSave(page)).movementHistory.at(-1)!;
  expect(record).toMatchObject({
    kind: "item-ride", rawRoll: livePending.pending.rawRoll, effectiveFace: livePending.pending.rawRoll + 3,
    pips: livePending.pending.rawRoll + 3, physicalHops: livePending.pending.rawRoll + 3, stopReason: "roll", unusedPips: 0,
    adjustment: { delta: 3 },
  });
  await expect(panelStat(page, "出目")).toContainText(`${record.pips}マス`);
  await openGameLog(page);
  await expect(notices(page)).toContainText(`アイテム出目調整券±3を使いました`);
  await expect(page.getByTitle(`出目調整券±3を使いました（出目${record.rawRoll} → ${record.effectiveFace}）`)).toBeVisible();
});

// Firefox lays out in 1/60 px units, so a sheet clamped exactly at the 45% cap can read back a
// few millionths of a pixel above innerHeight * 0.45; this absorbs rounding, not overflow.
const SHEET_CAP_ROUNDING_TOLERANCE_PX = 0.5;

test("decision sheet fit", { tag: "@layout" }, async ({ page, railwayBundle }) => {
  const measurements = [] as { viewport: string; sheetHeight: number; maxSheetHeight: number; choices: { width: number; height: number; top: number; bottom: number }[] }[];
  for (const viewport of [{ width: 320, height: 568 }, { width: 390, height: 844 }]) {
    await page.setViewportSize(viewport);
    const base = await scenario(page, railwayBundle, "adjust-wide");
    expect(new Set(base.inventory.map((item) => item.kind))).toEqual(new Set([
      "roll-adjust", "roll-adjust-2", "roll-adjust-3",
    ]));
    await diceButton(page).click();
    const dialog = page.getByRole("dialog", { name: "出目を調整しますか？" });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole("radio")).toHaveCount(7);
    const measured = await dialog.evaluate((element) => {
      const sheet = element.getBoundingClientRect();
      const choices = [...element.querySelectorAll<HTMLElement>(".item-adjustment__choice")].map((choice) => {
        const rect = choice.getBoundingClientRect();
        return { width: rect.width, height: rect.height, top: rect.top, bottom: rect.bottom };
      });
      return { sheetTop: sheet.top, sheetHeight: sheet.height, maxSheetHeight: window.innerHeight * 0.45, choices };
    });
    measurements.push({ viewport: `${viewport.width}×${viewport.height}`, sheetHeight: measured.sheetHeight,
      maxSheetHeight: measured.maxSheetHeight, choices: measured.choices });
    console.info("decision sheet measurement", JSON.stringify(measurements.at(-1)));
    expect(measured.sheetHeight, `${viewport.width}×${viewport.height}: sheet height`).toBeLessThanOrEqual(measured.maxSheetHeight + SHEET_CAP_ROUNDING_TOLERANCE_PX);
    for (const [index, choice] of measured.choices.entries()) {
      await expect(dialog.locator(".item-adjustment__choice").nth(index)).toBeVisible();
      expect(choice.width, `${viewport.width}×${viewport.height}: choice ${index + 1} width`).toBeGreaterThanOrEqual(44);
      expect(choice.height, `${viewport.width}×${viewport.height}: choice ${index + 1} height`).toBeGreaterThanOrEqual(44);
      expect(choice.top, `${viewport.width}×${viewport.height}: choice ${index + 1} starts in sheet`).toBeGreaterThanOrEqual(measured.sheetTop);
      expect(choice.bottom, `${viewport.width}×${viewport.height}: choice ${index + 1} ends in sheet`).toBeLessThanOrEqual(measured.sheetTop + measured.sheetHeight);
      expect(choice.top, `${viewport.width}×${viewport.height}: choice ${index + 1} starts in viewport`).toBeGreaterThanOrEqual(0);
      expect(choice.bottom, `${viewport.width}×${viewport.height}: choice ${index + 1} ends in viewport`).toBeLessThanOrEqual(viewport.height);
    }
    // Seven choices and both buttons fit at once: nothing in the sheet is reached by scrolling only.
    await expect(dialog.getByRole("button", { name: "そのまま続ける" })).toBeInViewport({ ratio: 1 });
    await dialog.getByRole("button", { name: "そのまま続ける" }).click();
  }
});

const PC_CHOICE_DIALOG_VIEWPORT = { width: 1280, height: 800 } as const;
const PC_CHOICE_DIALOG_WIDTH_PX = 560;
const PC_CHOICE_DIALOG_WIDTH_TOLERANCE_PX = 1;

test("the direction choice dialog is 560px wide on desktop", { tag: "@layout" }, async ({ page, railwayBundle }) => {
  await page.setViewportSize(PC_CHOICE_DIALOG_VIEWPORT);
  await scenario(page, railwayBundle, "direction");
  await useInventoryItem(page, "方向指定券");
  const dialog = page.getByRole("dialog", { name: "進む向きを選ぶ" });
  await expect(dialog).toBeVisible();
  const width: number = (await dialog.boundingBox())?.width ?? 0;
  expect(Math.abs(width - PC_CHOICE_DIALOG_WIDTH_PX)).toBeLessThanOrEqual(PC_CHOICE_DIALOG_WIDTH_TOLERANCE_PX);
  expect(await dialog.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
});

test("full inventory survives reload and reports the player's chosen discard", async ({ page, railwayBundle }) => {
  const base = await scenario(page, railwayBundle, "discard");
  await diceButton(page).click();
  await finishReducedTurn(page, base.turn);
  const dialog = page.getByRole("dialog", { name: "捨てるアイテムを選ぶ" });
  await expect(dialog.getByRole("radio")).toHaveCount(4);
  await expect(dialog.getByRole("button")).toHaveCount(1);
  const confirm = dialog.locator(".item-discard__confirm");
  await expect(confirm).toHaveAccessibleName("捨てる");
  await expect(confirm).toBeDisabled();
  const pending = await itemSave(page);
  if (pending.pending?.kind !== "discard") throw new Error("Expected pending discard");
  const pendingName = ITEM_DESCRIPTIONS[pending.pending.item.kind].name;
  const checkDiscardCards = async (): Promise<void> => {
    const cards = dialog.locator(".item-discard__item");
    const radios = dialog.getByRole("radio");
    await expect(cards).toHaveCount(4);
    await expect(radios).toHaveCount(4);
    const newCard = dialog.locator(".item-card:has(.item-card__marker--new)");
    await expect(newCard).toHaveCount(1);
    await expect(newCard.getByRole("heading", { name: pendingName, exact: true })).toBeVisible();
    for (const [index, radio] of (await radios.all()).entries()) {
      const cardName = await cards.nth(index).getByRole("heading").innerText();
      await expect(radio).toHaveAccessibleName(cardName);
    }
    await expect(dialog.getByRole("button")).toHaveCount(1);
  };
  await checkDiscardCards();
  const discarded = base.inventory[0]!;
  // Tapping anywhere on the card selects it.
  await dialog.locator(".item-card__effect").first().click({ position: { x: 4, y: 4 }, force: true });
  await expect(dialog.getByRole("radio").first()).toBeChecked();
  await expect(confirm).toHaveAccessibleName(`${ITEM_DESCRIPTIONS[discarded.kind].name}を捨てる`);
  await expect(confirm).toBeEnabled();
  await page.reload();
  await page.getByRole("button", { name: /つづきから/ }).click();
  await expect(dialog.getByRole("heading", { name: "捨てるアイテムを選ぶ" })).toBeFocused();
  await checkDiscardCards();
  expect(await dialog.getByRole("radio").evaluateAll((radios) => radios.some((radio) => (radio as HTMLInputElement).checked))).toBe(false);
  await expect(confirm).toBeDisabled();
  expect((await itemSave(page)).pending).toEqual(pending.pending);
  await page.keyboard.press("Escape");
  await expect(dialog).toBeVisible();
  expect((await itemSave(page)).pending).toEqual(pending.pending);
  // A quick second Escape without user activation is a forced close request in Chromium; the choice stays.
  await dialog.getByRole("radio").first().focus();
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("heading", { name: "捨てるアイテムを選ぶ" })).toBeFocused();
  expect((await itemSave(page)).pending).toEqual(pending.pending);
  await dialog.getByRole("radio").first().check();
  await dialog.getByRole("button", { name: `${ITEM_DESCRIPTIONS[discarded.kind].name}を捨てる` }).click();
  await expect(dialog).toBeHidden();
  // Opening the log moves focus to its trigger, so check the dialog's focus return first.
  await expect(diceButton(page)).toBeFocused();
  await openGameLog(page);
  await expect(notices(page)).toContainText(`${ITEM_DESCRIPTIONS[discarded.kind].name}を選んで捨てました`);
  expect((await itemSave(page)).inventory.some((item) => item.id === discarded.id)).toBe(false);
});

test("certificate cancellation names the harmful pickup, and restores the same notice", async ({ page, railwayBundle }) => {
  const base = await scenario(page, railwayBundle, "certificate");
  await diceButton(page).click();
  await finishReducedTurn(page, base.turn);
  await openGameLog(page);
  await expect(notices(page)).toContainText("遅延証明書で打ち消しました");
  const arrived = await itemSave(page);
  const event = arrived.movementHistory.at(-1)!.itemEvents.find((entry) => entry.type === "cancelled-by-certificate");
  if (event?.type !== "cancelled-by-certificate") throw new Error("Expected cancellation");
  await expect(notices(page)).toContainText(`拾った${ITEM_DESCRIPTIONS[event.item].name}`);
  expect(arrived.inventory.some((item) => item.id === event.certificate.id)).toBe(false);
  await restore(page, arrived);
  await openGameLog(page);
  await expect(notices(page)).toContainText("遅延証明書で打ち消しました");
});

test("delay countdown updates after each turn, survives resume, and announces activation", async ({ page, railwayBundle }) => {
  const base = await scenario(page, railwayBundle, "delay");
  for (let offset = 1; offset <= 4; offset++) {
    await diceButton(page).click();
    await finishReducedTurn(page, base.turn + offset - 1);
    const turn = base.turn + offset;
    await expect(panelStat(page, "ターン数")).toHaveText(String(turn));
    if (offset < 4) {
      await expect(gamePanel(page).getByLabel("続いている効果")).toContainText(`8ターン目に発動（あと${4 - offset}ターン）`);
      if (offset === 2) {
        await restore(page, await itemSave(page));
        await expect(gamePanel(page).getByLabel("続いている効果")).toContainText("あと2ターン");
      }
    } else {
      await openGameLog(page);
      await expect(notices(page)).toContainText("遅延が発動しました");
      await expect(gamePanel(page).getByRole("status")).toContainText("遅延が発動しました");
      expect((await itemSave(page)).movementHistory.at(-1)).toMatchObject({ effectiveFace: 1 });
    }
  }
});

test("deadhead runs its shortest route without a die", async ({ page, railwayBundle }) => {
  const base = await scenario(page, railwayBundle, "deadhead");
  await useInventoryItem(page, "回送列車");
  await diceButton(page).click();
  await finishReducedTurn(page, base.turn);
  const arrived = await itemSave(page);
  const record = arrived.movementHistory.at(-1)!;
  const expected = shortestRoute(railwayBundle.network, base.currentStationId, arrived.currentStationId, base.currentServiceId);
  expect(expected.length).toBeGreaterThan(0);
  expect(record).toMatchObject({ kind: "deadhead", rawRoll: null, physicalHops: expected.length, traversedSegmentIds: expected });
  await openGameLog(page);
  await expect(panelStat(page, "出目")).toHaveText("回送（サイコロなし）");
  await expect(gamePanel(page).locator(".game-panel__lottery")).toContainText(`へ移りました（${expected.length}駅）`);
  await closeGameLog(page);
  await expect.poll(async () => (await readMap(page))?.marker).toEqual(
    railwayBundle.network.servicesById.get(arrived.currentServiceId)!.platformCoordinates[arrived.currentStationId],
  );
  expect(new Set(arrived.completedSegmentIds)).toEqual(new Set([...base.completedSegmentIds, ...expected]));
});

test("the reroll ticket asks once, then the second die decides the move", async ({ page, railwayBundle }) => {
  const base = await scenario(page, railwayBundle, "reroll");
  const ticket = base.inventory.find((item) => item.kind === "reroll")!;
  const pending = beginItemTurn(base, { items: [] }, railwayBundle.network).state;
  const expected = finishItemTurn(pending, { instanceId: ticket.id, reroll: true }, railwayBundle.network);
  if (expected.record?.kind !== "item-ride" || !expected.record.reroll) throw new Error("Expected a rerolled ride");

  await diceButton(page).click();
  const dialog = page.getByRole("dialog", { name: "振り直しますか？", exact: true });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("radio")).toHaveCount(2);
  await dialog.getByRole("radio", { name: /^振り直す/ }).check();
  await dialog.getByRole("button", { name: "振り直す", exact: true }).click();
  await expect.poll(async () => (await itemSave(page)).turn).toBe(base.turn + 1);

  const saved = await itemSave(page);
  expect(saved).toEqual(expected.state);
  expect(saved.inventory).toHaveLength(0);
  await expect(dialog).toHaveCount(0);
  await openGameLog(page);
  await expect(panelStat(page, "出目")).toContainText(`${expected.record.reroll.roll}`);
  await expect(notices(page)).toContainText("アイテム振り直し券を使いました");
  // The reroll replays from the save: reopening it lands on the same turn.
  await page.reload();
  await page.getByRole("button", { name: /つづきから/ }).click();
  await expect(panelStat(page, "ターン数")).toHaveText(String(base.turn + 1));
  expect(await itemSave(page)).toEqual(saved);
});

test("keeping the first die keeps the reroll ticket", async ({ page, railwayBundle }) => {
  const base = await scenario(page, railwayBundle, "reroll");
  await diceButton(page).click();
  await finishReducedTurn(page, base.turn);
  const saved = await itemSave(page);
  expect(saved).toEqual(playItemTurn(base, {}, railwayBundle.network).state);
  expect(saved.inventory.map((item) => item.kind)).toContain("reroll");
});

test("the transfer guide boards 山手線 where a plain ride does not", async ({ page, railwayBundle }) => {
  const base = await scenario(page, railwayBundle, "transfer-guide");
  const ticket = base.inventory.find((item) => item.kind === "transfer-guide")!;
  const plain = playItemTurn(base, {}, railwayBundle.network).state;
  const expected = playItemTurn(base, { command: { items: [{ kind: "transfer-guide", instanceId: ticket.id }] } }, railwayBundle.network).state;
  expect(plain.currentServiceId).not.toBe("jr-yamanote");
  expect(expected.currentServiceId).toBe("jr-yamanote");

  await useInventoryItem(page, "乗換案内");
  await diceButton(page).click();
  await finishReducedTurn(page, base.turn);
  expect(await itemSave(page)).toEqual(expected);
  await openGameLog(page);
  await expect(panelStat(page, "乗車中")).toContainText("山手線");
});

test("the local ticket rides one stop without a die", async ({ page, railwayBundle }) => {
  const base = await scenario(page, railwayBundle, "local");
  const ticket = base.inventory.find((item) => item.kind === "local")!;
  const expected = playItemTurn(base, { command: { items: [{ kind: "local", instanceId: ticket.id }] } }, railwayBundle.network).state;
  await useInventoryItem(page, "各停券");
  await expect(diceButton(page)).toContainText("この内容で移動する");
  await diceButton(page).click();
  await finishReducedTurn(page, base.turn);
  const saved = await itemSave(page);
  expect(saved).toEqual(expected);
  expect(saved.movementHistory.at(-1)).toMatchObject({ kind: "local", rawRoll: null, physicalHops: 1 });
  expect(saved.rngState).not.toBe(base.rngState);
  await openGameLog(page);
  await expect(panelStat(page, "現在駅")).toHaveText("新宿");
});

test("decision sheet with a reroll fits the phone screen", { tag: "@layout" }, async ({ page, railwayBundle }) => {
  for (const viewport of [{ width: 320, height: 568 }, { width: 390, height: 844 }]) {
    await page.setViewportSize(viewport);
    await scenario(page, railwayBundle, "reroll-wide");
    await diceButton(page).click();
    const dialog = page.getByRole("dialog", { name: "出目を変えますか？", exact: true });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole("radio")).toHaveCount(6);
    const sheet = (await dialog.boundingBox())!;
    expect(sheet.height, `${viewport.width}×${viewport.height}: sheet height`)
      .toBeLessThanOrEqual(viewport.height * 0.5 + SHEET_CAP_ROUNDING_TOLERANCE_PX);
    for (const choice of await dialog.locator(".item-adjustment__choice").all()) {
      await expect(choice).toBeInViewport({ ratio: 1 });
      const box = (await choice.boundingBox())!;
      expect(box.width).toBeGreaterThanOrEqual(44);
      expect(box.height).toBeGreaterThanOrEqual(44);
    }
    const keep = dialog.getByRole("button", { name: "そのまま続ける" });
    await expect(keep).toBeInViewport({ ratio: 1 });
    await keep.click();
  }
});

test.describe("animated item turns", () => {
  test.use({ reducedMotion: "no-preference" });
  for (const name of ["rapid", "oversleep"] as const) {
    test(`${name} uses physical hops, ignores repeated clicks, and skip changes presentation only`, async ({ page, railwayBundle }) => {
      await page.clock.install();
      const base = await scenario(page, railwayBundle, name);
      await freezeClock(page);
      if (name === "rapid") await useInventoryItem(page, "快速券");
      await diceButton(page).evaluate((button: HTMLButtonElement) => { button.click(); button.click(); button.click(); });
      await expect(diceButton(page)).toHaveText("移動中…");
      const committed = await itemSave(page);
      expect(committed.turn).toBe(base.turn + 1);
      const record = committed.movementHistory.at(-1)!;
      if (record.kind !== "item-ride") throw new Error("Expected ride");
      expect(record.movementMode).toBe(name);
      if (name === "rapid") expect(record.physicalHops).toBeGreaterThan(record.pips);
      // Pre-move lock (S11): the tumble of the saved raw roll holds the dice disabled.
      await expect(diceMoment(page)).toHaveAttribute("data-raw-roll", String(record.rawRoll));
      await expect(diceButton(page)).toHaveAttribute("aria-disabled", "true");
      await diceButton(page).click({ force: true, clickCount: 3 });
      expect(await itemSave(page)).toEqual(committed);
      // One Skip ends the tumble, the stamps and the movement together.
      await gamePanel(page).getByRole("button", { name: "スキップ" }).click();
      await expect(diceMoment(page)).toHaveCount(0);
      await expect(diceButton(page)).toHaveAttribute("aria-disabled", "false");
      expect(await itemSave(page)).toEqual(committed);
    });
  }
});

for (const name of ["route", "direction", "adjust", "discard"] as const) {
  test(`map failure keeps the ${name} decision usable through text`, async ({ page, railwayBundle, mapStub }) => {
    mapStub.failStyle = true;
    const base = await scenario(page, railwayBundle, name);
    await expect(page.getByRole("alert").filter({ hasText: "地図の読み込みに失敗しました。" })).toBeVisible();
    if (name === "route" || name === "direction") {
      await useInventoryItem(page, name === "route" ? "路線指定券" : "方向指定券");
      const dialog = page.getByRole("dialog");
      await expect(dialog.getByRole("radio").first()).toBeVisible();
      await dialog.getByRole("radio").first().check();
      await dialog.getByRole("button", { name: name === "route" ? "この路線に決める" : "この方向に決める" }).click();
    }
    await diceButton(page).click();
    if (name === "adjust") {
      const dialog = page.getByRole("dialog", { name: "出目を調整しますか？" });
      await expect(dialog.getByRole("heading")).toBeFocused();
      const pendingGame = await itemSave(page);
      const pendingRoll = pendingGame.pending;
      if (pendingRoll?.kind !== "roll") throw new Error("Expected the pending roll adjustment");
      const expectedLandingNames = [...legalAdjustments(pendingRoll.rawRoll, pendingGame.inventory).map(({ delta }) => delta), 0]
        .sort((left, right) => left - right)
        .map((delta) => {
        const pips = pendingRoll.rawRoll + delta;
        const landing = advance({
          ...base,
          currentServiceId: pendingRoll.resolvedRide.serviceId,
          direction: pendingRoll.resolvedRide.direction,
        }, pips, railwayBundle.network);
        const station = railwayBundle.network.stationsById.get(landing.stationId);
        if (!station) throw new Error(`Missing landing station ${landing.stationId}`);
        return station.name;
      });
      const radios = dialog.getByRole("radio");
      await expect(radios).toHaveCount(expectedLandingNames.length);
      for (const [index, stationName] of expectedLandingNames.entries()) {
        const escapedStationName = stationName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        await expect(radios.nth(index)).toHaveAccessibleName(new RegExp(escapedStationName));
      }
      await page.keyboard.press("Escape");
    }
    await finishReducedTurn(page, base.turn);
    if (name === "discard") {
      const discard = page.getByRole("dialog", { name: "捨てるアイテムを選ぶ" });
      await discard.getByRole("radio").last().check();
      await discard.getByRole("button", { name: /を捨てる$/ }).click();
    }
    await expect(panelStat(page, "ターン数")).toHaveText(String(base.turn + 1));
    await expect(diceButton(page)).toHaveAttribute("aria-disabled", "false");
    await openGameLog(page);
    await gamePanel(page).getByText("未踏破の区間と次の駅", { exact: true }).click();
    await expect(page.getByRole("heading", { name: "乗車中の次の駅" })).toBeVisible();
    expect(await readMap(page)).toBeNull();
  });
}

for (const name of ["rapid", "oversleep"] as const) {
  test(`reduced motion preserves the complete ${name} result without playing the animation`, async ({ page, railwayBundle }) => {
    const base = await scenario(page, railwayBundle, name);
    const ticket = base.inventory.find((item) => item.kind === "rapid");
    if (name === "rapid") await useInventoryItem(page, "快速券");
    const expected = playItemTurn(base, name === "rapid"
      ? { command: { items: [{ kind: "rapid", instanceId: ticket!.id }] } } : {}, railwayBundle.network).state;
    await diceButton(page).click();
    await expect(diceButton(page)).toHaveAttribute("aria-disabled", "false");
    await expect.poll(() => itemSave(page)).toEqual(expected);
    await expect(gamePanel(page).getByRole("button", { name: "スキップ" })).toBeDisabled();
    // No moment overlay is ever mounted under reduced motion.
    await expect(page.locator(".turn-moment-host")).toHaveCount(0);
    await expect(page.locator('.turn-moment-host [data-stage="pickup"]')).toHaveCount(0);
    await expect(gamePanel(page).getByRole("status")).toContainText(name === "rapid" ? "快速券を使いました" : "寝過ごしが発動しました");
  });
}

test("item controls and the decision sheet fit 320 and 390 pixel widths", { tag: "@layout" }, async ({ page, railwayBundle }) => {
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 740 });
    await scenario(page, railwayBundle, "adjust");
    await expect(page.getByRole("heading", { name: "アイテム（3枠）" })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await diceButton(page).click();
    const dialog = page.getByRole("dialog", { name: "出目を調整しますか？" });
    await expect(dialog.getByRole("heading")).toBeFocused();
    expect(await dialog.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
    await dialog.getByRole("button", { name: "そのまま続ける" }).click();
    await expect(diceButton(page)).toBeFocused();
    await expect(gamePanel(page).locator(".game-panel__save")).toContainText("セーブ:");
  }
});

test.describe("long rapid goal arrival", () => {
  test.use({ reducedMotion: "no-preference" });
  test("the bounded animation finishes at the goal and retains the clearing item notice", async ({ page, railwayBundle }) => {
    await page.clock.install();
    const base = await scenario(page, railwayBundle, "rapid-long");
    await freezeClock(page);
    await useInventoryItem(page, "快速券");
    await diceButton(page).click();
    await expect(diceButton(page)).toHaveText("移動中…");
    const committed = await itemSave(page);
    expect(committed.status).toBe("completed");
    expect(committed.turn).toBe(base.turn + 1);
    const record = committed.movementHistory.at(-1)!;
    if (record.kind !== "item-ride") throw new Error("Expected rapid ride");
    expect(record.physicalHops).toBeGreaterThan(record.pips);
    // S11: the tumble and the 快速 stamps run before the movement clock starts.
    expect(stampsExpected(record)).toBe(true);
    await advanceTumble(page);
    await expect(diceMoment(page)).toHaveAttribute("data-stage", "stamps");
    await advanceStamps(page);
    await expect(diceMoment(page)).toHaveCount(0);
    // Establish the first animation timestamp, then simulate a delayed frame.
    // Fast-forward avoids rendering hundreds of WebGL frames in software. The helper first waits until the released
    // movement has requested its first frame, so the priming frame is never lost.
    await advanceMovement(page, 6_100);
    // Goal banner checkpoint (S12): the capped movement is over (dice label back), the arrival banner shows the goal
    // station on the still-mounted panel with the dice locked and Skip available, and ClearScreen is not mounted.
    const goalBanner = page.locator(".turn-moment-host .arrival-banner");
    await expect(goalBanner).toHaveText("到着新橋");
    await expect(panelStat(page, "現在駅")).toHaveText("新橋");
    await expect(diceButton(page)).toHaveText("サイコロを振る");
    await expect(diceButton(page)).toHaveAttribute("aria-disabled", "true");
    await expect(gamePanel(page).getByRole("button", { name: "スキップ" })).toBeEnabled();
    await expect(page.locator(".clear-screen")).toHaveCount(0);
    expect(await itemSave(page)).toEqual(committed);
    await advanceArrival(page);
    await expect(goalBanner).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "クリア！", exact: true })).toBeFocused();
    await expect(notices(page)).toContainText("快速券を使いました");
    const clearScreen = page.getByRole("region", { name: "クリア！" });
    await expect(clearScreen.getByRole("status")).toHaveCount(1);
    await expect(clearScreen.getByRole("status")).toContainText("ゴールに到着しました");
    // Revision 4: the clearing turn's own log line is gone from the card; the goal sentence exists once, in the status.
    await expect(notices(page)).not.toContainText("ゴールに到着しました");
    await expect(page.locator(".item-event-notice__completion")).toHaveCount(0);
    await expect(clearScreen.getByText("ゴールに到着しました")).toHaveCount(1);
    await expect(notices(page).getByRole("status")).toHaveCount(0);
    expect(await itemSave(page)).toEqual(committed);
    const dialog = await openClearHistory(clearScreen);
    const history = dialog.locator(".clear-screen__history");
    await expect(history).not.toContainText("残り-");
    const uiPresentation = railwayBundle.data.manifest.ok ? railwayBundle.data.manifest.value.uiPresentation : undefined;
    await expectSavedHistoryRowFields(
      history.locator(`[data-record-index="${record.turn - 1}"]`), record, record.turn - 1,
      railwayBundle.network, createPresentationResolver(railwayBundle.network, uiPresentation),
    );
    const historicalText = await history.locator("li").allTextContents();
    await page.reload();
    await page.getByRole("button", { name: /^クリア結果を見る/ }).click();
    await expect(page.getByRole("heading", { name: "クリア！", exact: true })).toBeFocused();
    const reopened = await openClearHistory(clearScreen);
    await expect(reopened.locator(".clear-screen__history li")).toHaveText(historicalText);
  });
});

test.describe("the Escape hint of the roll adjustment", () => {
  test.use({ reducedMotion: "reduce" });

  test("is shown only to players with a keyboard at hand", { tag: "@layout" }, async ({ page, railwayBundle, hasTouch }) => {
    await scenario(page, railwayBundle, "adjust");
    await diceButton(page).click();
    const adjustment = page.getByRole("dialog", { name: "出目を調整しますか？" });
    await expect(adjustment).toBeVisible();
    await expect(adjustment.locator(".item-adjustment__escape-hint")).toBeVisible({ visible: !hasTouch });
    await expect(adjustment.locator(".item-adjustment__caution")).toBeVisible();
  });
});
