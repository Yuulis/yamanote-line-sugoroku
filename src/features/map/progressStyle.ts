import type { ExpressionSpecification, FilterSpecification } from "maplibre-gl";
import { DEFAULT_GAME_CONFIG } from "../game/gameConfig";
import type { Position } from "../../types/data";
import { type GoalTrack, goalTrackFilter } from "./goalTrack";

function isCompleted(featureIds: readonly string[]): ExpressionSpecification {
  return ["in", ["get", "featureId"], ["literal", [...featureIds]]];
}

/** Filter matching segment features whose `segmentId` is in `segmentIds`. */
export function completedSegmentFilter(
  featureIds: readonly string[],
  track: GoalTrack = DEFAULT_GAME_CONFIG.targetServiceId,
): FilterSpecification {
  return ["all", goalTrackFilter(track), isCompleted(featureIds)] as unknown as FilterSpecification;
}

/** Filter matching segment features not yet completed. */
export function pendingSegmentFilter(
  featureIds: readonly string[],
  track: GoalTrack = DEFAULT_GAME_CONFIG.targetServiceId,
): FilterSpecification {
  return ["all", goalTrackFilter(track), ["!", isCompleted(featureIds)]] as unknown as FilterSpecification;
}

export interface CurrentPositionCollection {
  type: "FeatureCollection";
  features: {
    type: "Feature";
    properties: Record<string, never>;
    geometry: { type: "Point"; coordinates: Position };
  }[];
}

/** A single-point collection for the player marker (empty when unknown). */
export function currentPositionCollection(position: Position | null): CurrentPositionCollection {
  const features = position
    ? [
        {
          type: "Feature" as const,
          properties: {},
          geometry: { type: "Point" as const, coordinates: position },
        },
      ]
    : [];
  return { type: "FeatureCollection", features };
}
