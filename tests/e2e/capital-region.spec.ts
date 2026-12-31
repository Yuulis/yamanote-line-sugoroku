import { createGame, playTurn, type ProductTurnResult } from "./fixtures/productGame";
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { CAPITAL_BRANCH_SEED, CAPITAL_GAME_SEED } from "./fixtures/capital-region/seeds";
import { serializeGame } from "../../src/features/game/engine";
import type { ItemGameState } from "../../src/types/network";
import { DEFAULT_GAME_CONFIG } from "../../src/features/game/gameConfig";
import { buildGeometryIndex, buildMovePlan } from "../../src/features/game/animation/movePath";
import { displayedProgress } from "../../src/features/game/animation/displayedProgress";
import { frameAt, hopDurationMs } from "../../src/features/game/animation/timeline";
import { directionLabel } from "../../src/features/game/presentation";
import type { RailwayBundle } from "./fixtures/bundle";
import { createPresentationResolver } from "../../src/features/game/presentationResolver";
import {
  PRODUCT_COMPOSED_GAME_SEED,
  PRODUCT_COMPOSED_SCENARIO_TURNS,
  PRODUCT_HISTORY_GAME_SEED,
  PRODUCT_HISTORY_SCENARIO_TURNS,
  PRODUCT_HUB_GAME_SEED,
  PRODUCT_REVERSE_LANDING_GAME_SEED,
  PRODUCT_REVERSE_LANDING_TURN,
} from "./fixtures/seeds";
import {
  clickDice,
  closeGameLog,
  closeGameMenu,
  diceButton,
  diceMoment,
  followSwitch,
  freezeClock,
  gamePanel,
  markerPosition,
  openClearHistory,
  openGameLog,
  openGameMenu,
  openTitle,
  panelStat,
  readMap,
  readSave,
  REQUIRED_SEGMENTS,
  rollOnce,
  stampsExpected,
  startNewGame,
  targetCompletedIds,
  waitForRollOutcome,
  writeSaveText,
} from "./support/app";
import { advanceLotteryFlip, advanceLotterySettle, advanceArrival, advancePickup, advanceStamps, advanceTumble, awaitMovementRelease } from "./support/turnMoments";
import { expectSavedHistoryRowFields } from "./support/clearHistory";

const PRODUCT_COMPOSED_FORWARD = "jr-shonan-shinjuku-rapid-takasaki:musashi-kosugi:yokohama";
const PRODUCT_COMPOSED_REVERSE = "jr-shonan-shinjuku-rapid-takasaki:yokohama:musashi-kosugi";
const DEFAULT_STEP_MS = 450;

interface ComposedTiming {
  beforeTargetMs: number;
  targetDurationMs: number;
  totalMs: number;
}

function gameBeforeTurn(network: RailwayBundle["network"], seed: string, turn: number): ItemGameState {
  let game = createGame(DEFAULT_GAME_CONFIG, seed, network);
  while (game.status === "playing" && game.turn < turn) game = playTurn(game, network).state;
  if (game.turn !== turn || game.status !== "playing") throw new Error(`Seed ${seed} did not reach turn ${turn}`);
  return game;
}

function composedTiming(bundle: RailwayBundle, result: ProductTurnResult, segmentId: string): ComposedTiming {
  if (!bundle.data.geometry.ok) throw new Error("Product geometry is required for the composed-hop reveal");
  const plan = buildMovePlan(result.events, bundle.network, buildGeometryIndex(bundle.data.geometry.value));
  const targetIndex = plan.findIndex((step) => step.segmentId === segmentId);
  if (targetIndex < 0) throw new Error(`Move does not contain composed segment ${segmentId}`);
  const beforeTargetMs = plan.slice(0, targetIndex).reduce((sum, step) => sum + hopDurationMs(step, DEFAULT_STEP_MS), 0);
  return {
    beforeTargetMs,
    targetDurationMs: hopDurationMs(plan[targetIndex]!, DEFAULT_STEP_MS),
    totalMs: plan.reduce((sum, step) => sum + hopDurationMs(step, DEFAULT_STEP_MS), 0),
  };
}

