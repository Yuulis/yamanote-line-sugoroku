import type {
  ExpressionSpecification,
  GeoJSONSource,
  Map as MapLibreMap,
  SymbolLayerSpecification,
} from "maplibre-gl";
import type { Position, SegmentFeatureCollection } from "../../types/data";
import type { LineMetadata, ServicePattern, Station } from "../../types/network";
import type { PresentationResolver } from "../game/presentationResolver";
import { DEFAULT_GAME_CONFIG } from "../game/gameConfig";
import { buildLineColorExpression, buildTrackColorExpression } from "./lineColor";
import { type GoalTrack, isLineSet } from "./goalTrack";
import { backgroundServiceFilter, targetTrackFilter } from "./lineVisibility";
import {
  CORRIDOR_OFFSET_ZOOM_STOPS,
  CORRIDOR_SLOT_SPACING_PX,
  CURRENT_POSITION_COLOR,
  CURRENT_POSITION_RADIUS,
  CURRENT_POSITION_STROKE_COLOR,
  CURRENT_POSITION_STROKE_WIDTH,
  CURRENT_SERVICE_LINE_WIDTH,
  FOCUS_OTHER_SERVICE_LINE_OPACITY,
  FOCUS_OTHER_SERVICE_LINE_WIDTH,
  GOAL_STATION_RING_COLOR,
  GOAL_STATION_RING_RADIUS_STOPS,
  GOAL_STATION_RING_WIDTH,
  KEY_STATION_RADIUS_STOPS,
  KEY_STATION_STROKE_STOPS,
  LABEL_MIN_ZOOM,
  LABEL_ORDINARY_MIN_ZOOM,
  LABEL_FONT,
  LABEL_HALO_COLOR,
  LABEL_HALO_WIDTH,
  LABEL_OFFSET_EM,
  LABEL_SIZE,
  LAYER_IDS,
  LOTTERY_CANDIDATE_LINE_OPACITY,
  LOTTERY_CANDIDATE_LINE_WIDTH,
  ORDINARY_STATION_MIN_ZOOM,
  ORDINARY_STATION_RADIUS_STOPS,
  ORDINARY_STATION_STROKE_STOPS,
  OTHER_SERVICE_LINE_OPACITY,
  OTHER_SERVICE_LINE_WIDTH,
  PENDING_SEGMENT_CASING_COLOR,
  PENDING_SEGMENT_CASING_DASH,
  PENDING_SEGMENT_CASING_WIDTH,
  PENDING_SEGMENT_COLOR,
  PENDING_SEGMENT_DASH,
  PENDING_SEGMENT_WIDTH,
  SEGMENT_FLASH_COLOR,
  SEGMENT_FLASH_LINE_BLUR,
  SEGMENT_FLASH_LINE_WIDTH,
  SEGMENT_FLASH_MAX_OPACITY,
  SEGMENT_LINE_WIDTH,
  SOURCE_IDS,
  STATION_FILL_COLOR,
  STATION_STROKE_COLOR,
} from "./mapConfig";
import {
  completedSegmentFilter,
  currentPositionCollection,
  pendingSegmentFilter,
} from "./progressStyle";
import { buildStationCollection, type StationFeatureCollection } from "./stationCollection";
import { classifyStations, keyStationIds, zoomInterpolation } from "./stationMarkers";
import type { MapPresentationIndex } from "./mapPresentation";
import type { CorridorRenderCollection } from "./corridorOffsets";

const CORRIDOR_LINE_OFFSET: ExpressionSpecification = [
  "interpolate",
  ["linear"],
  ["zoom"],
  CORRIDOR_OFFSET_ZOOM_STOPS[0]![0],
  0,
  CORRIDOR_OFFSET_ZOOM_STOPS[CORRIDOR_OFFSET_ZOOM_STOPS.length - 1]![0],
  ["*", ["coalesce", ["get", "corridorSlot"], 0], CORRIDOR_SLOT_SPACING_PX],
];

/** Game progress drawn on the map. */
export interface MapProgress {
  completedFeatureIds: readonly string[];
  currentPosition: Position | null;
  highlightedServiceId?: string;
}

/**
 * One arrival's flash of newly completed target segments. `key` is the reveal key (one flash per arrival),
 * `featureIds` the geometry features of the segments the accepted record newly completed, and `durationMs` the
 * arrival duration captured with the roll.
 */
