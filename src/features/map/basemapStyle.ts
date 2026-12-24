import type { LayerSpecification, Map as MapLibreMap } from "maplibre-gl";

/**
 * Colours of the background map under the railway lines. Every value stays close to the paper background, so the
 * only saturated colours on the map are the service lines and the marker.
 */
export const BASEMAP_COLORS = {
  road: "#ffffff",
  roadCasing: "#ddd9d3",
  motorway: "#f3efe8",
  motorwayCasing: "#cfcac3",
  minorRoadCasing: "#e4e1dc",
  /** The basemap's own tracks: the app draws the lines of the game over them. */
  rail: "#d5d2cd",
  green: "#e7ecdf",
  water: "#d2dde8",
  land: "#f4f1ea",
  building: "#ebe7e1",
  placeName: "#6b6862",
} as const;

/** The local name: Japanese in Japan. The style's own labels add a romanised line above it. */
const JAPANESE_NAME = ["coalesce", ["get", "name:ja"], ["get", "name"]];
/** Shops, stops, road names and numbers, airports: none of them helps a player find a station. */
const HIDDEN_LABEL_SOURCE_LAYERS: ReadonlySet<string> = new Set(["poi", "transportation", "transportation_name", "aerodrome_label"]);
/** Blocks and villages crowd the station names; cities, wards and towns stay. */
const HIDDEN_PLACE_LAYER_IDS: ReadonlySet<string> = new Set(["label_other", "label_village"]);
/** Garden ponds and moats. Bays and the sea keep their names. */
const NOT_A_LAKE = ["!=", ["get", "class"], "lake"];

export type BasemapStylePatch =
  | { readonly kind: "paint" | "layout"; readonly layerId: string; readonly property: string; readonly value: unknown }
  | { readonly kind: "filter"; readonly layerId: string; readonly value: unknown };

type StyleMap = Pick<MapLibreMap, "getStyle" | "setPaintProperty" | "setLayoutProperty" | "setFilter">;

function roadColor(layerId: string): string | null {
  if (/rail/.test(layerId)) return BASEMAP_COLORS.rail;
  const casing = /casing/.test(layerId);
  if (/motorway/.test(layerId)) return casing ? BASEMAP_COLORS.motorwayCasing : BASEMAP_COLORS.motorway;
  if (/trunk|primary|secondary|tertiary|link/.test(layerId)) return casing ? BASEMAP_COLORS.roadCasing : BASEMAP_COLORS.road;
  return casing ? BASEMAP_COLORS.minorRoadCasing : null;
}

function landColor(sourceLayer: string, layerId: string): string | null {
  switch (sourceLayer) {
    case "water":
    case "waterway":
      return BASEMAP_COLORS.water;
    case "park":
      return BASEMAP_COLORS.green;
    case "landcover":
      return /wood|grass/.test(layerId) ? BASEMAP_COLORS.green : null;
    case "landuse":
      if (/residential/.test(layerId)) return null;
      return /cemetery|pitch|track/.test(layerId) ? BASEMAP_COLORS.green : BASEMAP_COLORS.land;
    case "building":
      return BASEMAP_COLORS.building;
    default:
      return null;
  }
}

function labelPatches(layer: Extract<LayerSpecification, { type: "symbol" }>, sourceLayer: string): readonly BasemapStylePatch[] {
  const layerId = layer.id;
  if (HIDDEN_LABEL_SOURCE_LAYERS.has(sourceLayer) || HIDDEN_PLACE_LAYER_IDS.has(layerId)) {
    return [{ kind: "layout", layerId, property: "visibility", value: "none" }];
  }
  if (layer.layout?.["text-field"] === undefined) return [];
  const patches: BasemapStylePatch[] = [{ kind: "layout", layerId, property: "text-field", value: JAPANESE_NAME }];
  if (sourceLayer === "place") patches.push({ kind: "paint", layerId, property: "text-color", value: BASEMAP_COLORS.placeName });
  if (sourceLayer === "water_name") {
    patches.push({ kind: "filter", layerId, value: layer.filter ? ["all", layer.filter, NOT_A_LAKE] : NOT_A_LAKE });
  }
  return patches;
}

/** Quiet colours and Japanese names for the layers of one freshly loaded OpenMapTiles style; others are left alone. */
export function buildQuietBasemapPatches(layers: readonly LayerSpecification[]): readonly BasemapStylePatch[] {
  return layers.flatMap((layer): readonly BasemapStylePatch[] => {
    const sourceLayer = "source-layer" in layer ? layer["source-layer"] : undefined;
    if (sourceLayer === undefined) return [];
    if (layer.type === "symbol") return labelPatches(layer, sourceLayer);
    if (layer.type !== "line" && layer.type !== "fill" && layer.type !== "fill-extrusion") return [];
    // A pattern replaces the fill colour, so there is nothing to mute.
    if (layer.type === "fill" && layer.paint?.["fill-pattern"] !== undefined) return [];

    const color = sourceLayer === "transportation" ? roadColor(layer.id) : landColor(sourceLayer, layer.id);
    if (color === null) return [];
    const patches: BasemapStylePatch[] = [{ kind: "paint", layerId: layer.id, property: `${layer.type}-color`, value: color }];
    if (sourceLayer === "park" && layer.type === "fill") {
      patches.push({ kind: "paint", layerId: layer.id, property: "fill-outline-color", value: color });
    }
    return patches;
  });
}

/** Call on "style.load", before the app adds its own layers and before the first tile is parsed. */
export function applyQuietBasemap(map: StyleMap): void {
  for (const patch of buildQuietBasemapPatches(map.getStyle().layers)) {
    if (patch.kind === "filter") map.setFilter(patch.layerId, patch.value as never);
    else if (patch.kind === "layout") map.setLayoutProperty(patch.layerId, patch.property as never, patch.value as never);
    else map.setPaintProperty(patch.layerId, patch.property as never, patch.value as never);
  }
}
