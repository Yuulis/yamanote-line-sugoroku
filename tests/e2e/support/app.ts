import { expect, type APIRequestContext, type Locator, type Page } from "@playwright/test";
import type { ItemGameState, ItemTurnRecord } from "../../../src/types/network";
import type { RailwayBundle } from "../fixtures/bundle";
import { goalChoiceKey } from "../../../src/features/editions/goalChoice";
import { LINE_GOALS } from "../../../src/features/editions/lineGoals";
import { OPERATOR_GOALS } from "../../../src/features/editions/operatorGoals";
import { LAYER_IDS, SOURCE_IDS } from "../../../src/features/map/mapConfig";
import { createItemGame, playItemTurn, resolveItemDiscard } from "../../../src/features/game/engine";
import { ITEM_GAME_CONFIG } from "../../../src/features/game/gameConfig";
import { FIXTURE_VERY_FAST_MOMENT_GAME_SEED, FIXTURE_VERY_FAST_MOMENT_TURN } from "../fixtures/seeds";
import type { MoveEvent } from "../../../src/features/game/engine";
import { buildGeometryIndex, buildMovePlan } from "../../../src/features/game/animation/movePath";
import { hopDurationMs, MAX_MOVE_DURATION_MS } from "../../../src/features/game/animation/timeline";

// Page helpers shared by the specs. Selectors are role / accessible-name
// based; the game state is read from the app's own save (localStorage) and
// the live map from the opt-in hook (src/features/map/e2eHook.ts).

export const SAVE_STORAGE_KEY = "yamanote-line-sugoroku:save:v1";
export const EDITION_ID = "tokyo-suburban";
/** Spelled out like the lap's key: a changed key would lose the games people have saved. */
export function operatorSaveKey(goalId: string): string {
  return `${SAVE_STORAGE_KEY}:${EDITION_ID}%3A${goalId}`;
}
export const REQUIRED_SEGMENTS = 30;
/**
 * How far ahead of the page clock `freezeClock` pauses. Generous on purpose:
 * under parallel load a software-rendered page can stall for over a second
 * between reading the time and pausing, and pausing "in the past" throws.
 */
const FREEZE_AHEAD_MS = 60_000;

export type SavedMove = ItemTurnRecord;
export type SavedGame = ItemGameState;

export interface MapSnapshot {
  styleLoaded: boolean;
  highlightedFeatureIds: string[];
  highlightedColor: unknown;
  highlightedRenderedIds: string[];
  /** Coordinates in the marker's GeoJSON source. */
  marker: [number, number] | null;
  /** The marker layer draws a visible feature at `marker` (not just stored). */
  markerRendered: boolean;
  /** Station currently selected by the independent goal ring layer. */
  goalStationId: string | null;
  /** The DOM beak, including its applied world bearing and screen alignment. */
  headingMarker: {
    visible: boolean;
    rotation: number | null;
    center: { x: number; y: number };
    projectedCenter: { x: number; y: number } | null;
  } | null;
  /** Geometry feature ids in the completed layer's `in` filter literal. */
  completedFilterIds: string[];
  /** Geometry feature ids the completed / pending line layers actually render. */
  completedRenderedIds: string[];
  pendingRenderedIds: string[];
  /** Paint that tells the two layers apart (spec 6.2: colour and line style). */
  completedPaint: LinePaint;
  pendingPaint: LinePaint;
  /** Geometry feature ids in the arrival flash layer's `in` filter literal (S13); empty when nothing flashes. */
  flashFilterIds: string[];
  /** The flash layer's `line-opacity`; null when the layer is missing. */
  flashOpacity: number | null;
}

export interface LinePaint {
  color: unknown;
  dash: unknown;
}

/** `source` of public/data/manifest.json: what the credits must show. */
export interface ManifestSource {
  attribution: string;
  license: string;
  url: string;
}

export interface Station {
  id: string;
  name: string;
  coordinates: [number, number];
}

/** The title screen (<main>, labelled by its heading). */
export function titleScreen(page: Page): Locator {
  return page.getByRole("main", { name: "山手線すごろく" });
}

export function gamePanel(page: Page): Locator {
  return page.getByRole("main", { name: "ゲーム操作" });
}