export interface SegmentFlashRequest {
  key: string;
  featureIds: readonly string[];
  durationMs: number;
}

export interface RailwayLayerInput {
  stations?: readonly Station[];
  services?: readonly ServicePattern[];
  geometry?: SegmentFeatureCollection;
  corridorGeometry?: CorridorRenderCollection | SegmentFeatureCollection | string;
  lines?: readonly LineMetadata[];
  /** The lines whose progress is drawn. */
  goalTrack?: GoalTrack;
  focusBackground?: boolean;
  presentation?: Pick<
    PresentationResolver,
    "stationName" | "serviceStationName" | "serviceName" | "lineGroupId" | "lineGroupColor"
  >;
  presentationIndex?: MapPresentationIndex;
}

/** Update the background service emphasis after the railway layer exists. */
export function setBackgroundFocus(map: MapLibreMap, focused: boolean): void {
  if (!map.getLayer(LAYER_IDS.services)) return;
  map.setPaintProperty(
    LAYER_IDS.services,
    "line-width",
    focused ? FOCUS_OTHER_SERVICE_LINE_WIDTH : OTHER_SERVICE_LINE_WIDTH,
  );
  map.setPaintProperty(
    LAYER_IDS.services,
    "line-opacity",
    focused ? FOCUS_OTHER_SERVICE_LINE_OPACITY : OTHER_SERVICE_LINE_OPACITY,
  );
}

