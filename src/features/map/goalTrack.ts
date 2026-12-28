import type { FilterSpecification } from "maplibre-gl";

/**
 * The lines whose progress the map draws: the loop by its service id, or every service of an operator. The loop has
 * its own look; an operator's lines keep their colours and their places beside the lines they share a track with.
 */
export type GoalTrack = string | readonly string[];

export function goalTrackServiceIds(track: GoalTrack): readonly string[] {
  return typeof track === "string" ? [track] : track;
}

/** An operator's lines, as opposed to the single loop. */
export function isLineSet(track: GoalTrack): track is readonly string[] {
  return typeof track !== "string";
}

/** Segment features of the goal's lines. */
export function goalTrackFilter(track: GoalTrack): FilterSpecification {
  return isLineSet(track)
    ? ["in", ["get", "serviceId"], ["literal", [...track]]]
    : ["==", ["get", "serviceId"], track];
}