/**
 * Open the clear screen's 移動履歴 dialog through its 「移動履歴を見る」 button and return the modal. Rows and paging
 * are queried from the returned dialog, never from the card (the card itself no longer lists the history).
 */
export async function openClearHistory(clear: Locator): Promise<Locator> {
  await clear.getByRole("button", { name: "移動履歴を見る" }).click();
  const dialog = clear.page().getByRole("dialog", { name: "移動履歴" });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("heading", { name: "移動履歴" })).toBeFocused();
  return dialog;
}

export function diceButton(page: Page): Locator {
  return gamePanel(page).getByRole("button", { name: /サイコロを振る|移動する|移動中…|抽選中…/ });
}

/** `data-stat` marker for each panel stat label (the value element). */
const STAT_DATA_BY_LABEL: Readonly<Record<string, string>> = {
  "現在駅": "station",
  "乗車中": "ride",
  "進行方向": "direction",
  "ターン数": "turn",
  "踏破区間": "progress",
  "出目": "roll",
};

/** A panel value, found by its name through `data-stat`. The turn is in the closed menu on the compact panel. */
export function panelStat(page: Page, label: string): Locator {
  const stat = STAT_DATA_BY_LABEL[label];
  if (!stat) throw new Error(`Unknown game panel stat label: ${label}`);
  return gamePanel(page).locator(`[data-stat="${stat}"]`);
}

type PhoneMenuSection = "log" | "settings";

/** Find the visible legacy disclosure trigger that controls a labelled region. */
async function visibleRegionTrigger(panel: Locator, region: Locator, name: string): Promise<Locator | null> {
  const regionId = await region.getAttribute("id");
  if (!regionId) throw new Error(`Missing id on region controlled by ${name}`);
  const candidates = panel.getByRole("button", { name, exact: true });
  const candidateCount = await candidates.count();
  for (let index = 0; index < candidateCount; index += 1) {
    const candidate = candidates.nth(index);
    if (await candidate.isVisible() && await candidate.getAttribute("aria-controls") === regionId) return candidate;
  }
  return null;
}

/** Open the phone disclosure and select its log or settings section. */
async function openPhoneMenuSection(panel: Locator, section: PhoneMenuSection): Promise<void> {
  const trigger = panel.locator(".phone-menu__trigger");
  if (await trigger.count() !== 1 || !await trigger.isVisible()) {
    throw new Error(`No visible phone menu trigger for ${section}`);
  }
  if (await trigger.getAttribute("aria-expanded") !== "true") await trigger.click();
  const sectionLabel = section === "log" ? "ログ" : "設定";
  const sectionButton = panel.locator(".phone-menu__sections").getByRole("button", { name: sectionLabel, exact: true });
  if (await sectionButton.getAttribute("aria-pressed") !== "true") await sectionButton.click();
}

/** Close the phone disclosure when a requested region is embedded in it. */
async function closePhoneMenu(panel: Locator): Promise<void> {
  const trigger = panel.locator(".phone-menu__trigger");
  if (await trigger.count() !== 1 || !await trigger.isVisible()) {
    throw new Error("No visible legacy or phone menu trigger to close");
  }
  if (await trigger.getAttribute("aria-expanded") === "true") await trigger.click();
}

/** Open the turn log if needed and wait for its labelled region to be visible. */
export async function openGameLog(page: Page): Promise<void> {
  const panel = gamePanel(page);
  const region = panel.getByRole("region", { name: "ターンのログ", exact: true, includeHidden: true });
  const trigger = await visibleRegionTrigger(panel, region, "ログ");
  if (trigger) {
    if (await trigger.getAttribute("aria-expanded") !== "true") await trigger.click();
  } else {
    await openPhoneMenuSection(panel, "log");
  }
  await expect(region).toBeVisible();
}

/** Close the turn log if needed and wait for its labelled region to be hidden. */
export async function closeGameLog(page: Page): Promise<void> {
  const panel = gamePanel(page);
  const region = panel.getByRole("region", { name: "ターンのログ", exact: true, includeHidden: true });
  const trigger = await visibleRegionTrigger(panel, region, "ログ");
  if (trigger) {
    if (await trigger.getAttribute("aria-expanded") === "true") await trigger.click();
  } else {
    await closePhoneMenu(panel);
  }
  await expect(region).toBeHidden();
}

