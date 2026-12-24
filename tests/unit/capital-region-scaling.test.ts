import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { Map as MapLibreMap } from "maplibre-gl";
import { createGame, playTurn, restoreGame, serializeGame, type MoveResult } from "../../src/features/game/engine";
import { DEFAULT_GAME_CONFIG } from "../../src/features/game/gameConfig";
import { LEGACY_CAPITAL_REGION_CONFIG } from "./fixtures/legacyConfig";
import { buildGeometryIndex, buildMovePlan, positionAlong } from "../../src/features/game/animation/movePath";
import { frameAt, hopDurationMs, HOP_TIMING } from "../../src/features/game/animation/timeline";
import { displayedProgress } from "../../src/features/game/animation/displayedProgress";
import { lastMoveOf, reduceGameSession, startSession } from "../../src/features/game/gameSession";
import { displayedRide, landingText } from "../../src/features/game/presentation";
import { GamePanel } from "../../src/features/game/components/GamePanel";
import { deriveTurnMomentDisplay } from "../../src/features/game/turnMomentPresentation";
import { createPresentationResolver } from "../../src/features/game/presentationResolver";
import { platformPosition } from "../../src/features/game/engine";
import { initialOverviewServices } from "../../src/features/map/camera";
import { buildTrackColorExpression } from "../../src/features/map/lineColor";
import { indexServiceGeometry } from "../../src/features/map/serviceGeometry";
import { buildCorridorOffsets } from "../../src/features/map/corridorOffsets";
import { addRailwayLayers, setSegmentFlashFeatures, updateHighlightedService } from "../../src/features/map/railwayLayers";
import { CORRIDOR_OFFSET_ZOOM_STOPS, CORRIDOR_SLOT_SPACING_PX, LAYER_IDS, SOURCE_IDS } from "../../src/features/map/mapConfig";
import { loadBundle } from "../e2e/fixtures/bundle";
import { CAPITAL_BRANCH_SEED, CAPITAL_GAME_SEED, CAPITAL_SCENARIO_TURNS } from "../e2e/fixtures/capital-region/seeds";

const bundle = await loadBundle("capital-region");
const { network, data } = bundle;
// Seeded journeys and fixture-specific presentation below retain the archived
// JR East rules. The live overview assertion uses current production rules.
if (!data.geometry.ok || !data.services.ok || !data.segments.ok || !data.stations.ok) throw new Error("Fixture must be complete");
const canonicalGeometry = data.geometry.value;

function evaluateLineOffset(expression: unknown, zoom: number, corridorSlot?: number): number {
  if (!Array.isArray(expression) || expression[0] !== "interpolate") throw new Error("Expected a zoom interpolation");
  const [, , , startZoom, startValue, endZoom, endExpression] = expression;
  if (typeof startZoom !== "number" || typeof startValue !== "number" || typeof endZoom !== "number") {
    throw new Error("Expected numeric zoom stops");
  }
  if (!Array.isArray(endExpression) || endExpression[0] !== "*") throw new Error("Expected a slot spacing expression");
  const [, coalesceExpression, spacing] = endExpression;
  if (!Array.isArray(coalesceExpression) || coalesceExpression[0] !== "coalesce") throw new Error("Expected a fallback slot");
  const slot = corridorSlot ?? coalesceExpression[2];
  if (typeof slot !== "number" || typeof spacing !== "number") throw new Error("Expected numeric slot and spacing");
  const endValue = slot * spacing;
  if (zoom <= startZoom) return startValue;
  if (zoom >= endZoom) return endValue;
  return startValue + ((zoom - startZoom) / (endZoom - startZoom)) * (endValue - startValue);
}

const geometry = buildGeometryIndex(data.geometry.value);
const services = data.services.value;
const segments = data.segments.value;
const stations = data.stations.value;
const expectedServiceIdsAt = (stationId: string): string[] => services.services
  .filter((service) => service.stationIds.includes(stationId))
  .map((service) => service.id);
const fresh = createGame(LEGACY_CAPITAL_REGION_CONFIG, CAPITAL_GAME_SEED, network);
const turns: MoveResult[] = [];
let game = fresh;
while (game.status === "playing" && game.turn < 100) {
  const result = playTurn(game, network);
  turns.push(result);
  game = result.state;
}

