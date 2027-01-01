import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import type { Locator, Page } from "@playwright/test";
import { createItemGame, playItemTurn, resolveItemDiscard, serializeGame } from "../../src/features/game/engine";
import { ITEM_GAME_CONFIG } from "../../src/features/game/gameConfig";
import { displayedHeading } from "../../src/features/game/mapGuidance";
import type { ItemGameState } from "../../src/types/network";
import { GOAL_STATION_RING_COLOR, GOAL_STATION_RING_WIDTH, LAYER_IDS, MAP_STYLE_URL, NETWORK_FIT_PADDING_PHONE, NETWORK_FIT_PANEL_GAP } from "../../src/features/map/mapConfig";
import { expect, test } from "./fixtures";
import type { RailwayBundle } from "./fixtures/bundle";
import { closeGameMenu, diceReady, gamePanel, openGameMenu, openTitle, readMap, rollOnce, startNewGame, writeSaveText } from "./support/app";

// S6V: the 1都3県 network must stay readable. Real data, both form factors.
test.use({ dataset: "real" });

const SCREENSHOT_DIR = resolve(".claude/logs/jrcr-s6v/screenshots");
const JRCR_S7_SCREENSHOT_DIR = resolve(".claude/logs/jrcr-s7/screenshots");
const TARGET_SERVICE_ID = "jr-yamanote";
const MIN_COMPLETED_YAMANOTE_SEGMENTS = 4;
const MAX_VISUAL_GAME_TURNS = 24;
const MAX_VISUAL_GAME_SEEDS = 512;
const MAX_THIRTY_SEGMENT_TURNS = 400;
/** Rare enough to need a wider search than the other states: the shipped network reaches it at seed 644. */
const MAX_THIRTY_SEGMENT_SEEDS = 1024;
const REQUIRED_TARGET_SEGMENTS = 30;
const MIN_COMPACT_GUIDANCE_FONT_SIZE_PX = 11;
const PHONE_NARROW_VIEWPORT = { width: 320, height: 568 };
const GOAL_RING_VIEW_ZOOM = 13;
/** Hamamatsucho to Tamachi from the public jr-yamanote platform coordinates. */
const HAMAMATSUCHO_OUTER_LOOP_BEARING = 218.7;
/** Allowed offset of the target line's centre from the free area's centre. */
const CENTRE_TOLERANCE_SHARE = 0.12;
/** Rounding between the solved camera and the projected platforms. */
const FIT_TOLERANCE_PX = 1;
/** A page background no map colour comes near. */
const HOLE_COLOR = "#ff00ff";

interface Rect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

function isPhone(page: Page): boolean {
  return page.viewportSize()!.width <= 600;
}

/** The map area the panel does not cover: beside it on desktop, above it on phone. */
async function freeArea(page: Page): Promise<Rect> {
  const viewport = page.viewportSize()!;
  const panel = (await gamePanel(page).boundingBox())!;
  return isPhone(page)
    ? { left: 0, top: 0, right: viewport.width, bottom: panel.y }
    : { left: panel.x + panel.width, top: 0, right: viewport.width, bottom: viewport.height };
}

/** Screen pixels that show the page background, which the map must cover completely. */
async function countHolePixels(page: Page): Promise<number> {
  const png = (await page.screenshot()).toString("base64");
  return page.evaluate(async (source) => {
    const image = new Image();
    image.src = source;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = image.width;
    canvas.height = image.height;
    const context = canvas.getContext("2d")!;
    context.drawImage(image, 0, 0);
    const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
    let count = 0;
    for (let index = 0; index < data.length; index += 4) {
      if (data[index]! > 200 && data[index + 1]! < 40 && data[index + 2]! > 200) count += 1;
    }
    return count;
  }, `data:image/png;base64,${png}`);
}

async function project(page: Page, points: [number, number][]): Promise<{ x: number; y: number }[]> {
  return page.evaluate((coordinates) => {
    const hook = (window as unknown as { __sugorokuE2E: { map: { project(point: [number, number]): { x: number; y: number } } } }).__sugorokuE2E;
    return coordinates.map((point) => {
      const { x, y } = hook.map.project(point);
      return { x, y };
    });
  }, points);
}

async function expectInFreeArea(page: Page, points: [number, number][]): Promise<Rect> {
  const result = await page.evaluate(({ coordinates, phone }) => {
    const hook = (window as unknown as { __sugorokuE2E: { map: { project(point: [number, number]): { x: number; y: number } } } }).__sugorokuE2E;
    const panel = document.querySelector<HTMLElement>(".game-panel")!.getBoundingClientRect();
    const viewport = { width: window.innerWidth, height: window.innerHeight };
    const projected = coordinates.map((point) => hook.map.project(point));
    return {
      bounds: {
        left: Math.min(...projected.map((point) => point.x)),
        right: Math.max(...projected.map((point) => point.x)),
        top: Math.min(...projected.map((point) => point.y)),
        bottom: Math.max(...projected.map((point) => point.y)),
      },
      area: phone
        ? { left: 0, top: 0, right: viewport.width, bottom: panel.top }
        : { left: panel.right, top: 0, right: viewport.width, bottom: viewport.height },
    };
  }, { coordinates: points, phone: isPhone(page) });
  expect(result.bounds.left).toBeGreaterThanOrEqual(result.area.left);
  expect(result.bounds.right).toBeLessThanOrEqual(result.area.right);
  expect(result.bounds.top).toBeGreaterThanOrEqual(result.area.top);
  expect(result.bounds.bottom).toBeLessThanOrEqual(result.area.bottom);
  return result.bounds;
}

