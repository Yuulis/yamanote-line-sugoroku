import { type ExpressionSpecification, Marker, type Map as MapLibreMap } from "maplibre-gl";
import type { Position } from "../../types/data";
import { type GoalTrack, goalTrackFilter, isLineSet } from "./goalTrack";
import { SOURCE_IDS } from "./mapConfig";

/** Title-screen drawing over the live map: the goal's lines, thick, and the start station's pin. */
export const TITLE_LOOP_LAYER_IDS = {
  /** Cream wash that sets the network back behind the loop. */
  wash: "title-wash",
  casing: "title-loop-casing",
  line: "title-loop",
  stations: "title-loop-stations",
} as const;

interface TitleLoopSize {
  readonly casing: number;
  readonly line: number;
  readonly station: number;
}

const REGULAR_SIZE: TitleLoopSize = { casing: 24, line: 14, station: 4.8 };
const COMPACT_SIZE: TitleLoopSize = { casing: 14, line: 8, station: 2.7 };
/** An operator's lines cross and run side by side, so they stay thinner than the single loop. */
const LINE_SET_SIZE: TitleLoopSize = { casing: 10, line: 6, station: 2 };
const COMPACT_LINE_SET_SIZE: TitleLoopSize = { casing: 7, line: 4, station: 0 };
const WASH_COLOR = "#faf7ef";
const WASH_OPACITY = 0.3;
const LOOP_LIGHT_COLOR = "#ffffff";

export interface TitleLoopInput {
  readonly goalTrack: GoalTrack;
  readonly color: string | ExpressionSpecification;
  readonly stationPositions: readonly Position[];
  /** Null when the start station is unknown. */
  readonly pin: { readonly name: string; readonly position: Position } | null;
}

export interface TitleLoopController {
  setCompact(compact: boolean): void;
  remove(): void;
}

function createPinElement(name: string): HTMLElement {
  const element = document.createElement("div");
  element.className = "map-title-pin";
  element.setAttribute("aria-hidden", "true");
  const ring = document.createElement("span");
  ring.className = "map-title-pin__ring";
  const label = document.createElement("span");
  label.className = "map-title-pin__name";
  label.textContent = name;
  element.append(ring, label);
  return element;
}

/** Draw on top of every network layer. A replaced style drops the layers, so the caller mounts again after a reload. */
export function mountTitleLoop(map: MapLibreMap, input: TitleLoopInput): TitleLoopController {
  const drawsTrack = Boolean(map.getSource(SOURCE_IDS.segments));
  const [regular, small] = isLineSet(input.goalTrack) ? [LINE_SET_SIZE, COMPACT_LINE_SET_SIZE] : [REGULAR_SIZE, COMPACT_SIZE];
  if (drawsTrack) {
    map.addSource(SOURCE_IDS.titleLoopStations, {
      type: "geojson",
      data: {
        type: "FeatureCollection",
        features: input.stationPositions.map((coordinates) => ({
          type: "Feature", properties: {}, geometry: { type: "Point", coordinates },
        })),
      },
    });
    map.addLayer({
      id: TITLE_LOOP_LAYER_IDS.wash,
      type: "background",
      paint: { "background-color": WASH_COLOR, "background-opacity": WASH_OPACITY },
    });
    const track = {
      type: "line",
      source: SOURCE_IDS.segments,
      filter: goalTrackFilter(input.goalTrack),
      layout: { "line-cap": "round", "line-join": "round" },
    } as const;
    map.addLayer({
      ...track,
      id: TITLE_LOOP_LAYER_IDS.casing,
      paint: { "line-color": LOOP_LIGHT_COLOR, "line-width": regular.casing },
    });
    map.addLayer({
      ...track,
      id: TITLE_LOOP_LAYER_IDS.line,
      paint: { "line-color": input.color, "line-width": regular.line },
    });
    map.addLayer({
      id: TITLE_LOOP_LAYER_IDS.stations,
      type: "circle",
      source: SOURCE_IDS.titleLoopStations,
      paint: { "circle-color": LOOP_LIGHT_COLOR, "circle-radius": regular.station },
    });
  }
  const pinElement = input.pin && createPinElement(input.pin.name);
  // An operator's network can end at its start station, so the name goes toward the middle. The loop's place is in CSS.
  if (input.pin && isLineSet(input.goalTrack)) {
    const longitudes = input.stationPositions.map(([longitude]) => longitude);
    const middle = (Math.min(...longitudes) + Math.max(...longitudes)) / 2;
    pinElement?.classList.add(`map-title-pin--${input.pin.position[0] < middle ? "right" : "left"}`);
  }
  const pin = input.pin && pinElement
    ? new Marker({ element: pinElement }).setLngLat(input.pin.position).addTo(map)
    : null;

  return {
    setCompact(compact) {
      if (!map.getLayer(TITLE_LOOP_LAYER_IDS.line)) return;
      const size = compact ? small : regular;
      map.setPaintProperty(TITLE_LOOP_LAYER_IDS.casing, "line-width", size.casing);
      map.setPaintProperty(TITLE_LOOP_LAYER_IDS.line, "line-width", size.line);
      map.setPaintProperty(TITLE_LOOP_LAYER_IDS.stations, "circle-radius", size.station);
    },
    remove() {
      pin?.remove();
      for (const id of Object.values(TITLE_LOOP_LAYER_IDS)) if (map.getLayer(id)) map.removeLayer(id);
      if (map.getSource(SOURCE_IDS.titleLoopStations)) map.removeSource(SOURCE_IDS.titleLoopStations);
    },
  };
}