describe("legacy capital-region fixture and pinned seeds", () => {
  it("contains eight services, a seven-way hub, shared multi-line rapid geometry and a branch", () => {
    expect(services.services).toHaveLength(8);
    expect(network.servicesByStation.get("shinagawa")).toHaveLength(7);
    expect(services.services.find((s) => s.id === "capital-rapid")).toMatchObject({ kind: "rapid", lineIds: ["capital-main-a", "capital-main-b"] });
    const forward = segments.find((s) => s.id === "capital-rapid:shinagawa:capital-south")!;
    const reverse = segments.find((s) => s.id === "capital-rapid:capital-south:shinagawa")!;
    expect(reverse.geometryFeatureIds).toEqual([...forward.geometryFeatureIds].reverse());
    expect(new Set(forward.geometryFeatureIds.map((id) => data.geometry.ok && data.geometry.value.features.find((f) => f.id === id)!.properties.serviceId)).size).toBe(2);
    expect(network.servicesById.get("capital-branch")?.stationIds).toEqual(["capital-west", "shinagawa", "capital-branch-end"]);
  });

  it("pins transfer, forward rapid, reverse rapid and completion", () => {
    expect(network.servicesByStation.get("shinagawa")).toEqual(expectedServiceIdsAt("shinagawa"));
    expect(network.servicesByStation.get("shinagawa")).toHaveLength(7);
    expect(network.servicesByStation.get("capital-south")).toEqual(expectedServiceIdsAt("capital-south"));
    expect(turns.slice(0, 3).map((t) => ({ roll: t.roll, station: t.state.currentStationId, service: t.state.currentServiceId, direction: t.state.direction }))).toEqual([
      { roll: 4, station: "shinagawa", service: "capital-rapid", direction: 1 },
      { roll: 2, station: "capital-south", service: "capital-rapid", direction: -1 },
      { roll: 3, station: "shinagawa", service: "capital-owner-a", direction: 1 },
    ]);
    expect(game).toMatchObject({ status: "completed", turn: CAPITAL_SCENARIO_TURNS.completed, currentStationId: "shimbashi" });
    expect(game.movementHistory.at(-1)?.landing).toBeNull();
  });

  it("proves the legacy resumed completion input rides rapid and lands on owner A", () => {
    const saved = turns[CAPITAL_SCENARIO_TURNS.rapidForward - 1]!.state;
    expect(saved).toMatchObject({ turn: 2, currentStationId: "capital-south", currentServiceId: "capital-rapid", direction: -1 });
    const restored = restoreGame(serializeGame(saved), network, { expectedConfig: LEGACY_CAPITAL_REGION_CONFIG, requireSeededRolls: true });
    const result = playTurn(restored, network);
    expect(result).toEqual(turns[CAPITAL_SCENARIO_TURNS.rapidReverse - 1]);
    expect(result.state.movementHistory.at(-1)).toMatchObject({
      roll: 3,
      serviceId: "capital-rapid",
      fromStationId: "capital-south",
      toStationId: "shinagawa",
      traversedSegmentIds: ["capital-rapid:capital-south:shinagawa"],
      landing: { serviceId: "capital-owner-a", direction: 1 },
    });
    const plan = buildMovePlan(result.events, network, geometry);
    expect(plan).toHaveLength(1);
    expect(hopDurationMs(plan[0]!, 450)).toBe(1200);
    expect(frameAt(plan, 650, 450).done).toBe(false);
    expect(frameAt(plan, 1300, 450).done).toBe(true);
  });

  it("proves the independent branch seed uses a service-boundary then crosses the fork", () => {
    let state = createGame(LEGACY_CAPITAL_REGION_CONFIG, CAPITAL_BRANCH_SEED, network);
    const results: MoveResult[] = [];
    for (let index = 0; index < 5; index += 1) {
      const result = playTurn(state, network);
      results.push(result);
      state = result.state;
    }
    expect(results[2]?.state.currentServiceId).toBe("capital-branch");
    expect(results[3]?.state.movementHistory.at(-1)).toMatchObject({ serviceId: "capital-branch", toStationId: "capital-branch-end", stopReason: "endpoint" });
    expect(lastMoveOf(results[3]!.state, network)?.endpointKind).toBe("service-boundary");
    expect(results[4]?.state.movementHistory.at(-1)?.traversedSegmentIds).toEqual(["capital-branch:capital-branch-end:shinagawa", "capital-branch:shinagawa:capital-west"]);
  });

  it("restores every pinned save without redrawing any lottery", () => {
    for (const state of [fresh, ...turns.map((turn) => turn.state)]) {
      const restored = restoreGame(serializeGame(state), network, { expectedConfig: LEGACY_CAPITAL_REGION_CONFIG, requireSeededRolls: true });
      expect(restored).toEqual(state);
      if (state.status === "playing") expect(playTurn(restored, network)).toEqual(playTurn(state, network));
    }
  });
});