function expectRoughlyCentred(bounds: Rect, area: Rect): void {
  const width = area.right - area.left;
  const height = area.bottom - area.top;
  const dx = (bounds.left + bounds.right) / 2 - (area.left + area.right) / 2;
  const dy = (bounds.top + bounds.bottom) / 2 - (area.top + area.bottom) / 2;
  expect(Math.abs(dx)).toBeLessThanOrEqual(width * CENTRE_TOLERANCE_SHARE);
  expect(Math.abs(dy)).toBeLessThanOrEqual(height * CENTRE_TOLERANCE_SHARE);
}

async function screenshot(page: Page, name: string): Promise<void> {
  mkdirSync(SCREENSHOT_DIR, { recursive: true });
  await page.screenshot({ path: resolve(SCREENSHOT_DIR, `${name}.png`) });
}

async function screenshotAt(page: Page, directory: string, name: string): Promise<void> {
  mkdirSync(directory, { recursive: true });
  await page.screenshot({ path: resolve(directory, name) });
}

async function renderedStationIds(page: Page): Promise<string[]> {
  return page.evaluate((layers) => {
    const hook = (window as unknown as { __sugorokuE2E: { map: { queryRenderedFeatures(options: { layers: string[] }): { properties: { id: string } }[] } } }).__sugorokuE2E;
    return [...new Set(hook.map.queryRenderedFeatures({ layers }).map((feature) => feature.properties.id))];
  }, [LAYER_IDS.stationCircles, LAYER_IDS.stationCirclesOrdinary]);
}

interface RenderedStationLabel {
  id: string;
  name: string;
  labelTier: "target" | "transfer" | "ordinary";
}

async function renderedStationLabels(page: Page): Promise<RenderedStationLabel[]> {
  return page.evaluate((layers) => {
    const hook = (window as unknown as {
      __sugorokuE2E: {
        map: {
          queryRenderedFeatures(options: { layers: string[] }): {
            properties: RenderedStationLabel;
          }[];
        };
      };
    }).__sugorokuE2E;
    return hook.map.queryRenderedFeatures({ layers }).map((feature) => ({
      id: feature.properties.id,
      name: feature.properties.name,
      labelTier: feature.properties.labelTier,
    }));
  }, [LAYER_IDS.stationLabels, LAYER_IDS.stationLabelsOrdinary]);
}

/** Key names from z11, ordinary names from z13: [minzoom of the key layer, of the ordinary layer]. */
async function stationLabelMinZooms(page: Page): Promise<unknown[]> {
  return page.evaluate((layers) => {
    const hook = (window as unknown as {
      __sugorokuE2E: { map: { getLayer(id: string): { minzoom?: number } | undefined } };
    }).__sugorokuE2E;
    return layers.map((layer) => hook.map.getLayer(layer)?.minzoom);
  }, [LAYER_IDS.stationLabels, LAYER_IDS.stationLabelsOrdinary]);
}

async function startReadyGame(page: Page): Promise<void> {
  await openTitle(page);
  await startNewGame(page);
  await expect.poll(async () => (await readMap(page))?.styleLoaded).toBe(true);
}

function deviceName(page: Page): "phone" | "desktop" {
  return isPhone(page) ? "phone" : "desktop";
}

function midGameWithYamanoteProgress(bundle: RailwayBundle): ItemGameState {
  for (let seed = 0; seed < MAX_VISUAL_GAME_SEEDS; seed += 1) {
    const seedText = seed.toString(16).padStart(32, "0");
    let game = createItemGame(ITEM_GAME_CONFIG, seedText, bundle.network);
    for (let turn = 0; turn < MAX_VISUAL_GAME_TURNS && game.status === "playing"; turn += 1) {
      game = playItemTurn(game, {}, bundle.network).state;
      if (game.pending?.kind === "discard") game = resolveItemDiscard(game, game.pending.item.id).state;
      const completedTargetCount = game.completedSegmentIds.filter((id) => id.startsWith(`${TARGET_SERVICE_ID}:`)).length;
      if (completedTargetCount >= MIN_COMPLETED_YAMANOTE_SEGMENTS && game.currentServiceId === TARGET_SERVICE_ID) return game;
    }
  }
  throw new Error("No engine-generated game reached the map guidance screenshot state");
}

test("the offset worker eventually applies corridor slots to the derived source", async ({ page }) => {
  await openTitle(page);
  await startNewGame(page);
  await expect.poll(() => page.evaluate(() => {
    const hook = (window as unknown as {
      __sugorokuE2E?: {
        map?: {
          getSource(id: string): unknown;
          querySourceFeatures(id: string): { properties: Record<string, unknown> }[];
        };
        corridorOffsetMetrics?: { state?: string };
      };
    }).__sugorokuE2E;
    const source = hook?.map?.getSource("railway-corridor-segments");
    return hook?.corridorOffsetMetrics?.state === "applied"
      && source !== undefined
      && hook.map!.querySourceFeatures("railway-corridor-segments")
        .some((feature) => typeof feature.properties.corridorSlot === "number");
  })).toBe(true);
});