/** Open the game menu if needed and wait for its labelled region to be visible. */
export async function openGameMenu(page: Page): Promise<void> {
  const panel = gamePanel(page);
  const region = panel.getByRole("region", { name: "メニュー", exact: true, includeHidden: true });
  const trigger = await visibleRegionTrigger(panel, region, "メニュー");
  if (trigger) {
    if (await trigger.getAttribute("aria-expanded") !== "true") await trigger.click();
  } else {
    await openPhoneMenuSection(panel, "settings");
  }
  await expect(region).toBeVisible();
}

/** Close the game menu if needed and wait for its labelled region to be hidden. */
export async function closeGameMenu(page: Page): Promise<void> {
  const panel = gamePanel(page);
  const region = panel.getByRole("region", { name: "メニュー", exact: true, includeHidden: true });
  const trigger = await visibleRegionTrigger(panel, region, "メニュー");
  if (trigger) {
    if (await trigger.getAttribute("aria-expanded") === "true") await trigger.click();
  } else {
    await closePhoneMenu(panel);
  }
  await expect(region).toBeHidden();
}

/** 現在地を追う in the open menu; its state is `aria-checked`. */
export function followSwitch(page: Page): Locator {
  return gamePanel(page).getByRole("switch", { name: "現在地を追う", exact: true });
}

/** One option of 駒の速さ or 演出 in the open menu. */
export function settingOption(page: Page, setting: "駒の速さ" | "演出", option: string): Locator {
  return gamePanel(page).getByRole("group", { name: setting, exact: true }).getByRole("radio", { name: option, exact: true });
}

/** Asks for a new game from the open menu; the caller answers the confirmation. */
export async function requestNewGame(page: Page): Promise<void> {
  await gamePanel(page).getByRole("button", { name: "新しく始める", exact: true }).click();
}

/** Leaves the game from the open menu. */
export async function returnToTitle(page: Page): Promise<void> {
  await gamePanel(page).getByRole("button", { name: "タイトルに戻る", exact: true }).click();
}

/**
 * Locate an inventory slot by its visible item heading. S20 keeps that
 * heading inside `.item-slot`; S21 adds an item-card opener to the slot and
 * labels the resulting dialog with the same item name.
 */
export function inventoryItem(page: Page, name: string): Locator {
  return gamePanel(page).locator(".item-slot")
    .filter({ has: page.getByRole("heading", { name, exact: true }) });
}

/** Open an item's card, then activate its 使う action. */
export async function useInventoryItem(page: Page, name: string): Promise<void> {
  await inventoryItem(page, name).getByRole("button").click();
  const card = gamePanel(page).getByRole("dialog", { name, exact: true });
  await expect(card).toBeVisible();
  await card.getByRole("button", { name: "使う", exact: true }).click();
}

export async function openTitle(page: Page): Promise<void> {
  await page.goto("/");
  await expect(titleScreen(page)).toBeVisible();
}

export async function startNewGame(page: Page): Promise<void> {
  await page.getByRole("button", { name: "はじめから" }).click();
  await expect(gamePanel(page)).toBeVisible();
  await expect(panelStat(page, "ターン数")).toHaveText("0");
}

/**
 * The dice once it accepts a roll: it keeps its label while a post-move reveal
 * disables it, so readiness is `aria-disabled="false"`, never the label alone.
 */
export function diceReady(page: Page): Locator {
  return diceButton(page).and(page.locator('[aria-disabled="false"]'));
}

/**
 * Roll once and wait until the move has settled: the saved turn, any presented
 * discard dialog resolved, then an enabled dice (or the clear screen).
 *
 * Works under reduced motion and with a real clock. Under a frozen clock the
 * caller must advance every active stage first (see `./turnMoments`).
 */
