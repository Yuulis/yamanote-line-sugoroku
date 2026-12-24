import { Marker, type Map as MapLibreMap } from "maplibre-gl";
import type { Position } from "../../types/data";
import { targetTrackFilter } from "./lineVisibility";
import { SOURCE_IDS } from "./mapConfig";

/** Title-screen drawing over the live map: the target line as a thick loop and the start station's pin. */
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
const WASH_COLOR = "#faf7ef";
const WASH_OPACITY = 0.3;
const LOOP_LIGHT_COLOR = "#ffffff";

export interface TitleLoopInput {
  readonly targetServiceId: string;
  readonly color: string;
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
      filter: targetTrackFilter(null, input.targetServiceId),
      layout: { "line-cap": "round", "line-join": "round" },
    } as const;
    map.addLayer({
      ...track,
      id: TITLE_LOOP_LAYER_IDS.casing,
      paint: { "line-color": LOOP_LIGHT_COLOR, "line-width": REGULAR_SIZE.casing },
    });
    map.addLayer({
      ...track,
      id: TITLE_LOOP_LAYER_IDS.line,
      paint: { "line-color": input.color, "line-width": REGULAR_SIZE.line },
    });
    map.addLayer({
      id: TITLE_LOOP_LAYER_IDS.stations,
      type: "circle",
      source: SOURCE_IDS.titleLoopStations,
      paint: { "circle-color": LOOP_LIGHT_COLOR, "circle-radius": REGULAR_SIZE.station },
    });
  }
  const pin = input.pin
    ? new Marker({ element: createPinElement(input.pin.name) }).setLngLat(input.pin.position).addTo(map)
    : null;

  return {
    setCompact(compact) {
      if (!map.getLayer(TITLE_LOOP_LAYER_IDS.line)) return;
      const size = compact ? COMPACT_SIZE : REGULAR_SIZE;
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