test("the target line starts centred in the free map area and 全体 shows every platform unclipped", { tag: "@layout" }, async ({ page, railwayBundle }) => {
  const services = [...railwayBundle.network.servicesById.values()];
  const targetPoints = Object.values(railwayBundle.network.servicesById.get(TARGET_SERVICE_ID)!.platformCoordinates);
  const allPoints = services.flatMap((service) => Object.values(service.platformCoordinates));
  expect(services).toHaveLength(railwayBundle.network.servicesById.size);
  for (const stationId of ["hakuba", "namie", "himeji", "wakayama"]) {
    expect(railwayBundle.network.stationsById.has(stationId), `missing overview extreme ${stationId}`).toBe(true);
    expect(services.some((service) => stationId in service.platformCoordinates), `no platform for overview extreme ${stationId}`).toBe(true);
  }
  await startReadyGame(page);
  const device = deviceName(page);

  const targetBounds = await expectInFreeArea(page, targetPoints);
  expectRoughlyCentred(targetBounds, await freeArea(page));
  await screenshot(page, `${device}-initial`);

  await page.getByRole("button", { name: "全体", exact: true }).click();
  // The camera and the panel layout settle a frame after the click.
  await expect(async () => { await expectInFreeArea(page, allPoints); }).toPass();
  await screenshot(page, `${device}-overview`);
  if (!isPhone(page)) await screenshotAt(page, JRCR_S7_SCREENSHOT_DIR, "after-desktop-overview.png");
});

test("the map has no hole under or beside the game panel", { tag: "@layout" }, async ({ page }) => {
  await openTitle(page);
  await startNewGame(page);
  await page.addStyleTag({ content: `html, body, #root { background: ${HOLE_COLOR} !important; }` });
  await expect.poll(() => countHolePixels(page)).toBe(0);

  await openGameMenu(page);
  await expect.poll(() => countHolePixels(page)).toBe(0);
});

test("phone 全体 fits the collapsed-legend map area and remains clear when expanded", { tag: "@layout" }, async ({ page, railwayBundle }) => {
  test.skip(!isPhone(page), "Phone-specific overview fit assertion");
  const allPoints = [...railwayBundle.network.servicesById.values()]
    .flatMap((service) => Object.values(service.platformCoordinates));
  for (const stationId of ["hakuba", "namie", "himeji", "wakayama"]) {
    expect(railwayBundle.network.stationsById.has(stationId), `missing overview extreme ${stationId}`).toBe(true);
    expect([...railwayBundle.network.servicesById.values()].some((service) => stationId in service.platformCoordinates), `no platform for overview extreme ${stationId}`).toBe(true);
  }
  await startReadyGame(page);
  await page.getByRole("button", { name: "全体", exact: true }).click();
  await expect(async () => { await expectInFreeArea(page, allPoints); }).toPass();
  await screenshotAt(page, JRCR_S7_SCREENSHOT_DIR, "after-collapsed.png");

  const collapsedBounds = await expectInFreeArea(page, allPoints);
  const collapsedArea = await freeArea(page);

  const toggle = gamePanel(page).getByRole("button", { name: /地図に出す路線/ });
  await openGameMenu(page);
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await closeGameMenu(page);
  await page.getByRole("button", { name: "全体", exact: true }).click();
  await expect(async () => { await expectInFreeArea(page, allPoints); }).toPass();
  await screenshotAt(page, JRCR_S7_SCREENSHOT_DIR, "after-expanded.png");
  const expandedBounds = await expectInFreeArea(page, allPoints);
  const expandedArea = await freeArea(page);

  // The network is limited by the width here: it spans the padded width exactly and sits in the middle of the
  // height left between the top padding and the panel, whatever that height is.
  for (const [bounds, area] of [[collapsedBounds, collapsedArea], [expandedBounds, expandedArea]] as const) {
    expect(Math.abs(bounds.left - (area.left + NETWORK_FIT_PADDING_PHONE.left))).toBeLessThanOrEqual(FIT_TOLERANCE_PX);
    expect(Math.abs(bounds.right - (area.right - NETWORK_FIT_PADDING_PHONE.right))).toBeLessThanOrEqual(FIT_TOLERANCE_PX);
    const topGap = bounds.top - (area.top + NETWORK_FIT_PADDING_PHONE.top);
    const bottomGap = area.bottom - NETWORK_FIT_PANEL_GAP - bounds.bottom;
    expect(Math.abs(topGap - bottomGap)).toBeLessThanOrEqual(FIT_TOLERANCE_PX);
  }
});

