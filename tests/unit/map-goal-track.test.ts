// The map's progress lines for the lap and for an operator's lines (Issue #239).
import type { Map as MapLibreMap } from "maplibre-gl";
import { describe, expect, it } from "vitest";
import { EDITIONS } from "../../src/features/editions/registry";
import { backgroundServiceFilter, targetTrackFilter } from "../../src/features/map/lineVisibility";
import { LAYER_IDS, SOURCE_IDS } from "../../src/features/map/mapConfig";
import { completedSegmentFilter, pendingSegmentFilter } from "../../src/features/map/progressStyle";
import { addRailwayLayers, changeGoalTrack } from "../../src/features/map/railwayLayers";
import { loadBundle } from "../e2e/fixtures/bundle";

const { data } = await loadBundle("real");
if (!data.stations.ok || !data.services.ok || !data.geometry.ok) throw new Error("data failed to load");
const input = {
  stations: data.stations.value, services: data.services.value.services,
  lines: data.services.value.lines, geometry: data.geometry.value,
};
const LOOP = EDITIONS[0].config.targetServiceId;
const SOTETSU = EDITIONS[0].goals!.find(({ id }) => id === "sotetsu")!.config.coverServiceIds!;
const GOAL_LAYERS = [LAYER_IDS.segmentsPendingCasing, LAYER_IDS.segmentsPending, LAYER_IDS.segmentsCompleted, LAYER_IDS.segmentsFlash];

interface Layer { id: string; source?: string; filter?: unknown; paint?: Record<string, unknown> }

/** The parts of a MapLibre map the layer code uses. */
function fakeMap() {
  const layers: Layer[] = [];
  const sources = new Map<string, { data: unknown; setData: (next: unknown) => void }>();
  const map = {
    addSource: (id: string, spec: { data: unknown }) => {
      const source = { data: spec.data, setData: (next: unknown) => { source.data = next; } };
      sources.set(id, source);
    },
    getSource: (id: string) => sources.get(id),
    addLayer: (layer: Layer, beforeId?: string) => {
      const index = layers.findIndex(({ id }) => id === beforeId);
      layers.splice(index < 0 ? layers.length : index, 0, layer);
    },
    getLayer: (id: string) => layers.find((layer) => layer.id === id),
    removeLayer: (id: string) => { layers.splice(layers.findIndex((layer) => layer.id === id), 1); },
    setFilter: (id: string, filter: unknown) => { layers.find((layer) => layer.id === id)!.filter = filter; },
    setPaintProperty: () => undefined,
    getStyle: () => ({ layers }),
  };
  return { map: map as unknown as MapLibreMap, layers, sources };
}

function keyStations(layers: readonly Layer[]): string[] {
  const [, , [, ids]] = layers.find(({ id }) => id === LAYER_IDS.stationCircles)!.filter as [string, unknown, [string, string[]]];
  return ids;
}

const part = (filter: unknown, index: number): unknown => (filter as unknown[])[index];

describe("goal track filters", () => {
  it("keeps the lap out of the ordinary lines and gives it the base track", () => {
    expect(backgroundServiceFilter(null, LOOP)).toEqual(["!=", ["get", "serviceId"], LOOP]);
    expect(targetTrackFilter(null, LOOP)).toEqual(["==", ["get", "serviceId"], LOOP]);
    expect(completedSegmentFilter(["a"], LOOP)).toEqual(
      ["all", ["==", ["get", "serviceId"], LOOP], part(completedSegmentFilter(["a"], SOTETSU), 2)]);
  });

  it("draws an operator's lines with the ordinary ones and only their sections as progress", () => {
    const lines = ["in", ["get", "serviceId"], ["literal", [...SOTETSU]]];
    expect(JSON.stringify(backgroundServiceFilter(["x"], SOTETSU))).not.toContain("serviceId");
    expect(targetTrackFilter(null, SOTETSU)).toEqual(["in", ["get", "serviceId"], ["literal", []]]);
    expect(part(completedSegmentFilter([], SOTETSU), 1)).toEqual(lines);
    expect(part(pendingSegmentFilter([], SOTETSU), 1)).toEqual(lines);
  });
});

describe("changeGoalTrack", () => {
  it("leaves the map as if it had been built for the new goal, both ways", () => {
    const built = { loop: fakeMap(), sotetsu: fakeMap() };
    addRailwayLayers(built.loop.map, { ...input, goalTrack: LOOP });
    addRailwayLayers(built.sotetsu.map, { ...input, goalTrack: SOTETSU });
    const changed = fakeMap();
    addRailwayLayers(changed.map, { ...input, goalTrack: LOOP });
    for (const [goalTrack, expected] of [[SOTETSU, built.sotetsu], [LOOP, built.loop]] as const) {
      changeGoalTrack(changed.map, { ...input, goalTrack });
      expect(changed.layers.map(({ id }) => id)).toEqual(expected.layers.map(({ id }) => id));
      const goalLayers = (layers: readonly Layer[]) => layers.filter(({ id }) => (GOAL_LAYERS as readonly string[]).includes(id));
      expect(goalLayers(changed.layers)).toEqual(goalLayers(expected.layers));
      expect(keyStations(changed.layers)).toEqual(keyStations(expected.layers));
      expect(changed.sources.get(SOURCE_IDS.stations)!.data).toEqual(expected.sources.get(SOURCE_IDS.stations)!.data);
    }
  });

  it("marks only transfer stations at every zoom and draws the operator's lines where the network has them", () => {
    const { map, layers } = fakeMap();
    addRailwayLayers(map, { ...input, goalTrack: SOTETSU });
    expect(keyStations(layers)).toContain("yokohama");
    expect(keyStations(layers)).not.toContain("sotetsu-yumegaoka");
    expect(layers.filter(({ id }) => (GOAL_LAYERS as readonly string[]).includes(id)).map(({ source }) => source))
      .toEqual(GOAL_LAYERS.map(() => SOURCE_IDS.corridorSegments));
  });

  it("does nothing on a map without the railway", () => {
    const { map, layers } = fakeMap();
    expect(() => changeGoalTrack(map, { ...input, goalTrack: SOTETSU })).not.toThrow();
    expect(layers).toEqual([]);
  });
});