describe("scaled map and presentation", () => {
  const legendMarkup = (): string => {
    const session = startSession(LEGACY_CAPITAL_REGION_CONFIG, CAPITAL_GAME_SEED, network, 1);
    const turnDisplay = deriveTurnMomentDisplay({ session, network, presentation: createPresentationResolver(network), progress: { stationId: session.game.currentStationId, position: platformPosition(network, session.game.currentServiceId, session.game.currentStationId), completedSegmentIds: session.game.completedSegmentIds, stepsCompleted: 0 }, attempt: null, revealStage: "done", restoredOrOmitted: true });
    return renderToStaticMarkup(createElement(GamePanel, {
    session, turnDisplay,
    network,
    lines: services.lines,
    requiredCount: 30,
    saveStatus: null,
    follow: true,
    speedId: "normal" as const, presentationLevel: "all", onSelectPresentation: () => {},
    reducedMotion: true,
    onRoll: () => {},
    onSkip: () => {},
    onToggleFollow: () => {},
    onSelectSpeed: () => {},
    onNewGame: () => {},
    onShowTitle: () => {},
  }));
  };

  it("renders a single-service UI group as one checkbox legend row", () => {
    const markup = legendMarkup();
    expect(markup).toContain('aria-label="広域支線を表示"');
    expect(markup).toContain("Fixture railway");
    expect(markup).not.toContain("（1系統）");
  });

  it("renders a multi-service UI group once under its operator", () => {
    const markup = legendMarkup();
    expect(markup).toContain('aria-label="テスト広域線を表示"');
    expect(markup).toMatch(/>Fixture railway<\/span><span class="menu-row__value">4路線</);
    expect(markup).not.toContain("広域北系統");
  });

  it("indexes rapid primitives by the ridden service regardless of owner, with no direction duplicates", () => {
    expect(indexServiceGeometry(segments).get("capital-rapid")).toEqual(["capital-owner-a:shinagawa~capital-joint", "capital-owner-b:capital-joint~capital-south"]);
  });

  it("uses line metadata, configured target and a separate service-coloured highlight", () => {
    const layers: Record<string, Record<string, unknown>> = {};
    const filters: Record<string, unknown> = {};
    const paints: Record<string, unknown> = {};
    const sources: Record<string, { data: unknown }> = {};
    const map = {
      addSource: (id: string, source: { data: unknown }) => { sources[id] = source; },
      addLayer: (layer: { id: string }) => { layers[layer.id] = layer; },
      getLayer: (id: string) => layers[id],
      setFilter: (id: string, filter: unknown) => { filters[id] = filter; },
      setPaintProperty: (id: string, name: string, value: unknown) => { paints[`${id}:${name}`] = value; },
    } as unknown as MapLibreMap;
    const corridorGeometry = buildCorridorOffsets(canonicalGeometry, "custom-target");
    addRailwayLayers(map, {
      geometry: canonicalGeometry,
      corridorGeometry,
      lines: services.lines,
      services: services.services,
      targetServiceId: "custom-target",
    });
    expect(sources[SOURCE_IDS.corridorSegments]?.data).toBe(corridorGeometry);
    expect(layers[LAYER_IDS.services]?.filter).toEqual(["!=", ["get", "serviceId"], "custom-target"]);
    expect(layers[LAYER_IDS.services]?.paint).toMatchObject({ "line-width": 3, "line-opacity": 0.75 });
    expect(layers[LAYER_IDS.currentService]?.paint).toMatchObject({ "line-width": 7 });
    expect((layers[LAYER_IDS.currentService]?.paint as Record<string, unknown>)?.["line-opacity"] ?? 1).toBe(1);
    expect(layers[LAYER_IDS.base]?.paint).toMatchObject({ "line-color": buildTrackColorExpression(services.lines) });
    const offset = (layers[LAYER_IDS.services]?.paint as Record<string, unknown>)?.["line-offset"];
    expect(layers[LAYER_IDS.services]?.source).toBe(SOURCE_IDS.corridorSegments);
    expect(layers[LAYER_IDS.currentService]?.source).toBe(SOURCE_IDS.corridorSegments);
    expect(layers[LAYER_IDS.lotteryCandidates]?.source).toBe(SOURCE_IDS.corridorSegments);
    expect((layers[LAYER_IDS.currentService]?.paint as Record<string, unknown>)?.["line-offset"]).toBe(offset);
    expect((layers[LAYER_IDS.lotteryCandidates]?.paint as Record<string, unknown>)?.["line-offset"]).toBe(offset);
    expect(offset).toEqual([
      "interpolate", ["linear"], ["zoom"],
      CORRIDOR_OFFSET_ZOOM_STOPS[0]![0], 0,
      CORRIDOR_OFFSET_ZOOM_STOPS[CORRIDOR_OFFSET_ZOOM_STOPS.length - 1]![0],
      ["*", ["coalesce", ["get", "corridorSlot"], 0], CORRIDOR_SLOT_SPACING_PX],
    ]);
    expect(evaluateLineOffset(offset, 10, 3)).toBe(0);
    expect(evaluateLineOffset(offset, 11, -2)).toBe(0);
    expect(evaluateLineOffset(offset, 12)).toBe(0);
    expect(evaluateLineOffset(offset, 12, 0)).toBe(0);
    expect(evaluateLineOffset(offset, 13, 2)).toBe(2 * CORRIDOR_SLOT_SPACING_PX);
    expect(evaluateLineOffset(offset, 13, -1)).toBe(-CORRIDOR_SLOT_SPACING_PX);
    for (const id of [LAYER_IDS.base, LAYER_IDS.segmentsPendingCasing, LAYER_IDS.segmentsPending, LAYER_IDS.segmentsCompleted, LAYER_IDS.segmentsFlash]) {
      expect(layers[id]?.source).toBe(SOURCE_IDS.segments);
      expect(layers[id]?.paint).not.toHaveProperty("line-offset");
    }
    expect(layers[LAYER_IDS.segmentsPending]?.filter).toEqual(expect.arrayContaining([["==", ["get", "serviceId"], "custom-target"]]));
    expect(layers[LAYER_IDS.segmentsPendingCasing]?.filter).toEqual(layers[LAYER_IDS.segmentsPending]?.filter);
    // S13: the flash layer is scoped to the configured target, empty and transparent until an arrival flashes.
    expect(layers[LAYER_IDS.segmentsFlash]?.filter).toEqual(["all", ["==", ["get", "serviceId"], "custom-target"], ["in", ["get", "featureId"], ["literal", []]]]);
    expect(layers[LAYER_IDS.segmentsFlash]?.paint).toMatchObject({ "line-opacity": 0 });
    const ids = indexServiceGeometry(segments).get("capital-rapid")!;
    updateHighlightedService(map, ids, "#EE2222");
    expect(filters[LAYER_IDS.currentService]).toEqual(["in", ["get", "featureId"], ["literal", ids]]);
    expect(paints[`${LAYER_IDS.currentService}:line-color`]).toBe("#EE2222");
    setSegmentFlashFeatures(map, ids, "custom-target");
    expect(filters[LAYER_IDS.segmentsFlash]).toEqual(["all", ["==", ["get", "serviceId"], "custom-target"], ["in", ["get", "featureId"], ["literal", ids]]]);

    const focusedLayers: Record<string, Record<string, unknown>> = {};
    const focusedMap = {
      addSource: () => {},
      addLayer: (layer: { id: string }) => { focusedLayers[layer.id] = layer; },
    } as unknown as MapLibreMap;
    addRailwayLayers(focusedMap, {
      geometry: data.geometry.ok ? data.geometry.value : undefined,
      lines: services.lines,
      services: services.services,
      targetServiceId: "custom-target",
      focusBackground: true,
    });
    expect(focusedLayers[LAYER_IDS.services]?.paint).toMatchObject({ "line-width": 2, "line-opacity": 0.40 });
    expect(focusedLayers[LAYER_IDS.currentService]?.paint).toMatchObject({ "line-width": 7 });
    expect((focusedLayers[LAYER_IDS.currentService]?.paint as Record<string, unknown>)?.["line-opacity"] ?? 1).toBe(1);
  });

  it("keeps the legacy fixture overview and starts the live product map on the target", async () => {
    expect(initialOverviewServices(services.services, LEGACY_CAPITAL_REGION_CONFIG.targetServiceId).map((s) => s.id)).toEqual([LEGACY_CAPITAL_REGION_CONFIG.targetServiceId]);
    const live = await loadBundle("real");
    if (!live.data.services.ok) throw new Error("Missing services");
    expect(initialOverviewServices(live.data.services.value.services, DEFAULT_GAME_CONFIG.targetServiceId).map((s) => s.id)).toEqual([DEFAULT_GAME_CONFIG.targetServiceId]);
    expect(stations).toHaveLength(37);
  });

  it("summarizes the hub result and retains every candidate in the landing event", () => {
    const move = lastMoveOf(turns[0]!.state, network)!;
    expect(landingText(move, network)).toBe("品川：7系統から抽選 → 広域直通快速 ／ 乗車方向は南・東方面のみ");
    expect(move.landing?.serviceCandidates).toEqual(["jr-yamanote", "capital-owner-a", "capital-rapid", "capital-branch", "capital-north", "capital-east", "capital-coast"]);
  });

  it("reveals the highlight only on the accepted completion, ignoring stale callbacks", () => {
    const session = startSession(LEGACY_CAPITAL_REGION_CONFIG, CAPITAL_GAME_SEED, network, 1);
    const rolled = reduceGameSession(session, { type: "roll", sessionId: 1, rngSeed: CAPITAL_GAME_SEED, turn: 0 }, LEGACY_CAPITAL_REGION_CONFIG, network);
    expect(displayedRide(rolled).serviceId).toBe("jr-yamanote");
    const stale = reduceGameSession(rolled, { type: "animation-finished", sessionId: 2, turn: 1 }, LEGACY_CAPITAL_REGION_CONFIG, network);
    expect(stale).toBe(rolled);
    const finished = reduceGameSession(rolled, { type: "animation-finished", sessionId: 1, turn: 1 }, LEGACY_CAPITAL_REGION_CONFIG, network);
    expect(displayedRide(finished).serviceId).toBe("capital-rapid");
    expect(finished.game).toBe(rolled.game);
  });
});