test("at overview zoom only transfer and target stations are marked; close zoom shows them all", { tag: "@layout" }, async ({ page, railwayBundle }) => {
  await startReadyGame(page);
  await page.getByRole("button", { name: "全体", exact: true }).click();
  const { network } = railwayBundle;
  const servedBy = (id: string) => network.servicesByStation.get(id) ?? [];
  const ordinary = [...network.stationsById.keys()].filter(
    (id) => servedBy(id).length < 2 && !servedBy(id).includes(TARGET_SERVICE_ID),
  );
  expect(ordinary.length).toBeGreaterThan(100);
  // Rendering catches up with the camera a frame later: wait for the zoomed-out result.
  await expect
    .poll(async () => {
      const rendered = await renderedStationIds(page);
      return rendered.length > 0 && ordinary.every((id) => !rendered.includes(id));
    })
    .toBe(true);
  const overview = new Set(await renderedStationIds(page));
  expect(overview.has("ueno")).toBe(true);
  for (const id of network.servicesById.get(TARGET_SERVICE_ID)!.stationIds) expect(overview.has(id)).toBe(true);

  const ueno = network.stationsById.get("ueno")!.coordinates;
  await page.evaluate((center) => {
    const hook = (window as unknown as { __sugorokuE2E: { map: { jumpTo(options: { center: [number, number]; zoom: number }): void } } }).__sugorokuE2E;
    hook.map.jumpTo({ center, zoom: 13.5 });
  }, ueno);
  await expect.poll(async () => (await renderedStationIds(page)).filter((id) => ordinary.includes(id)).length).toBeGreaterThan(0);
  // Let labels finish fading in before the screenshot.
  await page.evaluate(() => new Promise<void>((done) => {
    const hook = (window as unknown as { __sugorokuE2E: { map: { once(type: "idle", listener: () => void): void; triggerRepaint(): void } } }).__sugorokuE2E;
    hook.map.once("idle", done);
    hook.map.triggerRepaint();
  }));
  if (!isPhone(page)) await screenshot(page, "desktop-ueno-zoom");
});

test("real Japanese labels follow overview and zoom density at station hubs on desktop and phone", { tag: "@layout" }, async ({ page, railwayBundle }, testInfo) => {
  await startReadyGame(page);
  await page.getByRole("button", { name: "全体", exact: true }).click();
  await expect.poll(async () => (await renderedStationLabels(page)).length).toBe(0);

  const tokyo = railwayBundle.network.stationsById.get("tokyo")!;
  await page.evaluate((center) => {
    const hook = (window as unknown as { __sugorokuE2E: { map: { jumpTo(options: { center: [number, number]; zoom: number }): void } } }).__sugorokuE2E;
    hook.map.jumpTo({ center, zoom: 11.5 });
  }, tokyo.coordinates);
  await expect.poll(async () => (await renderedStationLabels(page)).length).toBeGreaterThan(0);
  expect(await stationLabelMinZooms(page)).toEqual([11, 13]);
  expect((await renderedStationLabels(page)).filter((label) => label.labelTier === "ordinary")).toEqual([]);

  const shinjuku = railwayBundle.network.stationsById.get("shinjuku")!;
  await page.evaluate((center) => {
    const hook = (window as unknown as { __sugorokuE2E: { map: { jumpTo(options: { center: [number, number]; zoom: number }): void } } }).__sugorokuE2E;
    hook.map.jumpTo({ center, zoom: 13.5 });
  }, shinjuku.coordinates);
  await expect.poll(async () => (await renderedStationLabels(page)).some((label) => label.labelTier === "ordinary")).toBe(true);

  for (const stationId of ["shinjuku", "tokyo", "yokohama", "omiya"]) {
    const station = railwayBundle.network.stationsById.get(stationId)!;
    await page.evaluate((center) => {
      const hook = (window as unknown as { __sugorokuE2E: { map: { jumpTo(options: { center: [number, number]; zoom: number }): void } } }).__sugorokuE2E;
      hook.map.jumpTo({ center, zoom: 13.5 });
    }, station.coordinates);
    await expect.poll(async () => (await renderedStationLabels(page)).some((label) => label.id === stationId)).toBe(true);
    const labels = await renderedStationLabels(page);
    expect(new Set(labels.map((label) => label.id)).size).toBe(labels.length);
    await page.screenshot({ path: testInfo.outputPath(`labels-${stationId}.png`) });
  }

  const expectedLabels = [
    ["hamamatsucho", "浜松町・大門"],
    ["metro-korakuen", "後楽園・春日"],
    ["odakyu-shin-yurigaoka", "新百合ヶ丘・新百合ケ丘"],
  ] as const;
  for (const [stationId, expectedName] of expectedLabels) {
    const station = railwayBundle.network.stationsById.get(stationId)!;
    await page.evaluate((center) => {
      const hook = (window as unknown as { __sugorokuE2E: { map: { jumpTo(options: { center: [number, number]; zoom: number }): void } } }).__sugorokuE2E;
      hook.map.jumpTo({ center, zoom: 13.5 });
    }, station.coordinates);
    await expect.poll(async () => (await renderedStationLabels(page)).some((label) => label.id === stationId && label.name === expectedName)).toBe(true);
  }
});