export async function rollOnce(page: Page): Promise<void> {
  const turnBefore = (await readSave(page))?.turn ?? 0;
  await revealUnadjustedRoll(page);
  await expect.poll(async () => {
    const save = await readSave(page);
    return save?.pending?.kind === "discard" || save?.turn === turnBefore + 1;
  }).toBe(true);
  if ((await readSave(page))?.pending?.kind === "discard") {
    // A saved pending record is not proof the dialog is mounted: wait for it.
    const discard = page.getByRole("dialog", { name: "捨てるアイテムを選ぶ" });
    await expect(discard).toBeVisible();
    await discard.getByRole("radio").last().check();
    await discard.getByRole("button", { name: /を捨てる$/ }).click();
  }
  await expect.poll(async () => (await readSave(page))?.turn).toBe(turnBefore + 1);
  const clear = page.getByRole("heading", { name: "クリア！" });
  await expect(diceReady(page).or(clear)).toBeVisible();
}

/**
 * Whether the saved record shows modifier stamps after the tumble (S11), read
 * from the record's own fields rather than the production predicate: rapid,
 * oversleep, a roll adjustment, a double ticket, a forced (delayed) face or an
 * activated delay. Deadhead turns have no die and no stamps. Frozen-clock
 * callers advance `advanceStamps` exactly when this is true.
 */
export function stampsExpected(record: SavedMove): boolean {
  if (record.kind !== "item-ride") return false;
  return record.movementMode !== "normal" || record.adjustment !== null
    || record.command.items.some((item) => item.kind === "double")
    // A reroll shows no stamp: the move starts at once with the second die.
    || (record.reroll === null && record.effectiveFace !== record.rawRoll)
    || record.itemEvents.some((event) => event.type === "effect-activated" && event.effect === "delay");
}

/** The dice tumble / stamps card of the turn-moment overlay (S11). */
export function diceMoment(page: Page): Locator {
  return page.locator(".turn-moment-host .dice-tumble");
}

/**
 * Click the dice once and return the saved turn number from just before the
 * click. Pair it with `waitForRollOutcome`; between the two, a frozen-clock test
 * advances the tumble (`advanceTumble`); after the outcome it advances the
 * stamps (`advanceStamps`) when `stampsExpected` holds for the saved record.
 */
export async function clickDice(page: Page): Promise<number> {
  const turnBefore = (await readSave(page))?.turn ?? 0;
  await diceButton(page).click();
  return turnBefore;
}

/** The dialog that asks what to do with the rolled die; its title depends on the tickets held. */
export function rollDecisionDialog(page: Page): Locator {
  return page.getByRole("dialog", { name: /^(?:出目を調整しますか？|出目を変えますか？|振り直しますか？)$/ });
}

/**
 * Wait for the outcome of a dice click made at `turnBefore` and explicitly
 * decline adjustment; leave movement/discard visible.
 *
 * A saved pending roll (`pending.kind === "roll"`) only means an adjustment
 * decision exists, not that its dialog is mounted, so the helper waits for the
 * actual `role=dialog`. Under a frozen clock the dialog cannot appear until the
 * tumble is advanced (S11), which is why this wait is separate from the click.
 */
export async function waitForRollOutcome(page: Page, turnBefore: number): Promise<void> {
  const adjustment = rollDecisionDialog(page);
  await expect.poll(async () => {
    const save = await readSave(page);
    if (save?.pending?.kind === "roll") return await adjustment.isVisible();
    return await adjustment.isVisible() || save?.pending?.kind === "discard" || save?.turn === turnBefore + 1;
  }).toBe(true);
  if (await adjustment.isVisible()) await adjustment.getByRole("button", { name: "そのまま続ける" }).click();
}

/**
 * Reveal a die, explicitly declining adjustment; leave movement/discard visible.
 * Composes `clickDice` and `waitForRollOutcome`, so it is only usable with a real
 * clock or reduced motion; a frozen-clock caller calls the two steps itself and
 * advances the tumble between them (S11: an adjustment dialog appears only after
 * the tumble).
 */
export async function revealUnadjustedRoll(page: Page): Promise<void> {
  await waitForRollOutcome(page, await clickDice(page));
}

/** The part of the saved game that tells an accepted save from a pending or failed one. */
export interface SaveObservation {
  turn: number;
  pendingKind: "roll" | "discard" | null;
  history: number;
}