describe("composed hop pacing and progress", () => {
  it.each([1, 2])("turn %i is one hop, with no intermediate landing or progress", (index) => {
    const result = turns[index]!;
    const plan = buildMovePlan(result.events, network, geometry);
    expect(plan).toHaveLength(1);
    const path = plan[0]!;
    const duration = hopDurationMs(path, 450);
    expect(path.points).toHaveLength(5);
    expect(path.distanceKm).toBeGreaterThan(50);
    expect(duration).toBe(1200);
    const midway = frameAt(plan, duration / 2, 450);
    expect(midway).toMatchObject({ stepsCompleted: 0, done: false });
    expect(displayedProgress(result.state, network, { fromStationId: path.fromStationId, steps: plan, frame: midway }).stationId).toBe(path.fromStationId);
    expect(frameAt(plan, duration, 450)).toEqual({ stepsCompleted: 1, position: positionAlong(path, 1), done: true });
    expect(frameAt(plan, 0, 0).done).toBe(true);
    expect(result.events.filter((e) => e.type === "landing-resolved")).toHaveLength(1);
  });

  it("paces unequal hop lengths, clamps both bounds and applies the selected speed", () => {
    const path = buildMovePlan(turns[1]!.events, network, geometry)[0]!;
    const steps = [0, 1, 4, 100].map((distanceKm) => ({ ...path, distanceKm }));
    expect(steps.map((step) => hopDurationMs(step, 450))).toEqual([300, 450, 900, 1200]);
    expect(hopDurationMs(path, 300)).toBe(800);
    expect(hopDurationMs(path, 600)).toBe(1600);
    expect(hopDurationMs(path, 0)).toBe(0);
    expect(frameAt(steps, 750, 450).stepsCompleted).toBe(2);
    expect(frameAt(steps, 2850, 450).done).toBe(true);
    expect(hopDurationMs(path, 450, { ...HOP_TIMING, maxScale: 2 })).toBe(900);
  });
});