test("the service legend collapses; 山手線 progress and 現在地 stay visible", { tag: "@layout" }, async ({ page }) => {
  await startReadyGame(page);
  await openGameMenu(page);
  const panel = gamePanel(page);
  const legend = panel.getByRole("list", { name: "凡例" });
  const toggle = panel.getByRole("button", { name: /地図に出す路線/ });
  const serviceRow = panel.getByRole("checkbox", { name: "京浜東北線を表示" });
  const jrOperator = panel.locator(".game-panel__legend-operator").filter({ hasText: "東日本旅客鉄道" });
  await expect(legend.getByRole("listitem").filter({ hasText: /^踏破済み$/ })).toBeVisible();
  await expect(legend.getByRole("listitem").filter({ hasText: /^未踏破$/ })).toBeVisible();
  await expect(legend.getByRole("listitem").filter({ hasText: /^現在地$/ })).toBeVisible();
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await expect(serviceRow).toBeHidden();
  await expect(panel.getByRole("button", { name: "サイコロを振る" })).toBeInViewport();
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await jrOperator.locator("summary").click();
  await expect(serviceRow).toBeVisible();
  if (isPhone(page)) {
    await screenshot(page, "phone-legend-expanded");
  }
  await toggle.click();
  await expect(serviceRow).toBeHidden();
  await expect(legend.getByRole("listitem").filter({ hasText: /^踏破済み$/ })).toBeVisible();
  await toggle.click();
  await expect(serviceRow).toBeVisible();
  await toggle.click();
  await expect(serviceRow).toBeHidden();
  await toggle.click();
  await expect(serviceRow).toBeVisible();
});

test("pending guidance and heading", { tag: "@layout" }, async ({ page, railwayBundle }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop-chromium", "This paint comparison uses one desktop viewport");
  const game = midGameWithYamanoteProgress(railwayBundle);
  await page.goto("/");
  await writeSaveText(page, serializeGame(game));
  await page.reload();
  await page.getByRole("button", { name: /つづきから/ }).click();
  await expect(gamePanel(page)).toBeVisible();
  await expect.poll(async () => (await readMap(page))?.styleLoaded).toBe(true);

  const expectedBearing = displayedHeading(
    { stationId: game.currentStationId },
    { serviceId: game.currentServiceId, direction: game.direction },
    railwayBundle.network,
  );
  expect(game.turn).toBe(3);
  expect(game.currentStationId).toBe("hamamatsucho");
  expect(game.direction).toBe(1);
  expect(expectedBearing).not.toBeNull();
  expect(expectedBearing).toBeCloseTo(HAMAMATSUCHO_OUTER_LOOP_BEARING, 1);
  const snapshot = await readMap(page);
  expect(snapshot?.markerRendered).toBe(true);
  expect(snapshot?.headingMarker).not.toBeNull();
  const headingMarker = snapshot!.headingMarker!;
  expect(headingMarker.visible).toBe(true);
  expect(headingMarker.rotation).not.toBeNull();
  const rotationDifference = Math.abs((headingMarker.rotation! - expectedBearing! + 540) % 360 - 180);
  expect(rotationDifference, "the DOM beak should apply the reveal-gated bearing").toBeLessThanOrEqual(1);
  expect(headingMarker.projectedCenter).not.toBeNull();
  expect(Math.abs(headingMarker.center.x - headingMarker.projectedCenter!.x)).toBeLessThanOrEqual(2);
  expect(Math.abs(headingMarker.center.y - headingMarker.projectedCenter!.y)).toBeLessThanOrEqual(2);

  const casingPaint = await page.evaluate((layerId) => {
    const map = (window as unknown as { __sugorokuE2E: { map: {
      getPaintProperty(id: string, name: string): unknown;
    } } }).__sugorokuE2E.map;
    return {
      color: map.getPaintProperty(layerId, "line-color"),
      width: map.getPaintProperty(layerId, "line-width"),
      dash: map.getPaintProperty(layerId, "line-dasharray"),
    };
  }, LAYER_IDS.segmentsPendingCasing);
  expect(casingPaint).toEqual({ color: "#ffffff", width: 8, dash: [1, 0.75] });

  const backgroundId = await page.evaluate(() => {
    const map = (window as unknown as { __sugorokuE2E: { map: {
      getStyle(): { layers: { id: string; type: string }[] };
    } } }).__sugorokuE2E.map;
    const background = map.getStyle().layers.find((layer) => layer.type === "background");
    if (!background) throw new Error("The basemap background layer is missing");
    return background.id;
  });
  const backgroundPaints = ["#faf7ef", "#263238"] as const;
  for (const color of backgroundPaints) {
    const appliedColor = await page.evaluate(({ layerId, backgroundColor }) => {
      const map = (window as unknown as { __sugorokuE2E: { map: {
        setPaintProperty(id: string, name: string, value: string): void;
        getPaintProperty(id: string, name: string): unknown;
      } } }).__sugorokuE2E.map;
      map.setPaintProperty(layerId, "background-color", backgroundColor);
      return map.getPaintProperty(layerId, "background-color");
    }, { layerId: backgroundId, backgroundColor: color });
    expect(appliedColor).toBe(color);

    const snapshot = await readMap(page);
    expect(snapshot).not.toBeNull();
    expect(snapshot!.markerRendered).toBe(true);
    expect(snapshot!.headingMarker?.visible).toBe(true);
    expect(snapshot!.headingMarker?.rotation).toEqual(expect.any(Number));
    expect(snapshot!.pendingPaint.color).toBe("#c040cf");
    expect(snapshot!.pendingPaint.dash).toEqual([2, 1.5]);
    expect(snapshot!.completedPaint.dash).toBeNull();
    expect(snapshot!.completedPaint.color).not.toEqual(snapshot!.pendingPaint.color);
    expect(snapshot!.completedRenderedIds.length).toBeGreaterThan(0);
    expect(snapshot!.pendingRenderedIds.length).toBeGreaterThan(0);
  }

  const headingElement = page.locator("[data-map-heading-marker]");
  await expect(headingElement).toHaveCount(1);
  await page.evaluate((styleUrl) => {
    const map = (window as unknown as { __sugorokuE2E: { map: { setStyle(style: string, options: { diff: boolean }): void } } }).__sugorokuE2E.map;
    map.setStyle(styleUrl, { diff: false });
  }, MAP_STYLE_URL);
  await expect.poll(async () => (await readMap(page))?.styleLoaded).toBe(true);
  await expect(headingElement).toHaveCount(1);
  const restoredHeading = (await readMap(page))?.headingMarker;
  expect(restoredHeading?.visible).toBe(true);
  expect(restoredHeading?.rotation).not.toBeNull();
});