/** Add whichever railway layers the available data allows. */
export function addRailwayLayers(
  map: MapLibreMap,
  {
    stations,
    services = [],
    lines = [],
    geometry,
    corridorGeometry,
    goalTrack = DEFAULT_GAME_CONFIG.targetServiceId,
    focusBackground = false,
    presentation,
    presentationIndex,
  }: RailwayLayerInput,
): void {
  if (geometry) {
    map.addSource(SOURCE_IDS.segments, { type: "geojson", data: geometry });
    const serviceSource = SOURCE_IDS.corridorSegments;
    map.addSource(SOURCE_IDS.corridorSegments, { type: "geojson", data: corridorGeometry ?? geometry });
    // Track under the target's dashed pending line; every other feature is
    // drawn by the service layer above, so drawing it here too is wasted work.
    map.addLayer({
      id: LAYER_IDS.base,
      type: "line",
      source: SOURCE_IDS.segments,
      filter: targetTrackFilter(null, goalTrack),
      layout: { "line-cap": "round", "line-join": "round" },
      paint: { "line-color": buildTrackColorExpression(lines, services, presentation), "line-width": 2, "line-opacity": 0.5 },
    });
    map.addLayer({
      id: LAYER_IDS.services,
      type: "line",
      source: serviceSource,
      filter: backgroundServiceFilter(null, goalTrack),
      layout: { "line-cap": "round", "line-join": "round" },
      paint: {
        "line-color": buildTrackColorExpression(lines, services, presentation),
        "line-width": focusBackground ? FOCUS_OTHER_SERVICE_LINE_WIDTH : OTHER_SERVICE_LINE_WIDTH,
        "line-opacity": focusBackground ? FOCUS_OTHER_SERVICE_LINE_OPACITY : OTHER_SERVICE_LINE_OPACITY,
        "line-offset": CORRIDOR_LINE_OFFSET,
      },
    });
    map.addLayer({
      id: LAYER_IDS.lotteryCandidates,
      type: "line",
      source: serviceSource,
      filter: ["in", ["get", "featureId"], ["literal", []]],
      layout: { "line-cap": "round", "line-join": "round" },
      paint: {
        "line-color": buildTrackColorExpression(lines, services, presentation),
        "line-width": LOTTERY_CANDIDATE_LINE_WIDTH,
        "line-opacity": LOTTERY_CANDIDATE_LINE_OPACITY,
        "line-offset": CORRIDOR_LINE_OFFSET,
      },
    });
    map.addLayer({
      id: LAYER_IDS.currentService,
      type: "line",
      source: serviceSource,
      filter: ["in", ["get", "featureId"], ["literal", []]],
      layout: { "line-cap": "round", "line-join": "round" },
      paint: {
        "line-color": "#80c241",
        "line-width": CURRENT_SERVICE_LINE_WIDTH,
        "line-offset": CORRIDOR_LINE_OFFSET,
      },
    });
    addGoalLayers(map, goalTrack, buildLineColorExpression(services, presentation));
  }
  if (stations) {
    const { collection, isKeyStation } = goalStations({ stations, services, presentation, presentationIndex, goalTrack });
    map.addSource(SOURCE_IDS.stations, { type: "geojson", data: collection });
    const isKeyLabel: ExpressionSpecification = ["==", ["get", "labelEligibleAt"], LABEL_MIN_ZOOM];
    // Ordinary stations first so the always-visible markers are drawn on top.
    map.addLayer({
      id: LAYER_IDS.stationCirclesOrdinary,
      type: "circle",
      source: SOURCE_IDS.stations,
      minzoom: ORDINARY_STATION_MIN_ZOOM,
      filter: ["!", isKeyStation],
      paint: {
        "circle-radius": zoomInterpolation(ORDINARY_STATION_RADIUS_STOPS),
        "circle-color": STATION_FILL_COLOR,
        "circle-stroke-color": STATION_STROKE_COLOR,
        "circle-stroke-width": zoomInterpolation(ORDINARY_STATION_STROKE_STOPS),
      },
    });
    map.addLayer({
      id: LAYER_IDS.stationCircles,
      type: "circle",
      source: SOURCE_IDS.stations,
      filter: isKeyStation,
      paint: {
        "circle-radius": zoomInterpolation(KEY_STATION_RADIUS_STOPS),
        "circle-color": STATION_FILL_COLOR,
        "circle-stroke-color": STATION_STROKE_COLOR,
        "circle-stroke-width": zoomInterpolation(KEY_STATION_STROKE_STOPS),
      },
    });
    // Goal ring above every station marker, below the names; starts empty until the guidance is public.
    map.addLayer({
      id: LAYER_IDS.goalStation,
      type: "circle",
      source: SOURCE_IDS.stations,
      filter: goalStationFilter(null),
      paint: {
        "circle-radius": zoomInterpolation(GOAL_STATION_RING_RADIUS_STOPS),
        "circle-color": GOAL_STATION_RING_COLOR,
        "circle-opacity": 0,
        "circle-stroke-color": GOAL_STATION_RING_COLOR,
        "circle-stroke-width": GOAL_STATION_RING_WIDTH,
      },
    });
    // Ordinary names below key ones, so key names are placed first; separate
    // layers (not a zero text-size) keep hidden names from being shaped at all.
    map.addLayer(stationLabelLayer(LAYER_IDS.stationLabelsOrdinary, LABEL_ORDINARY_MIN_ZOOM, ["!", isKeyLabel]));
    map.addLayer(stationLabelLayer(LAYER_IDS.stationLabels, LABEL_MIN_ZOOM, isKeyLabel));
  }
  map.addSource(SOURCE_IDS.currentPosition, {
    type: "geojson",
    data: currentPositionCollection(null),
  });
  map.addLayer({
    id: LAYER_IDS.currentPosition,
    type: "circle",
    source: SOURCE_IDS.currentPosition,
    paint: {
      "circle-radius": CURRENT_POSITION_RADIUS,
      "circle-color": CURRENT_POSITION_COLOR,
      "circle-stroke-color": CURRENT_POSITION_STROKE_COLOR,
      "circle-stroke-width": CURRENT_POSITION_STROKE_WIDTH,
    },
  });
}

/** Progress lines of the goal, bottom to top. */
const GOAL_LAYER_IDS = [
  LAYER_IDS.segmentsPendingCasing, LAYER_IDS.segmentsPending, LAYER_IDS.segmentsCompleted, LAYER_IDS.segmentsFlash,
] as const;