/** Read the stored save as a `SaveObservation`; null when nothing is stored. */
export async function observeSave(page: Page): Promise<SaveObservation | null> {
  const save = await readSave(page);
  return save === null ? null : { turn: save.turn, pendingKind: save.pending?.kind ?? null, history: save.movementHistory.length };
}

/**
 * Wait until storage holds the acknowledged save of `turn`: that turn is
 * committed with no pending decision and one history record per turn. A pending
 * roll/discard record, or the previous turn after a failed write, does not pass.
 * The poll stops at the first matching read; "exactly one turn" is proven by
 * `history === turn` (one record per turn), and callers that must exclude a
 * later extra turn assert again after their next checkpoint.
 */
export async function expectAcceptedSave(page: Page, turn: number): Promise<void> {
  await expect.poll(() => observeSave(page)).toEqual({ turn, pendingKind: null, history: turn });
}

/**
 * Stop time in the page (clock must be installed before navigation): no
 * animation frame runs afterwards, so a started move stays "in progress"
 * until the test presses スキップ, and assertions never race the animation.
 */
export async function freezeClock(page: Page): Promise<void> {
  const pageNow = await page.evaluate(() => Date.now());
  await page.clock.pauseAt(pageNow + FREEZE_AHEAD_MS);
}

/** The save of the goal last chosen on the title screen; the lap's when none was. */
export async function readSaveText(page: Page): Promise<string | null> {
  return page.evaluate(({ choiceKey, keys, lapKey }) => localStorage.getItem(keys[localStorage.getItem(choiceKey) ?? ""] ?? lapKey), {
    choiceKey: goalChoiceKey(EDITION_ID),
    keys: Object.fromEntries([...LINE_GOALS, ...OPERATOR_GOALS].map(({ id }) => [id, operatorSaveKey(id)])),
    lapKey: SAVE_STORAGE_KEY,
  });
}

export async function readSave(page: Page): Promise<SavedGame | null> {
  const text = await readSaveText(page);
  return text === null ? null : (JSON.parse(text) as SavedGame);
}

export async function writeSaveText(page: Page, text: string): Promise<void> {
  await page.evaluate(({ key, value }) => localStorage.setItem(key, value), {
    key: SAVE_STORAGE_KEY,
    value: text,
  });
}