function composedMidpointPanelState(
  bundle: RailwayBundle,
  before: ItemGameState,
  result: ProductTurnResult,
  segmentId: string,
): { direction: string; progress: string } {
  if (!bundle.data.geometry.ok) throw new Error("Product geometry is required for composed-hop progress");
  const record = result.state.movementHistory.at(-1)!;
  const plan = buildMovePlan(result.events, bundle.network, buildGeometryIndex(bundle.data.geometry.value));
  const targetIndex = plan.findIndex((step) => step.segmentId === segmentId);
  if (targetIndex < 0) throw new Error(`Move does not contain composed segment ${segmentId}`);
  const timing = composedTiming(bundle, result, segmentId);
  const frame = frameAt(plan, timing.beforeTargetMs + timing.targetDurationMs / 2, DEFAULT_STEP_MS);
  if (frame.stepsCompleted !== targetIndex || frame.done) {
    throw new Error(`Composed-hop midpoint did not stay before the landing at step ${targetIndex}`);
  }
  const shown = displayedProgress({ ...result.state, movementHistory: [] }, bundle.network, {
    fromStationId: before.currentStationId,
    steps: plan,
    frame,
  });
  const completedCount = targetCompletedIds({ completedSegmentIds: [...shown.completedSegmentIds] }).length;
  return {
    direction: directionLabel(bundle.network, record.resolvedRide!.serviceId, record.resolvedRide!.direction),
    progress: `${completedCount}/${REQUIRED_SEGMENTS}`,
  };
}

function serviceFeatureIds(bundle: RailwayBundle, serviceId: string): string[] {
  if (!bundle.data.segments.ok) throw new Error("Product segments are required for the landing highlight");
  return [...new Set(bundle.data.segments.value.filter((segment) => segment.serviceId === serviceId).flatMap((segment) => segment.geometryFeatureIds))];
}

function serviceDisplayName(bundle: RailwayBundle, serviceId: string): string {
  return createPresentationResolver(
    bundle.network,
    bundle.data.manifest.ok ? bundle.data.manifest.value.uiPresentation : undefined,
  ).serviceName(serviceId);
}

async function focusMapOnYokohama(page: Page, bundle: RailwayBundle): Promise<void> {
  const center = bundle.network.stationsById.get("yokohama")!.coordinates;
  await page.getByRole("button", { name: "全体", exact: true }).click();
  await page.evaluate((coordinates) => {
    const map = (window as unknown as { __sugorokuE2E: { map: { jumpTo(options: { center: [number, number]; zoom: number }): void } } }).__sugorokuE2E.map;
    map.jumpTo({ center: coordinates, zoom: 10.5 });
  }, center);
}

/**
 * Frozen-clock roll that completes the pre-move moment (S11): click, advance the
 * tumble, decline any adjustment, then advance the stamps when the saved record
 * has modifiers. The movement is released but has not drawn a frame yet.
 */
async function rollThroughPreMove(page: Page): Promise<void> {
  const turnBefore = await clickDice(page);
  await expect(diceMoment(page)).toBeVisible();
  await advanceTumble(page);
  await waitForRollOutcome(page, turnBefore);
  await expect.poll(async () => (await readSave(page))?.turn).toBe(turnBefore + 1);
  const record = (await readSave(page))!.movementHistory.at(-1)!;
  if (stampsExpected(record)) await advanceStamps(page);
  await expect(diceMoment(page)).toHaveCount(0);
  // Callers prime the first movement frame next: it must already be requested.
  await awaitMovementRelease(page);
}

async function resumeSavedGame(page: Page, game: ItemGameState): Promise<void> {
  await openTitle(page);
  await writeSaveText(page, serializeGame(game));
  await page.reload();
  await page.getByRole("button", { name: /つづきから/ }).click();
}

test.use({ dataset: "capital-region", gameSeed: CAPITAL_GAME_SEED });

