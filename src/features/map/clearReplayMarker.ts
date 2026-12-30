import { Marker } from "maplibre-gl";
import type { Map as MapLibreMap } from "maplibre-gl";
import type { Position } from "../../types/data";
import type { ClearReplayPhase } from "../game/clearReplayStore";
import type { RailwayMapMode } from "./RailwayMap";
import {
  CURRENT_POSITION_COLOR,
  CURRENT_POSITION_RADIUS,
  CURRENT_POSITION_STROKE_COLOR,
  CURRENT_POSITION_STROKE_WIDTH,
} from "./mapConfig";

const REPLAY_MARKER_SIZE = 2 * (CURRENT_POSITION_RADIUS + CURRENT_POSITION_STROKE_WIDTH);

/**
 * Keep the gameplay position hidden only while the clear route is moving or paused mid-replay; the replay draws
 * its own marker at the tip of the route then (createReplayMarker).
 */
export function shouldShowGameplayPosition(mode: RailwayMapMode, phase: ClearReplayPhase): boolean {
  return mode !== "clear" || (phase !== "playing" && phase !== "paused");
}

export interface ReplayMarkerController {
  /** Move the marker to `position`, or hide it with null. */
  update(position: Position | null): void;
  remove(): void;
}

function createPositionElement(className: string): HTMLElement {
  const element = document.createElement("div");
  element.className = className;
  element.setAttribute("aria-hidden", "true");
  element.setAttribute(`data-${className}`, "");
  Object.assign(element.style, {
    width: `${REPLAY_MARKER_SIZE}px`,
    height: `${REPLAY_MARKER_SIZE}px`,
    boxSizing: "border-box",
    borderRadius: "50%",
    background: CURRENT_POSITION_COLOR,
    border: `${CURRENT_POSITION_STROKE_WIDTH}px solid ${CURRENT_POSITION_STROKE_COLOR}`,
    pointerEvents: "none",
    visibility: "hidden",
  });
  return element;
}

/**
 * The replay's red marker, drawn like the gameplay position. It is a DOM marker rather than a GeoJSON circle: a
 * GeoJSON update reaches the screen a few frames after the camera has moved, so a followed circle would wobble
 * around the centre, while a DOM marker is placed in the same frame as the camera.
 */
export function createReplayMarker(map: MapLibreMap): ReplayMarkerController {
  return createPositionMarker(map, "clear-replay-marker");
}

/** The current position as an element, which can lie above other elements on the map; a circle layer cannot. */
export function createPositionMarker(map: MapLibreMap, className: string): ReplayMarkerController {
  const element = createPositionElement(className);
  const marker = new Marker({ element, anchor: "center" }).setLngLat(map.getCenter()).addTo(map);
  return {
    update(position) {
      if (position) marker.setLngLat(position);
      element.style.visibility = position ? "visible" : "hidden";
    },
    remove() {
      marker.remove();
    },
  };
}