/** Live map state, or null while no map with railway layers exists. */
export async function readMap(page: Page): Promise<MapSnapshot | null> {
  return page.evaluate(
    async ({ layers, markerSourceId }) => {
      interface RenderedFeature {
        properties: Record<string, unknown>;
      }
      interface HookMap {
        isStyleLoaded(): boolean | void;
        getLayer(layerId: string): unknown;
        getFilter(layerId: string): unknown;
        getPaintProperty(layerId: string, name: string): unknown;
        getSource(id: string): { getData(): Promise<unknown> } | undefined;
        project(lngLat: [number, number]): { x: number; y: number };
        getContainer(): HTMLElement;
        getBearing(): number;
        queryRenderedFeatures(
          pointOrOptions?: unknown,
          options?: { layers: string[] },
        ): RenderedFeature[];
      }
      const hook = (window as unknown as { __sugorokuE2E?: { map?: HookMap | null } })
        .__sugorokuE2E;
      const map = hook?.map;
      // A replaced style drops the railway layers until "style.load" re-adds them.
      if (!map || !map.getLayer(layers.completed)) return null;
      const data = (await map.getSource(markerSourceId)?.getData()) as
        | { features: { geometry: { coordinates: [number, number] } }[] }
        | undefined;
      const markerFeature = data?.features[0];
      const marker = markerFeature?.geometry.coordinates ?? null;
      const headingElement = document.querySelector<HTMLElement>("[data-map-heading-marker]");
      const headingBounds = headingElement?.getBoundingClientRect();
      const mapBounds = map.getContainer().getBoundingClientRect();
      const markerProjection = marker === null ? null : map.project(marker);
      const cssRotation = headingElement?.style.transform.match(/rotateZ\((-?[\d.]+)deg\)/);
      const cssRotationDegrees = cssRotation ? Number(cssRotation[1]) : null;
      const headingRotation = cssRotationDegrees === null
        ? null
        : ((cssRotationDegrees + map.getBearing()) % 360 + 360) % 360;
      const headingVisibility = headingElement ? window.getComputedStyle(headingElement) : null;
      const headingMarker = headingElement && headingBounds
        ? {
            visible: !headingElement.hidden && headingVisibility?.visibility === "visible" &&
              headingVisibility.display !== "none" && headingVisibility.opacity !== "0" &&
              headingElement.getClientRects().length > 0,
            rotation: headingRotation,
            center: {
              x: headingBounds.left + headingBounds.width / 2,
              y: headingBounds.top + headingBounds.height / 2,
            },
            projectedCenter: markerProjection
              ? { x: mapBounds.left + markerProjection.x, y: mapBounds.top + markerProjection.y }
              : null,
          }
        : null;
      const renderedIds = (layerId: string): string[] => {
        if (!map.getLayer(layerId)) return [];
        const features = map.queryRenderedFeatures({ layers: [layerId] });
        return [...new Set(features.map((feature) => String(feature.properties.featureId)))];
      };
      // Hit-testing ignores opacity and a zero radius still hits via the
      // stroke, so a hidden marker is also caught from its paint.
      const isPositive = (value: unknown): boolean => typeof value === "number" && value > 0;
      const paint = (layerId: string) => ({
        color: map.getPaintProperty(layerId, "line-color") ?? null,
        dash: map.getPaintProperty(layerId, "line-dasharray") ?? null,
      });
      // Target-scoped v3 filter: ["all", target, ["in", ["get", "featureId"], ["literal", ids]]]
      const filter = map.getFilter(layers.completed) as [string, unknown, [string, unknown, [string, string[]]]];
      // The flash layer uses the same target-scoped filter shape.
      const flashFilter = map.getLayer(layers.flash)
        ? map.getFilter(layers.flash) as [string, unknown, [string, unknown, [string, string[]]]]
        : null;
      const flashOpacity = map.getLayer(layers.flash) ? map.getPaintProperty(layers.flash, "line-opacity") : null;
      const goalFilter = map.getFilter(layers.goal) as [string, unknown, string] | undefined;
      return {
        styleLoaded: Boolean(map.isStyleLoaded()),
        highlightedFeatureIds: (map.getFilter(layers.highlighted) as [string, unknown, [string, string[]]])?.[2]?.[1] ?? [],
        highlightedColor: map.getPaintProperty(layers.highlighted, "line-color"),
        highlightedRenderedIds: renderedIds(layers.highlighted),
        marker,
        markerRendered:
          marker !== null &&
          map.queryRenderedFeatures(map.project(marker), { layers: [layers.marker] }).length > 0 &&
          isPositive(map.getPaintProperty(layers.marker, "circle-radius")) &&
          isPositive(map.getPaintProperty(layers.marker, "circle-opacity") ?? 1),
        goalStationId: goalFilter?.[0] === "==" && typeof goalFilter[2] === "string" ? goalFilter[2] : null,
        headingMarker,
        completedFilterIds: filter?.[2]?.[2]?.[1] ?? [],
        completedRenderedIds: renderedIds(layers.completed),
        pendingRenderedIds: renderedIds(layers.pending),
        completedPaint: paint(layers.completed),
        pendingPaint: paint(layers.pending),
        flashFilterIds: flashFilter?.[2]?.[2]?.[1] ?? [],
        flashOpacity: typeof flashOpacity === "number" ? flashOpacity : null,
      };
    },
    {
      layers: {
        highlighted: LAYER_IDS.currentService,
        completed: LAYER_IDS.segmentsCompleted,
        pending: LAYER_IDS.segmentsPending,
        flash: LAYER_IDS.segmentsFlash,
        marker: LAYER_IDS.currentPosition,
        goal: LAYER_IDS.goalStation,
      },
      markerSourceId: SOURCE_IDS.currentPosition,
    },
  );
}

/**
 * Exact natural movement time of a replayed turn: the sum of the distance-based
 * hop durations (P1 planner) at `stepMs`, capped like the app. It is never
 * `physicalHops * stepMs`. Callers replay the turn offline and check the replay
 * against the saved record before trusting the number.
 */