/** Two layers for the open sections, so progress is told by line style as well as colour (spec 6.3). */
function addGoalLayers(
  map: MapLibreMap, goalTrack: GoalTrack, lineColor: ExpressionSpecification, beforeId?: string,
): void {
  const ownColors = isLineSet(goalTrack);
  // The loop always has the middle slot of a shared track; an operator's lines are drawn where the network has them.
  const source = ownColors ? SOURCE_IDS.corridorSegments : SOURCE_IDS.segments;
  const place = ownColors ? { "line-offset": CORRIDOR_LINE_OFFSET } : {};
  const pending = { type: "line", source, filter: pendingSegmentFilter([], goalTrack),
    layout: { "line-cap": "butt", "line-join": "round" } } as const;
  // The completed and flash layers start empty.
  const completed = { type: "line", source, filter: completedSegmentFilter([], goalTrack),
    layout: { "line-cap": "round", "line-join": "round" } } as const;
  map.addLayer({
    ...pending,
    id: LAYER_IDS.segmentsPendingCasing,
    paint: {
      "line-color": PENDING_SEGMENT_CASING_COLOR,
      "line-width": PENDING_SEGMENT_CASING_WIDTH,
      "line-dasharray": PENDING_SEGMENT_CASING_DASH,
      ...place,
    },
  }, beforeId);
  map.addLayer({
    ...pending,
    id: LAYER_IDS.segmentsPending,
    paint: {
      "line-color": ownColors ? lineColor : PENDING_SEGMENT_COLOR,
      "line-width": PENDING_SEGMENT_WIDTH,
      "line-dasharray": PENDING_SEGMENT_DASH,
      ...place,
    },
  }, beforeId);
  map.addLayer({
    ...completed,
    id: LAYER_IDS.segmentsCompleted,
    paint: { "line-color": lineColor, "line-width": SEGMENT_LINE_WIDTH, ...place },
  }, beforeId);
  // Above the completed line, below the stations: transparent until an arrival flashes.
  map.addLayer({
    ...completed,
    id: LAYER_IDS.segmentsFlash,
    paint: {
      "line-color": SEGMENT_FLASH_COLOR,
      "line-width": SEGMENT_FLASH_LINE_WIDTH,
      "line-blur": SEGMENT_FLASH_LINE_BLUR,
      "line-opacity": 0,
      ...place,
    },
  }, beforeId);
}

type GoalStationInput = Pick<RailwayLayerInput, "services" | "presentation" | "presentationIndex">
  & { readonly stations: readonly Station[]; readonly goalTrack: GoalTrack };

function goalStations({ stations, services = [], presentation, presentationIndex, goalTrack }: GoalStationInput): {
  collection: StationFeatureCollection; isKeyStation: ExpressionSpecification;
} {
  const serviceIdsByStation = presentationIndex?.serviceIdsByStation;
  return {
    collection: buildStationCollection(stations, services, presentation, serviceIdsByStation, goalTrack),
    isKeyStation: ["in", ["get", "id"],
      ["literal", keyStationIds(classifyStations(stations, services, goalTrack, serviceIdsByStation))]],
  };
}

/** Draw another goal on the same map; progress and visibility filters are the caller's to apply again. */
export function changeGoalTrack(map: MapLibreMap, input: RailwayLayerInput & { readonly goalTrack: GoalTrack }): void {
  const { stations, services = [], presentation, goalTrack } = input;
  if (map.getLayer(LAYER_IDS.segmentsPending)) {
    for (const id of GOAL_LAYER_IDS) if (map.getLayer(id)) map.removeLayer(id);
    const beforeId = [LAYER_IDS.stationCirclesOrdinary, LAYER_IDS.currentPosition].find((id) => map.getLayer(id));
    addGoalLayers(map, goalTrack, buildLineColorExpression(services, presentation), beforeId);
  }
  const source = map.getSource<GeoJSONSource>(SOURCE_IDS.stations);
  if (!stations || !source) return;
  const { collection, isKeyStation } = goalStations({ ...input, stations });
  source.setData(collection);
  map.setFilter(LAYER_IDS.stationCirclesOrdinary, ["!", isKeyStation]);
  map.setFilter(LAYER_IDS.stationCircles, isKeyStation);
}

/** Matches exactly the goal station; an empty `in` filter matches nothing. */
function goalStationFilter(stationId: string | null): ExpressionSpecification {
  return stationId === null
    ? ["in", ["get", "id"], ["literal", []]]
    : ["==", ["get", "id"], stationId];
}

/** Collision-aware station names of one tier, shown from `minzoom` up. */
function stationLabelLayer(
  id: string,
  minzoom: number,
  filter: ExpressionSpecification,
): SymbolLayerSpecification {
  return {
    id,
    type: "symbol",
    source: SOURCE_IDS.stations,
    minzoom,
    filter,
    layout: {
      "text-field": ["get", "name"],
      "text-font": LABEL_FONT,
      "text-offset": [0, LABEL_OFFSET_EM],
      "text-anchor": "top",
      "text-size": LABEL_SIZE,
      "symbol-sort-key": ["get", "labelPriority"],
      "text-allow-overlap": false,
      "text-ignore-placement": false,
    },
    paint: {
      "text-color": STATION_STROKE_COLOR,
      "text-halo-color": LABEL_HALO_COLOR,
      "text-halo-width": LABEL_HALO_WIDTH,
    },
  };
}