async function expectFit(page: Page, bundle: RailwayBundle, targetOnly: boolean): Promise<void> {
  const points = [...bundle.network.servicesById.values()]
    .filter((service) => !targetOnly || service.id === DEFAULT_GAME_CONFIG.targetServiceId)
    .flatMap((service) => Object.values(service.platformCoordinates));
  const projected = await page.evaluate((coordinates) => {
    const map = (window as unknown as { __sugorokuE2E: { map: { project(point: [number, number]): { x: number; y: number } } } }).__sugorokuE2E.map;
    return coordinates.map((point) => { const { x, y } = map.project(point); return { x, y }; });
  }, points);
  const viewport = page.viewportSize()!;
  const panel = (await gamePanel(page).boundingBox())!;
  for (const { x, y } of projected) {
    expect(x).toBeGreaterThanOrEqual(0);
    expect(x).toBeLessThanOrEqual(viewport.width);
    expect(y).toBeGreaterThanOrEqual(0);
    expect(y).toBeLessThanOrEqual(viewport.height);
    expect(x < panel.x || x > panel.x + panel.width || y < panel.y || y > panel.y + panel.height).toBe(true);
  }
}

test("regional target view and full overview fit outside the panel; operator line groups are selectable", { tag: "@layout" }, async ({ page, railwayBundle }) => {
  await openTitle(page);
  await startNewGame(page);
  await expect.poll(async () => (await readMap(page))?.styleLoaded).toBe(true);
  await expectFit(page, railwayBundle, true);
  await page.getByRole("button", { name: "全体", exact: true }).click();
  await expectFit(page, railwayBundle, false);
  await openGameMenu(page);
  await expect(followSwitch(page)).not.toBeChecked();
  const panelLocator = gamePanel(page);
  const group = panelLocator.locator(".game-panel__legend-operator").filter({ hasText: "Fixture railway" });
  await expect(group.locator("summary")).toContainText("Fixture railway");
  await expect(group.locator("summary")).toHaveText("Fixture railway4路線");
  await expect(group.locator("details")).not.toHaveAttribute("open");
  await group.locator("summary").click();
  const singleService = group.getByRole("checkbox", { name: "広域支線を表示" });
  await expect(singleService).toHaveCount(1);
  await expect(panelLocator.getByRole("checkbox", { name: "テスト支線を表示" })).toHaveCount(0);
  await expect(group.getByRole("checkbox")).toHaveCount(5);
  const multiServiceGroup = group.getByRole("checkbox", { name: "テスト広域線を表示" });
  await expect(multiServiceGroup).toBeVisible();
  const multiServiceMembers = [...railwayBundle.network.servicesById.values()]
    .filter((service) => service.lineIds.includes("capital-fan"))
    .map((service) => service.name)
    .sort();
  expect(multiServiceMembers).toEqual(["広域北系統", "広域東系統", "広域海岸系統"]);
  expect(multiServiceMembers).toHaveLength(3);
  await group.locator("summary").click();
  await expect(group.locator("details")).not.toHaveAttribute("open");
  await closeGameMenu(page);
  await page.getByRole("button", { name: "山手線", exact: true }).click();
  await expectFit(page, railwayBundle, true);
  const viewport = page.viewportSize()!;
  const panel = (await gamePanel(page).boundingBox())!;
  if (viewport.width <= 600) expect(panel.height).toBeLessThanOrEqual(viewport.height * 0.45 + 1);
  // Item inventory makes this a scrollable panel. Return from the line settings
  // to the roll control, then verify it is reachable without covering the map.
  await diceButton(page).scrollIntoViewIfNeeded();
  await expect(diceButton(page)).toBeInViewport();
  await expect(diceButton(page)).toHaveAttribute("aria-disabled", "false");
});

