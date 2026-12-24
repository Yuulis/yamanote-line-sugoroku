import { validateStyleMin } from "@maplibre/maplibre-gl-style-spec";
import type { LayerSpecification } from "maplibre-gl";
import { describe, expect, it, vi } from "vitest";
import { applyQuietBasemap, BASEMAP_COLORS, buildQuietBasemapPatches } from "../../src/features/map/basemapStyle";

/** Layers with the ids, types and source layers of the OpenFreeMap Liberty style. */
function layer(id: string, type: string, sourceLayer: string | undefined, rest: Record<string, unknown> = {}): LayerSpecification {
  return {
    id, type, ...(sourceLayer ? { source: "openmaptiles", "source-layer": sourceLayer } : {}), ...rest,
  } as unknown as LayerSpecification;
}

const LATIN_AND_LOCAL = ["concat", ["get", "name:latin"], "\n", ["get", "name:nonlatin"]];
const label = (id: string, sourceLayer: string, rest: Record<string, unknown> = {}) =>
  layer(id, "symbol", sourceLayer, { layout: { "text-field": LATIN_AND_LOCAL }, ...rest });
const patchesFor = (...layers: LayerSpecification[]) =>
  buildQuietBasemapPatches(layers).map(({ layerId: _layerId, ...patch }) => patch);
const color = (target: LayerSpecification) =>
  patchesFor(target).map((patch) => patch.kind === "paint" ? patch.value : patch);

describe("quiet basemap", () => {
  it.each([
    ["road_trunk_primary", BASEMAP_COLORS.road],
    ["road_trunk_primary_casing", BASEMAP_COLORS.roadCasing],
    ["tunnel_secondary_tertiary", BASEMAP_COLORS.road],
    ["bridge_motorway", BASEMAP_COLORS.motorway],
    ["road_motorway_link_casing", BASEMAP_COLORS.motorwayCasing],
    ["road_minor_casing", BASEMAP_COLORS.minorRoadCasing],
    ["road_major_rail", BASEMAP_COLORS.rail],
  ])("mutes the road layer %s", (id, expected) => {
    expect(patchesFor(layer(id, "line", "transportation"))).toEqual([{ kind: "paint", property: "line-color", value: expected }]);
  });

  it("mutes greenery, water and buildings", () => {
    expect(color(layer("park", "fill", "park"))).toEqual([BASEMAP_COLORS.green, BASEMAP_COLORS.green]);
    expect(color(layer("landcover_wood", "fill", "landcover"))).toEqual([BASEMAP_COLORS.green]);
    expect(color(layer("landuse_cemetery", "fill", "landuse"))).toEqual([BASEMAP_COLORS.green]);
    expect(color(layer("landuse_hospital", "fill", "landuse"))).toEqual([BASEMAP_COLORS.land]);
    expect(color(layer("water", "fill", "water"))).toEqual([BASEMAP_COLORS.water]);
    expect(color(layer("waterway_river", "line", "waterway"))).toEqual([BASEMAP_COLORS.water]);
    expect(patchesFor(layer("building-3d", "fill-extrusion", "building")))
      .toEqual([{ kind: "paint", property: "fill-extrusion-color", value: BASEMAP_COLORS.building }]);
  });

  it("leaves neutral, patterned and foreign layers alone", () => {
    expect(patchesFor(
      layer("background", "background", undefined),
      layer("natural_earth", "raster", undefined),
      layer("landuse_residential", "fill", "landuse"),
      layer("landcover_wetland", "fill", "landcover", { paint: { "fill-pattern": "wetland_bg_11" } }),
      layer("road_minor", "line", "transportation"),
      layer("boundary_2", "line", "boundary"),
      layer("railway-stations-label", "symbol", undefined, { layout: { "text-field": ["get", "name"] } }),
    )).toEqual([]);
  });

  it("keeps cities, wards and towns in Japanese only", () => {
    for (const id of ["label_city", "label_town", "label_state"]) {
      expect(patchesFor(label(id, "place"))).toEqual([
        { kind: "layout", property: "text-field", value: ["coalesce", ["get", "name:ja"], ["get", "name"]] },
        { kind: "paint", property: "text-color", value: BASEMAP_COLORS.placeName },
      ]);
    }
  });

  it.each([
    ["label_other", "place"], ["label_village", "place"], ["poi_transit", "poi"], ["highway-name-major", "transportation_name"],
    ["highway-shield-non-us", "transportation_name"], ["road_one_way_arrow", "transportation"], ["airport", "aerodrome_label"],
  ])("hides the label layer %s", (id, sourceLayer) => {
    expect(patchesFor(label(id, sourceLayer))).toEqual([{ kind: "layout", property: "visibility", value: "none" }]);
  });

  it("names the sea but not garden ponds, on top of the layer's own filter", () => {
    const own = ["==", ["geometry-type"], "Point"];
    const filters = patchesFor(label("water_name_point_label", "water_name", { filter: own }), label("water_name_line_label", "water_name"))
      .filter((patch) => patch.kind === "filter").map((patch) => patch.value);
    expect(filters).toEqual([["all", own, ["!=", ["get", "class"], "lake"]], ["!=", ["get", "class"], "lake"]]);
  });

  it("applies every patch to the map and leaves a valid style", () => {
    const layers = [
      layer("road_motorway", "line", "transportation"), layer("park", "fill", "park"),
      label("label_city", "place"), label("poi_r1", "poi"),
      label("water_name_point_label", "water_name", { filter: ["==", ["geometry-type"], "Point"] }),
    ] as unknown as Array<{ id: string; paint?: Record<string, unknown>; layout?: Record<string, unknown>; filter?: unknown }>;
    const find = (id: string) => layers.find((entry) => entry.id === id)!;
    const setPaintProperty = vi.fn((id: string, key: string, value: unknown) => { find(id).paint = { ...find(id).paint, [key]: value }; });
    const map = {
      getStyle: () => ({ layers }),
      setPaintProperty,
      setLayoutProperty: (id: string, key: string, value: unknown) => { find(id).layout = { ...find(id).layout, [key]: value }; },
      setFilter: (id: string, value: unknown) => { find(id).filter = value; },
    };

    applyQuietBasemap(map as unknown as Parameters<typeof applyQuietBasemap>[0]);

    expect(setPaintProperty).toHaveBeenCalledWith("road_motorway", "line-color", BASEMAP_COLORS.motorway);
    expect(find("poi_r1").layout?.visibility).toBe("none");
    expect(validateStyleMin({
      version: 8,
      glyphs: "https://example.test/{fontstack}/{range}.pbf",
      sources: { openmaptiles: { type: "vector", url: "https://example.test/tiles.json" } },
      layers,
    } as unknown as Parameters<typeof validateStyleMin>[0])).toEqual([]);
  });
});
