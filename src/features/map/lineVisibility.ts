import type { FilterSpecification, Map as MapLibreMap } from "maplibre-gl";
import { type GoalTrack, goalTrackFilter, isLineSet } from "./goalTrack";
import type { MapPresentationIndex } from "./mapPresentation";
import { LAYER_IDS } from "./mapConfig";
import { visiblePrimitiveFeatureIds } from "./mapPresentation";

/** Filter a background line layer by primitive feature ids, or clear it for all lines. */
export function primitiveFeatureFilter(
  featureIds: readonly string[] | null,
): FilterSpecification | null {
  if (featureIds === null) return null;
  return ["in", ["get", "featureId"], ["literal", [...featureIds]]];
}

function combined(filters: readonly (FilterSpecification | null)[]): FilterSpecification {
  const applied = filters.filter((filter) => filter !== null);
  return applied.length === 1 ? applied[0]! : ["all", ...applied] as unknown as FilterSpecification;
}

/**
 * Keep the loop out of the ordinary service overlay while applying visibility: the base track draws it. An
 * operator's lines stay in, as the track under their own progress lines.
 */
export function backgroundServiceFilter(
  featureIds: readonly string[] | null,
  track: GoalTrack,
): FilterSpecification {
  return combined([
    isLineSet(track) ? null : ["!=", ["get", "serviceId"], track],
    primitiveFeatureFilter(featureIds),
  ]);
}

/** Limit the base track to the loop's own features while applying visibility; an operator's goal has none. */
export function targetTrackFilter(
  featureIds: readonly string[] | null,
  track: GoalTrack,
): FilterSpecification {
  return combined([goalTrackFilter(isLineSet(track) ? [] : track), primitiveFeatureFilter(featureIds)]);
}

function setBackgroundFilters(
  map: MapLibreMap,
  featureIds: readonly string[] | null,
  track: GoalTrack,
): void {
  if (map.getLayer(LAYER_IDS.base)) {
    map.setFilter(LAYER_IDS.base, targetTrackFilter(featureIds, track));
  }
  if (map.getLayer(LAYER_IDS.services)) {
    map.setFilter(LAYER_IDS.services, backgroundServiceFilter(featureIds, track));
  }
}

/** Apply UI visibility only to the two background layers; progress/highlight layers remain independent. */
export function updateLineGroupVisibility(
  map: MapLibreMap,
  index: MapPresentationIndex,
  selectedGroupIds: ReadonlySet<string> | null,
  track: GoalTrack,
): void {
  setBackgroundFilters(map, visiblePrimitiveFeatureIds(index, selectedGroupIds), track);
}

/**
 * Show no line group at all: the same filters as a legend with every checkbox cleared, so the two background
 * layers draw nothing and only the basemap's own grey railways remain. Independent of the group index, so a
 * network without line groups is emptied too.
 */
export function hideAllLineGroups(map: MapLibreMap, track: GoalTrack): void {
  setBackgroundFilters(map, [], track);
}