test.describe("current product scenarios", () => {
  test.use({ dataset: "real", gameSeed: PRODUCT_HUB_GAME_SEED });

  test("hub summary expands every candidate outside aria-live; selection and reload are deterministic", async ({ page, railwayBundle }) => {
    await openTitle(page);
    await startNewGame(page);
    await rollOnce(page);
    await openGameLog(page);
    const result = gamePanel(page).locator(".game-panel__lottery");
    await expect(result).toHaveText("品川：7系統から抽選 → 京急本線 普通 ／ 方向抽選 → 泉岳寺方面");
    const candidates = gamePanel(page).locator(".game-panel__candidates");
    await expect(candidates).not.toHaveAttribute("aria-live");
    await candidates.locator("summary").click();
    const firstMove = (await readSave(page))!.movementHistory[0]!;
    expect(firstMove).toMatchObject({
      toStationId: "shinagawa",
      landing: { serviceId: "keikyu-main", direction: 1 },
    });
    const expectedCandidates = railwayBundle.network.servicesByStation.get("shinagawa")!;
    const presentation = createPresentationResolver(
      railwayBundle.network,
      railwayBundle.data.manifest.ok ? railwayBundle.data.manifest.value.uiPresentation : undefined,
    );
    await expect(candidates.getByRole("listitem")).toHaveCount(6);
    for (const row of presentation.candidateRows(expectedCandidates)) {
      await expect(candidates.getByRole("listitem").filter({ hasText: row.label })).toBeVisible();
    }
    await candidates.locator("summary").click();
    await closeGameLog(page);
    await expect.poll(async () => (await readMap(page))?.highlightedFeatureIds)
      .toContain("keikyu-main:shinagawa~keikyu-kita-shinagawa");
    const committed = (await readSave(page))!;
    await page.reload();
    await page.getByRole("button", { name: /^つづきから .+・2ターン目・踏破 \d+\/\d+$/ }).click();
    await expect.poll(async () => (await readMap(page))?.styleLoaded).toBe(true);
    expect(await readSave(page)).toEqual(committed);
    await expect.poll(async () => (await readMap(page))?.marker).toEqual(markerPosition(railwayBundle, committed));
  });

  test.describe("paced composed-hop reveal", () => {
    test.use({ reducedMotion: "no-preference" });

    test("forward composed hop reveals the product geometry and landing highlight", async ({ page, railwayBundle }) => {
      await page.clock.install();
      const forwardBefore = gameBeforeTurn(railwayBundle.network, PRODUCT_COMPOSED_GAME_SEED, PRODUCT_COMPOSED_SCENARIO_TURNS.forward - 1);
      const forwardResult = playTurn(forwardBefore, railwayBundle.network);
      const forwardRecord = forwardResult.state.movementHistory.at(-1)!;
      expect(forwardRecord.traversedSegmentIds).toContain(PRODUCT_COMPOSED_FORWARD);
      const forwardTiming = composedTiming(railwayBundle, forwardResult, PRODUCT_COMPOSED_FORWARD);
      const expectedMidpoint = composedMidpointPanelState(
        railwayBundle,
        forwardBefore,
        forwardResult,
        PRODUCT_COMPOSED_FORWARD,
      );
      await resumeSavedGame(page, forwardBefore);
      await expect.poll(async () => (await readMap(page))?.styleLoaded).toBe(true);
      await focusMapOnYokohama(page, railwayBundle);
      await freezeClock(page);
      // S11: the 16 ms frame and the composed-hop clock below start after the tumble/stamps.
      await rollThroughPreMove(page);
      await expect.poll(async () => (await readSave(page))?.turn).toBe(PRODUCT_COMPOSED_SCENARIO_TURNS.forward);
      const forwardCommitted = (await readSave(page))!;
      expect(forwardCommitted).toEqual(forwardResult.state);
      await page.clock.runFor(16);
      await page.clock.fastForward(forwardTiming.beforeTargetMs + forwardTiming.targetDurationMs / 2);
      await openGameLog(page);
      await expect(gamePanel(page).locator(".game-panel__lottery")).toHaveText("移動中…");
      await expect(panelStat(page, "進行方向")).toHaveText(expectedMidpoint.direction);
      await expect(panelStat(page, "踏破区間")).toHaveText(expectedMidpoint.progress);
      await expectMarkerBetween(
        page,
        markerPosition(railwayBundle, forwardBefore),
        markerPosition(railwayBundle, forwardCommitted),
      );
      const rapidFeatureIds = serviceFeatureIds(railwayBundle, forwardRecord.resolvedRide!.serviceId);
      await expect.poll(async () => (await readMap(page))?.highlightedFeatureIds).toEqual(rapidFeatureIds);
      const composedFeatures = railwayBundle.network.segmentsById.get(PRODUCT_COMPOSED_FORWARD)!.geometryFeatureIds;
      await expect.poll(async () => (await readMap(page))?.highlightedRenderedIds)
        .toEqual(expect.arrayContaining([...composedFeatures]));
      await gamePanel(page).getByRole("button", { name: "演出をスキップ", exact: true }).click();
      const forwardLandingService = forwardRecord.landing!.serviceId;
      await expect(panelStat(page, "乗車中")).toHaveText(serviceDisplayName(railwayBundle, forwardLandingService));
      const forwardLandingFeatures = serviceFeatureIds(railwayBundle, forwardLandingService);
      await expect.poll(async () => (await readMap(page))?.highlightedFeatureIds).toEqual(forwardLandingFeatures);

      expect(await readSave(page)).toEqual(forwardCommitted);
    });

    test("reverse composed hop reveals reversed geometry and landing highlight", async ({ page, railwayBundle }) => {
      await page.clock.install();
      const before = gameBeforeTurn(railwayBundle.network, PRODUCT_COMPOSED_GAME_SEED, PRODUCT_COMPOSED_SCENARIO_TURNS.reverse - 1);
      const result = playTurn(before, railwayBundle.network);
      const record = result.state.movementHistory.at(-1)!;
      expect(record.traversedSegmentIds).toContain(PRODUCT_COMPOSED_REVERSE);
      const timing = composedTiming(railwayBundle, result, PRODUCT_COMPOSED_REVERSE);
      const expectedMidpoint = composedMidpointPanelState(railwayBundle, before, result, PRODUCT_COMPOSED_REVERSE);
      await resumeSavedGame(page, before);
      await expect.poll(async () => (await readMap(page))?.styleLoaded).toBe(true);
      await focusMapOnYokohama(page, railwayBundle);
      await freezeClock(page);
      // S11: the 16 ms frame and the composed-hop clock below start after the tumble/stamps.
      await rollThroughPreMove(page);
      await expect.poll(async () => (await readSave(page))?.turn).toBe(PRODUCT_COMPOSED_SCENARIO_TURNS.reverse);
      const committed = (await readSave(page))!;
      expect(committed).toEqual(result.state);
      await page.clock.runFor(16);
      await page.clock.fastForward(timing.beforeTargetMs + timing.targetDurationMs / 2);
      await openGameLog(page);
      await expect(gamePanel(page).locator(".game-panel__lottery")).toHaveText("移動中…");
      await expect(panelStat(page, "進行方向")).toHaveText(expectedMidpoint.direction);
      await expect(panelStat(page, "踏破区間")).toHaveText(expectedMidpoint.progress);
      await expectMarkerBetween(page, markerPosition(railwayBundle, before), markerPosition(railwayBundle, committed));
      await expect.poll(async () => (await readMap(page))?.highlightedFeatureIds)
        .toEqual(serviceFeatureIds(railwayBundle, record.resolvedRide!.serviceId));
      const composedFeatures = railwayBundle.network.segmentsById.get(PRODUCT_COMPOSED_REVERSE)!.geometryFeatureIds;
      await expect.poll(async () => (await readMap(page))?.highlightedRenderedIds)
        .toEqual(expect.arrayContaining([...composedFeatures]));
      await gamePanel(page).getByRole("button", { name: "演出をスキップ", exact: true }).click();
      const landingServiceId = record.landing!.serviceId;
      await expect(panelStat(page, "乗車中")).toHaveText(serviceDisplayName(railwayBundle, landingServiceId));
      await expect.poll(async () => (await readMap(page))?.highlightedFeatureIds)
        .toEqual(serviceFeatureIds(railwayBundle, landingServiceId));
      expect(await readSave(page)).toEqual(committed);
    });
  });

  test.describe("natural reverse completion", () => {
    test.use({ reducedMotion: "no-preference" });

    test("switches from the ridden rapid to the landing service", async ({ page, railwayBundle }) => {
      const before = gameBeforeTurn(railwayBundle.network, PRODUCT_REVERSE_LANDING_GAME_SEED, PRODUCT_REVERSE_LANDING_TURN - 1);
      const result = playTurn(before, railwayBundle.network);
      const record = result.state.movementHistory.at(-1)!;
      expect(record).toMatchObject({
        resolvedRide: { serviceId: "jr-shonan-shinjuku-rapid-takasaki", direction: -1 },
        landing: { serviceId: "metro-fukutoshin", direction: -1 },
      });
      expect(record.traversedSegmentIds).toContain(PRODUCT_COMPOSED_REVERSE);
      const timing = composedTiming(railwayBundle, result, PRODUCT_COMPOSED_REVERSE);
      await page.clock.install();
      await resumeSavedGame(page, before);
      await expect.poll(async () => (await readMap(page))?.styleLoaded).toBe(true);
      await focusMapOnYokohama(page, railwayBundle);
      await freezeClock(page);
      // S11: the 16 ms frame and the composed-hop clock below start after the tumble/stamps.
      await rollThroughPreMove(page);
      await expect.poll(async () => (await readSave(page))?.turn).toBe(PRODUCT_REVERSE_LANDING_TURN);
      const committed = (await readSave(page))!;
      expect(committed).toEqual(result.state);
      await page.clock.runFor(16);
      await page.clock.fastForward(timing.beforeTargetMs + timing.targetDurationMs / 2);
      await expectMarkerBetween(page, markerPosition(railwayBundle, before), markerPosition(railwayBundle, committed));
      await expect.poll(async () => (await readMap(page))?.highlightedFeatureIds)
        .toEqual(serviceFeatureIds(railwayBundle, record.resolvedRide!.serviceId));
      const remaining = Math.max(0, timing.totalMs - 16 - timing.beforeTargetMs - timing.targetDurationMs / 2);
      await page.clock.fastForward(remaining + 50);
      // Arrival checkpoint (S12): the move ended at 池袋 on the ridden rapid. Until the arrival publishes the landing,
      // the HUD and the map highlight keep the ridden service and the marker sits on its 池袋 platform.
      const ridden = record.resolvedRide!.serviceId;
      const ikebukuroName = railwayBundle.network.stationsById.get("ikebukuro")!.name;
      await expect(page.locator(".turn-moment-host .arrival-banner")).toHaveText(`到着${ikebukuroName}`);
      await expect(panelStat(page, "現在駅")).toHaveText(ikebukuroName);
      await expect(panelStat(page, "乗車中")).toHaveText(serviceDisplayName(railwayBundle, ridden));
      await expect(diceButton(page)).toHaveAttribute("aria-disabled", "true");
      await expect.poll(async () => (await readMap(page))?.highlightedFeatureIds)
        .toEqual(serviceFeatureIds(railwayBundle, ridden));
      await expect.poll(async () => (await readMap(page))?.marker)
        .toEqual(markerPosition(railwayBundle, { ...committed, currentServiceId: ridden }));
      await advanceArrival(page);
      const landingCandidates = record.landingSnapshot?.services;
      if ((landingCandidates?.length ?? 0) > 1 || (landingCandidates?.find((candidate) => candidate.serviceId === record.landing?.serviceId)?.directions.length ?? 0) > 1) {
        await advanceLotteryFlip(page);
        await expect(diceButton(page)).toHaveAttribute("aria-disabled", "true");
        await advanceLotterySettle(page);
      }
      if (record.kind === "item-ride" && record.itemEvents.some((event) => event.type === "pickup-retained" || event.type === "pickup-pending-discard")) {
        await expect(page.locator('.turn-moment-host [data-stage="pickup"]')).toBeVisible();
        await expect(diceButton(page)).toHaveAttribute("aria-disabled", "true");
        await advancePickup(page);
      }
      await expect(page.locator(".turn-moment-host .arrival-banner")).toHaveCount(0);
      // Published checkpoint: the committed landing service, its highlight and its platform, then readiness.
      await expect(diceButton(page)).toHaveText("サイコロを振る");
      await expect(panelStat(page, "現在駅")).toHaveText(railwayBundle.network.stationsById.get("ikebukuro")!.name);
      await expect(panelStat(page, "乗車中")).toHaveText(serviceDisplayName(railwayBundle, "metro-fukutoshin"));
      await expect.poll(async () => (await readMap(page))?.highlightedFeatureIds)
        .toEqual(serviceFeatureIds(railwayBundle, "metro-fukutoshin"));
      await expect.poll(async () => (await readMap(page))?.marker).toEqual(markerPosition(railwayBundle, committed));
      await expect(diceButton(page)).toHaveAttribute("aria-disabled", "false");
      expect(await readSave(page)).toEqual(committed);
    });
  });

  test("clear history pages retain every product record, and reopened results restore the saved history", { tag: "@layout" }, async ({ page, railwayBundle }) => {
    let game = createGame(DEFAULT_GAME_CONFIG, PRODUCT_HISTORY_GAME_SEED, railwayBundle.network);
    while (game.status === "playing" && game.turn < 100) game = playTurn(game, railwayBundle.network).state;
    expect(game).toMatchObject({ status: "completed", turn: PRODUCT_HISTORY_SCENARIO_TURNS.completed, currentStationId: "shimbashi" });
    await openTitle(page);
    await writeSaveText(page, serializeGame(game));
    await page.reload();
    await page.getByRole("button", { name: /^クリア結果を見る/ }).click();
    const clear = page.getByRole("region", { name: "クリア！" });
    await expect(clear.locator(".clear-screen__history")).toHaveCount(0);
    await expect(clear.locator("details")).toHaveCount(0);
    const dialog = await openClearHistory(clear);
    const items = dialog.locator(".clear-screen__history li");
    const history = dialog.locator(".clear-screen__history");
    const uiPresentation = railwayBundle.data.manifest.ok ? railwayBundle.data.manifest.value.uiPresentation : undefined;
    const presentation = createPresentationResolver(railwayBundle.network, uiPresentation);
    await expect(items).toHaveCount(20);
    await expectSavedHistoryRowFields(items.first(), game.movementHistory[0]!, 0, railwayBundle.network, presentation);
    await expect(dialog.getByRole("button", { name: "前のページ" })).toBeDisabled();
    await history.evaluate((element) => { element.scrollTop = element.scrollHeight; });
    await expect.poll(() => history.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
    await expect(items.first()).not.toBeInViewport();
    await dialog.getByRole("button", { name: "次のページ" }).click();
    await expect(items).toHaveCount(20);
    await expectSavedHistoryRowFields(items.first(), game.movementHistory[20]!, 20, railwayBundle.network, presentation);
    await expect.poll(() => history.evaluate((element) => element.scrollTop)).toBe(0);
    await expect(items.first()).toBeInViewport({ ratio: 1 });
    await dialog.getByRole("button", { name: "次のページ" }).click();
    await expect(items).toHaveCount(20);
    await expectSavedHistoryRowFields(items.first(), game.movementHistory[40]!, 40, railwayBundle.network, presentation);
    await expectSavedHistoryRowFields(items.last(), game.movementHistory[59]!, 59, railwayBundle.network, presentation);
    await dialog.getByRole("button", { name: "次のページ" }).click();
    await expect(items).toHaveCount(20);
    await expectSavedHistoryRowFields(items.first(), game.movementHistory[60]!, 60, railwayBundle.network, presentation);
    await dialog.getByRole("button", { name: "次のページ" }).click();
    await expect(items).toHaveCount(PRODUCT_HISTORY_SCENARIO_TURNS.completed - 80);
    await expectSavedHistoryRowFields(items.first(), game.movementHistory[80]!, 80, railwayBundle.network, presentation);
    await expectSavedHistoryRowFields(items.last(), game.movementHistory.at(-1)!, game.movementHistory.length - 1, railwayBundle.network, presentation);
    await expect(dialog.getByRole("button", { name: "次のページ" })).toBeDisabled();
    await dialog.getByRole("button", { name: "前のページ" }).click();
    await dialog.getByRole("button", { name: "前のページ" }).click();
    await dialog.getByRole("button", { name: "前のページ" }).click();
    await expectSavedHistoryRowFields(items.first(), game.movementHistory[20]!, 20, railwayBundle.network, presentation);
    await dialog.getByRole("button", { name: "前のページ" }).click();
    await expect(items).toHaveCount(20);
    await expectSavedHistoryRowFields(items.first(), game.movementHistory[0]!, 0, railwayBundle.network, presentation);
    expect((await readSave(page))?.movementHistory).toEqual(game.movementHistory);
    await expect(dialog.locator(".clear-screen__page-status")).toHaveText("1 / 5ページ");
    await dialog.getByRole("button", { name: "閉じる" }).click();
    await expect(dialog).toBeHidden();
    await expect(clear.getByRole("button", { name: "移動履歴を見る" })).toBeFocused();
    await page.reload();
    await page.getByRole("button", { name: /^クリア結果を見る/ }).click();
    const reopened = await openClearHistory(clear);
    await expect(reopened.locator(".clear-screen__history li")).toHaveCount(20);
    await expectSavedHistoryRowFields(
      reopened.locator(".clear-screen__history li").first(), game.movementHistory[0]!, 0,
      railwayBundle.network, presentation,
    );
    expect(await readSave(page)).toEqual(game);
  });
});

test.describe("branch", () => {
  test.use({ gameSeed: CAPITAL_BRANCH_SEED });
  test("rides the branch through its hub and reports the service boundary", async ({ page }) => {
    await openTitle(page);
    await startNewGame(page);
    for (let turn = 0; turn < 4; turn += 1) await rollOnce(page);
    await expect(panelStat(page, "乗車中")).toHaveText("広域支線");
    await openGameLog(page);
    await expect(panelStat(page, "出目")).toHaveText("6（6マス、2駅移動、残り4は使わず）");
    await expect(gamePanel(page).locator(".game-panel__lottery")).toContainText("系統の端");
    await rollOnce(page);
    expect((await readSave(page))?.movementHistory.at(-1)?.traversedSegmentIds).toEqual(["capital-branch:capital-branch-end:shinagawa", "capital-branch:shinagawa:capital-west"]);
  });
});

/**
 * Assert the marker is strictly between `start` and `end` while the clock is
 * paused mid-move. Advancing the clock only fires the animation frame: React
 * commits it, and RailwayMap's effect writes the marker source, in later page
 * tasks, and WebKit can answer the next evaluate before they run. With the
 * clock paused no further frame fires, so polling only waits for the frame
 * already computed; the end check runs on the same sample the poll accepted.
 */
async function expectMarkerBetween(page: Page, start: [number, number], end: [number, number]): Promise<void> {
  let marker: [number, number] | null = null;
  await expect.poll(
    async () => {
      marker = (await readMap(page))?.marker ?? null;
      return marker !== null && (marker[0] !== start[0] || marker[1] !== start[1]);
    },
    { message: "the marker source should leave the start while the clock is paused mid-move" },
  ).toBe(true);
  expect(marker).not.toBeNull();
  expect(marker).not.toEqual(start);
  expect(marker).not.toEqual(end);
}