interface ThirtyOfThirtyTurn {
  before: ItemGameState;
  after: ItemGameState;
}

/** First engine-played product game whose next turn completes every target segment away from the goal. */
function turnCompletingThirtyOfThirty(bundle: RailwayBundle): ThirtyOfThirtyTurn {
  const targetCount = (game: ItemGameState): number => game.completedSegmentIds.filter((id) => id.startsWith(`${TARGET_SERVICE_ID}:`)).length;
  for (let seed = 0; seed < MAX_THIRTY_SEGMENT_SEEDS; seed += 1) {
    let game = createItemGame(ITEM_GAME_CONFIG, seed.toString(16).padStart(32, "0"), bundle.network);
    for (let turn = 0; turn < MAX_THIRTY_SEGMENT_TURNS && game.status === "playing"; turn += 1) {
      const result = playItemTurn(game, {}, bundle.network).state;
      // A pending discard would put a dialog between the roll and the guidance.
      if (result.pending !== null) break;
      if (targetCount(game) < REQUIRED_TARGET_SEGMENTS && targetCount(result) === REQUIRED_TARGET_SEGMENTS && result.status === "playing") {
        return { before: game, after: result };
      }
      game = result;
    }
  }
  throw new Error("No engine-generated game completed 30/30 away from the goal station");
}

interface HudGeometry {
  progressSlot: DOMRectJSON;
  statsContainer: DOMRectJSON;
  dice: DOMRectJSON;
}
type DOMRectJSON = { x: number; y: number; width: number; height: number };

async function readHudGeometry(page: Page): Promise<HudGeometry> {
  return page.evaluate(() => {
    const rect = (element: Element | null | undefined): DOMRectJSON => {
      if (!element) throw new Error("HUD element is missing");
      const { x, y, width, height } = element.getBoundingClientRect();
      return { x, y, width, height };
    };
    return {
      progressSlot: rect(document.querySelector('.game-panel [data-stat="progress"]')?.parentElement),
      statsContainer: rect(document.querySelector(".hud-hero")),
      dice: rect(document.querySelector(".game-panel__roll")),
    };
  });
}

async function readGoalRing(page: Page, stationId: string, center: [number, number]) {
  return page.evaluate(({ layerId, id, coordinates }) => {
    const map = (window as unknown as { __sugorokuE2E: { map: {
      getFilter(layer: string): unknown;
      getPaintProperty(layer: string, name: string): unknown;
      jumpTo(options: { center: [number, number]; zoom: number }): void;
      project(point: [number, number]): { x: number; y: number };
      queryRenderedFeatures(point: { x: number; y: number }, options: { layers: string[] }): { properties: { id?: string } }[];
    } } }).__sugorokuE2E.map;
    return {
      filter: map.getFilter(layerId),
      strokeColor: map.getPaintProperty(layerId, "circle-stroke-color"),
      strokeWidth: map.getPaintProperty(layerId, "circle-stroke-width"),
      rendered: map.queryRenderedFeatures(map.project(coordinates), { layers: [layerId] })
        .some((feature) => feature.properties.id === id),
    };
  }, { layerId: LAYER_IDS.goalStation, id: stationId, coordinates: center });
}

const FULL_GOAL_GUIDANCE = "新橋に着けばクリア";
const SHORT_GOAL_LABEL = "あとは";
const SHORT_GOAL_STATION = "新橋へ";
// Short-landscape HUD layout at the three reported desktop viewport sizes.
// It loads the whole network 14 times on desktop; that takes up to 60 s with two workers.
const MILESTONE_TEST_TIMEOUT_MS = 90_000;
const MILESTONE_TOAST = "30区間を踏破！あとは新橋に着けばクリア";
const INITIAL_GAME_TURN = 0;
const FIRST_ROLLED_TURN = 1;
const SHORT_LANDSCAPE_TURNS = [INITIAL_GAME_TURN, FIRST_ROLLED_TURN] as const;
const SHORT_LANDSCAPE_VIEWPORTS = [
  { width: 601, height: 375 },
  { width: 640, height: 360 },
  { width: 667, height: 375 },
];

async function fitsOnOneLine(locator: Locator): Promise<boolean> {
  return locator.evaluate((element) => element.scrollWidth <= element.clientWidth);
}