export function movementDurationMs(bundle: RailwayBundle, events: readonly MoveEvent[], stepMs: number): number {
  const geometry = buildGeometryIndex(bundle.data.geometry.ok ? bundle.data.geometry.value : undefined);
  const plan = buildMovePlan(events, bundle.network, geometry);
  return Math.min(plan.reduce((sum, step) => sum + hopDurationMs(step, stepMs), 0), MAX_MOVE_DURATION_MS);
}

/** Stations from the app's own data (served by `vite preview`). */
export async function loadStations(request: APIRequestContext | RailwayBundle): Promise<Map<string, Station>> {
  if ("network" in request) return new Map(request.network.stationsById);
  const response = await request.get("data/stations.json");
  expect(response.ok()).toBe(true);
  const stations = (await response.json()) as Station[];
  return new Map(stations.map((station) => [station.id, station]));
}

/** Data credit from the app's own manifest (served by `vite preview`). */
export async function loadManifestSource(request: APIRequestContext | RailwayBundle): Promise<ManifestSource> {
  if ("data" in request) {
    if (!request.data.manifest.ok) throw new Error("Bundle manifest failed to load");
    return request.data.manifest.value.source;
  }
  const response = await request.get("data/manifest.json");
  expect(response.ok()).toBe(true);
  const manifest = (await response.json()) as { source: ManifestSource };
  return manifest.source;
}

/** Goal progress excludes every non-Yamanote directed segment. */
export function targetCompletedIds(game: Pick<SavedGame, "completedSegmentIds">): string[] {
  return game.completedSegmentIds.filter((id) => id.startsWith("jr-yamanote:"));
}

/** Canonical feature ids for the Yamanote +1 directed pair contract. */
export function targetFeatureIds(game: Pick<SavedGame, "completedSegmentIds">, bundle: RailwayBundle): string[] {
  return [...new Set(targetCompletedIds(game).flatMap((id) => {
    const segment = bundle.network.segmentsById.get(id);
    if (!segment) throw new Error(`Missing completed segment ${id}`);
    return segment.geometryFeatureIds;
  }))];
}

/** The platform the committed (next) ride uses after the landing. */
export function markerPosition(bundle: RailwayBundle, save: SavedGame): [number, number] {
  const point = bundle.network.servicesById.get(save.currentServiceId)?.platformCoordinates[save.currentStationId];
  if (!point) throw new Error("Missing platform point");
  return point;
}

/** Pinned engine replay: forced oversleep stamps, lottery and full-inventory pickup on turn 11. */
export function combinedMomentGame(bundle: RailwayBundle): ItemGameState {
  let game: ItemGameState = createItemGame(ITEM_GAME_CONFIG, "000000000000000000000000000079a2", bundle.network);
  while (game.turn < 10) {
    game = playItemTurn(game, {}, bundle.network).state;
    if (game.pending?.kind === "discard") game = resolveItemDiscard(game, game.pending.item.id).state;
  }
  return game;
}

/** Pinned very-fast replay: a target-segment flash and overflow pickup precede a retained adjustment decision. */
export function combinedAdjustmentMomentGame(bundle: RailwayBundle): ItemGameState {
  let game: ItemGameState = createItemGame(ITEM_GAME_CONFIG, FIXTURE_VERY_FAST_MOMENT_GAME_SEED, bundle.network);
  while (game.turn < FIXTURE_VERY_FAST_MOMENT_TURN) {
    const result = playItemTurn(game, {}, bundle.network);
    game = result.state.pending?.kind === "discard" ? resolveItemDiscard(result.state, result.state.pending.item.id).state : result.state;
  }
  return game;
}

/** Sets the map credit open or folded with its own toggle, which also cancels the automatic fold of a wide window. */
export async function setAttributionExpanded(attribution: Locator, expanded: boolean): Promise<void> {
  const isExpanded = (): Promise<boolean> =>
    attribution.evaluate((element) => element.classList.contains("maplibregl-compact-show"));
  const toggle = attribution.locator(".maplibregl-ctrl-attrib-button");
  await toggle.click();
  if (await isExpanded() !== expanded) await toggle.click();
  await expect.poll(isExpanded).toBe(expanded);
}