/** Restyle segments as completed / pending; skips layers that failed to load. */
export function updateCompletedSegments(
  map: MapLibreMap,
  completedFeatureIds: readonly string[],
  goalTrack: GoalTrack = DEFAULT_GAME_CONFIG.targetServiceId,
): void {
  if (!map.getLayer(LAYER_IDS.segmentsCompleted)) return;
  map.setFilter(LAYER_IDS.segmentsCompleted, completedSegmentFilter(completedFeatureIds, goalTrack));
  const filter = pendingSegmentFilter(completedFeatureIds, goalTrack);
  map.setFilter(LAYER_IDS.segmentsPending, filter);
  if (map.getLayer(LAYER_IDS.segmentsPendingCasing)) map.setFilter(LAYER_IDS.segmentsPendingCasing, filter);
}

/** Move the player marker (called on every animation frame). */
export function updateCurrentPosition(map: MapLibreMap, position: Position | null): void {
  const source = map.getSource<GeoJSONSource>(SOURCE_IDS.currentPosition);
  source?.setData(currentPositionCollection(position));
}

/** Ring the goal station, or clear the ring with `null`; skipped while the layer is missing. */
export function updateGoalStation(map: MapLibreMap, stationId: string | null): void {
  if (!map.getLayer(LAYER_IDS.goalStation)) return;
  map.setFilter(LAYER_IDS.goalStation, goalStationFilter(stationId));
}

/** Highlight by referenced feature IDs, never by primitive owner. */
export function updateHighlightedService(map: MapLibreMap, featureIds: readonly string[], color: string): void {
  if (!map.getLayer(LAYER_IDS.currentService)) return;
  map.setFilter(LAYER_IDS.currentService, ["in", ["get", "featureId"], ["literal", [...featureIds]]]);
  map.setPaintProperty(LAYER_IDS.currentService, "line-color", color);
}

/** Emphasise the public lottery candidates; an empty list clears the overlay. */
export function updateLotteryCandidates(map: MapLibreMap, featureIds: readonly string[]): void {
  if (!map.getLayer(LAYER_IDS.lotteryCandidates)) return;
  map.setFilter(LAYER_IDS.lotteryCandidates, ["in", ["get", "featureId"], ["literal", [...featureIds]]]);
}

/**
 * Opacity of the arrival flash `elapsedMs` into a `durationMs` flash: one half-sine pulse, 0 at both ends and
 * outside them, peaking once at SEGMENT_FLASH_MAX_OPACITY in the middle. Never repeats, so it cannot strobe.
 */
export function segmentFlashOpacity(elapsedMs: number, durationMs: number): number {
  if (!(durationMs > 0) || !(elapsedMs > 0) || elapsedMs >= durationMs) return 0;
  return SEGMENT_FLASH_MAX_OPACITY * Math.sin((Math.PI * elapsedMs) / durationMs);
}

/** Point the flash layer at `featureIds` (target-scoped like the completed layer); skipped while it is missing. */
export function setSegmentFlashFeatures(
  map: MapLibreMap,
  featureIds: readonly string[],
  goalTrack: GoalTrack = DEFAULT_GAME_CONFIG.targetServiceId,
): void {
  if (!map.getLayer(LAYER_IDS.segmentsFlash)) return;
  map.setFilter(LAYER_IDS.segmentsFlash, completedSegmentFilter(featureIds, goalTrack));
}

/** Set the flash layer's opacity; skipped while it is missing (failed map, replaced style). */
export function setSegmentFlashOpacity(map: MapLibreMap, opacity: number): void {
  if (!map.getLayer(LAYER_IDS.segmentsFlash)) return;
  map.setPaintProperty(LAYER_IDS.segmentsFlash, "line-opacity", opacity);
}

/** Empty, transparent flash layer: its initial state, and the state after every flash. */
export function clearSegmentFlash(map: MapLibreMap, goalTrack: GoalTrack = DEFAULT_GAME_CONFIG.targetServiceId): void {
  setSegmentFlashOpacity(map, 0);
  setSegmentFlashFeatures(map, [], goalTrack);
}