function gameStartingOnTargetLine(bundle: RailwayBundle): ItemGameState {
  for (let seed = 0; seed < MAX_VISUAL_GAME_SEEDS; seed += 1) {
    const game = createItemGame(ITEM_GAME_CONFIG, seed.toString(16).padStart(32, "0"), bundle.network);
    if (game.currentServiceId === TARGET_SERVICE_ID) return game;
  }
  throw new Error("No deterministic new game started on the Yamanote Line");
}

test("short-landscape ride name stays readable at turns zero and one", { tag: "@layout" }, async ({ page, railwayBundle }) => {
  const startingGame = gameStartingOnTargetLine(railwayBundle);
  for (const viewport of SHORT_LANDSCAPE_VIEWPORTS) {
    await page.setViewportSize(viewport);
    await openTitle(page);
    await writeSaveText(page, serializeGame(startingGame));
    await page.reload();
    await page.getByRole("button", { name: /つづきから/ }).click();
    await expect(gamePanel(page)).toBeVisible();

    const turn = page.locator('.game-panel [data-stat="turn"]');
    const rideName = page.locator('.game-panel [data-stat="ride"]');
    for (const expectedTurn of SHORT_LANDSCAPE_TURNS) {
      await expect(turn).toHaveText(String(expectedTurn));
      await expect(rideName).toHaveText("山手線");
      const { scrollWidth, clientWidth } = await rideName.evaluate((element: HTMLElement) => ({
        scrollWidth: element.scrollWidth,
        clientWidth: element.clientWidth,
      }));
      expect(scrollWidth, `${viewport.width}x${viewport.height}, turn ${expectedTurn}: ride name is not ellipsized`)
        .toBeLessThanOrEqual(clientWidth);

      if (expectedTurn === INITIAL_GAME_TURN) await rollOnce(page);
    }
  }
});

test("30 of 30 return guidance", { tag: "@layout" }, async ({ page, railwayBundle }, testInfo) => {
  test.setTimeout(MILESTONE_TEST_TIMEOUT_MS);
  const goalStationId = ITEM_GAME_CONFIG.startStationId;
  const goalStation = railwayBundle.network.stationsById.get(goalStationId)!;
  const { before, after } = turnCompletingThirtyOfThirty(railwayBundle);
  expect(after.currentStationId).not.toBe(goalStationId);
  const completedBefore = before.completedSegmentIds.filter((id) => id.startsWith(`${TARGET_SERVICE_ID}:`)).length;
  expect(completedBefore).toBeLessThan(REQUIRED_TARGET_SEGMENTS);
  await page.emulateMedia({ reducedMotion: "reduce" });

  // Every HUD shows the short pill in the place of the distance; the full sentence is its accessible text.
  const phonePortrait = isPhone(page);
  const viewports = [
    { viewport: phonePortrait ? PHONE_NARROW_VIEWPORT : page.viewportSize()! },
    ...(testInfo.project.name === "desktop-chromium"
      ? SHORT_LANDSCAPE_VIEWPORTS.map((viewport) => ({ viewport }))
      : []),
  ];
  for (const { viewport } of viewports) {
    await page.setViewportSize(viewport);
    await page.goto("/");
    await writeSaveText(page, serializeGame(before));
    await page.reload();
    await page.getByRole("button", { name: /つづきから/ }).click();
    await expect(gamePanel(page)).toBeVisible();
    await expect.poll(async () => (await readMap(page))?.styleLoaded).toBe(true);

    const progressValue = page.locator('.game-panel [data-stat="progress"]');
    const slot = progressValue.locator("..");
    await expect(page.locator("[data-map-goal-callout]")).toHaveCount(0);
    await expect(page.locator("[data-map-goal-pulse]")).toHaveCount(0);
    await expect(progressValue).toHaveText(`${completedBefore}/${REQUIRED_TARGET_SEGMENTS}`);
    await expect(slot.locator(".target-progress__segment")).toHaveCount(REQUIRED_TARGET_SEGMENTS);
    const guidance = gamePanel(page).locator('[data-stat="goal-guidance"]');
    await expect(guidance).toHaveCount(0);
    const preGeometry = await readHudGeometry(page);
    expect((await readGoalRing(page, goalStationId, goalStation.coordinates)).filter).toEqual(["in", ["get", "id"], ["literal", []]]);

    await rollOnce(page);

    // The milestone is delivered once with the arrival publication, ahead of this turn's own item-event toasts.
    const toasts = page.locator(".toast-host__toast");
    await expect(toasts.filter({ hasText: MILESTONE_TOAST })).toHaveCount(1);
    await expect(toasts.first()).toHaveText(MILESTONE_TOAST);

    const goalCallout = page.locator("[data-map-goal-callout]");
    const goalPulse = page.locator("[data-map-goal-pulse] .map-goal-pulse__inner");
    await expect(goalCallout).toHaveText("ここに着けばゴール");
    await expect(goalPulse).toHaveCount(1);
    await expect.poll(() => goalPulse.evaluate((element) => getComputedStyle(element).animationName)).toBe("none");
    await expect(guidance).toBeVisible();
    await expect(guidance.locator("[aria-hidden=true]")).toHaveText(SHORT_GOAL_STATION);
    await expect(guidance.locator("xpath=preceding-sibling::dt")).toHaveText(SHORT_GOAL_LABEL);
    // The full sentence stays the accessible text; the short wording is visual only.
    await expect(guidance).toHaveAttribute("title", FULL_GOAL_GUIDANCE);
    const full = guidance.locator(".visually-hidden");
    await expect(full).toHaveText(FULL_GOAL_GUIDANCE);
    await expect(full).not.toHaveAttribute("aria-hidden", "true");
    await expect(gamePanel(page).locator('[data-stat="proximity"]')).toHaveCount(0);
    const fontSize = await guidance.evaluate((element) => Number.parseFloat(getComputedStyle(element).fontSize));
    expect(fontSize, "the guidance stays readable").toBeGreaterThanOrEqual(MIN_COMPACT_GUIDANCE_FONT_SIZE_PX);
    await expect(progressValue).toHaveText(`${REQUIRED_TARGET_SEGMENTS}/${REQUIRED_TARGET_SEGMENTS}`);
    // The bar stays, complete; the guidance no longer replaces it.
    await expect(slot.locator(".target-progress__segment--completed")).toHaveCount(REQUIRED_TARGET_SEGMENTS);
    await expect(gamePanel(page).getByRole("status")).toHaveCount(1);
    await expect(gamePanel(page).getByRole("heading", { name: "クリア！" })).toHaveCount(0);

    const postGeometry = await readHudGeometry(page);
    expect(postGeometry.progressSlot).toEqual(preGeometry.progressSlot);
    expect(postGeometry.statsContainer).toEqual(preGeometry.statsContainer);
    expect(postGeometry.dice).toEqual(preGeometry.dice);
    expect(await fitsOnOneLine(guidance), "the visible guidance is not ellipsized").toBe(true);
    expect(await fitsOnOneLine(progressValue), "the numeric value is not ellipsized").toBe(true);

    await page.evaluate(({ center, zoom }) => {
      const hook = (window as unknown as { __sugorokuE2E: { map: { jumpTo(options: { center: [number, number]; zoom: number }): void } } }).__sugorokuE2E;
      hook.map.jumpTo({ center, zoom });
    }, { center: goalStation.coordinates, zoom: GOAL_RING_VIEW_ZOOM });
    await expect.poll(async () => await readGoalRing(page, goalStationId, goalStation.coordinates)).toEqual({
      filter: ["==", ["get", "id"], goalStationId],
      strokeColor: GOAL_STATION_RING_COLOR,
      strokeWidth: GOAL_STATION_RING_WIDTH,
      rendered: true,
    });

    // A reload and resume at 30/30 never replays the milestone.
    await page.reload();
    await page.getByRole("button", { name: /つづきから/ }).click();
    await expect(gamePanel(page)).toBeVisible();
    await expect(guidance).toHaveCount(1);
    await expect(toasts).toHaveCount(0);
  }

  // With motion on, the milestone is delivered while the arrival banner is still up, not at publication.
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/");
  await writeSaveText(page, serializeGame(before));
  await page.reload();
  await page.getByRole("button", { name: /つづきから/ }).click();
  await expect(gamePanel(page)).toBeVisible();
  await page.evaluate((text) => {
    const seen = window as unknown as { __milestoneDuringArrival: boolean };
    seen.__milestoneDuringArrival = false;
    new MutationObserver(() => {
      const banner = document.querySelector(".turn-moment-host .arrival-banner");
      const toast = [...document.querySelectorAll(".toast-host__toast")].some((entry) => entry.textContent?.includes(text));
      if (banner && toast) seen.__milestoneDuringArrival = true;
    }).observe(document.body, { subtree: true, childList: true, characterData: true });
  }, MILESTONE_TOAST);
  await diceReady(page).click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { __milestoneDuringArrival: boolean }).__milestoneDuringArrival), { timeout: 20_000 }).toBe(true);
  await expect(page.locator("[data-map-goal-callout]")).toHaveText("ここに着けばゴール");
  await expect.poll(() => page.locator("[data-map-goal-pulse] .map-goal-pulse__inner")
    .evaluate((element) => getComputedStyle(element).animationName)).toBe("map-goal-pulse");
});

test("clicking an ordinary station opens exactly one popup naming it", async ({ page, railwayBundle }) => {
  await startReadyGame(page);
  const { network } = railwayBundle;
  const ordinary = [...network.stationsById.values()].find(
    (station) => (network.servicesByStation.get(station.id) ?? []).length === 1 && !network.servicesByStation.get(station.id)!.includes(TARGET_SERVICE_ID),
  )!;
  await page.evaluate((center) => {
    const hook = (window as unknown as { __sugorokuE2E: { map: { jumpTo(options: { center: [number, number]; zoom: number }): void } } }).__sugorokuE2E;
    hook.map.jumpTo({ center, zoom: 13.5 });
  }, ordinary.coordinates);
  await expect.poll(async () => (await renderedStationIds(page)).includes(ordinary.id)).toBe(true);
  const [point] = await project(page, [ordinary.coordinates]);
  await page.mouse.click(point!.x, point!.y);
  const popup = page.locator(".maplibregl-popup");
  await expect(popup).toHaveCount(1);
  await expect(popup).toContainText(ordinary.name);
});
