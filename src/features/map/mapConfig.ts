// Single place to swap the background map provider (spec section 7).

export const MAP_STYLE_URL = "https://tiles.openfreemap.org/styles/liberty";

/** Roughly the centre of the Yamanote loop: [longitude, latitude]. */
export const MAP_CENTER: [number, number] = [139.733, 35.69];
export const MAP_ZOOM = 11.5;
/** Zoom bounds: both loops fit beside the title ticket on a 568px phone in landscape, and nothing zooms past useful detail. */
export const MAP_MIN_ZOOM = 3.5;
export const MAP_MAX_ZOOM = 17;
/** Must match the phone breakpoint in styles.css. */
export const PHONE_MEDIA_QUERY = "(max-width: 600px)";
/** Phone panel and controls; width-only consumers keep PHONE_MEDIA_QUERY. */
export const PHONE_PORTRAIT_MEDIA_QUERY = "(max-width: 600px) and (orientation: portrait), (max-width: 600px) and (height > 500px)";
/** Every short landscape layout with a side panel. */
export const SHORT_SIDE_PANEL_MEDIA_QUERY = "(min-width: 601px) and (max-height: 500px), (max-width: 600px) and (max-height: 500px) and (orientation: landscape)";
/** The compact game panel: phones and every short landscape layout. Must match the compact block in styles.css. */
export const COMPACT_HUD_MEDIA_QUERY = "(max-width: 600px), (max-height: 500px)";

export const SIDE_PANEL_GUTTER_PX = 8;
/** Zoom and overview buttons on the right edge. */
export const SIDE_PANEL_RIGHT_CLEARANCE_PX = 84;

/** True on a phone-width viewport; false when there is no window to measure. */
export function isPhoneWidth(): boolean {
  return typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia(PHONE_MEDIA_QUERY).matches;
}

/** Camera glide when following the marker outside an animation. */
export const FOLLOW_EASE_MS = 500;

/** Background map credits for the title screen (the map also shows its own). */
export const MAP_CREDITS = [
  { label: "OpenFreeMap", url: "https://openfreemap.org/" },
  { label: "© OpenMapTiles", url: "https://www.openmaptiles.org/" },
  { label: "© OpenStreetMap contributors", url: "https://www.openstreetmap.org/copyright" },
] as const;

export const SOURCE_IDS = {
  segments: "railway-segments",
  corridorSegments: "railway-corridor-segments",
  stations: "railway-stations",
  currentPosition: "game-current-position",
  titleLoopStations: "title-loop-stations",
  clearRoute: "clear-traveled-route",
} as const;

/** Every source the app adds itself; anything else belongs to the basemap. */
const RAILWAY_SOURCE_IDS: ReadonlySet<string> = new Set(Object.values(SOURCE_IDS));

/**
 * Whether a map "error" event means the basemap failed. Errors from the
 * app's own railway sources are not: those are added on "style.load", before
 * the basemap tiles finish, and must not be reported as a failed map.
 */
export function isBasemapError(event: object): boolean {
  // MapLibre adds sourceId to source errors but does not type it on ErrorEvent.
  const sourceId = (event as { sourceId?: unknown }).sourceId;
  return typeof sourceId !== "string" || !RAILWAY_SOURCE_IDS.has(sourceId);
}

/**
 * Whether a map "sourcedata" event reports a basemap tile that loaded. MapLibre
 * fires it with a tile only on success; an errored tile fires "error" instead,
 * yet still counts as loaded for "load" and isSourceLoaded.
 */
export function isLoadedBasemapTile(event: object): boolean {
  const { sourceId, tile } = event as { sourceId?: unknown; tile?: { state?: unknown } };
  return typeof sourceId === "string" && !RAILWAY_SOURCE_IDS.has(sourceId) && tile?.state === "loaded";
}

export const LAYER_IDS = {
  services: "railway-services",
  base: "railway-base",
  /** Landing services while the lottery result is being revealed. */
  lotteryCandidates: "railway-lottery-candidates",
  currentService: "railway-current-service",
  /** White dashed casing beneath the not-yet-traversed target segments. */
  segmentsPendingCasing: "railway-segments-pending-casing",
  /** Not yet traversed: magenta dashed line. */
  segmentsPending: "railway-segments-pending",
  /** Traversed: solid line in the service colour. */
  segmentsCompleted: "railway-segments-completed",
  /** Arrival flash over the turn's newly completed target segments; empty and transparent otherwise. */
  segmentsFlash: "railway-segments-flash",
  /** Transfer and target-line stations: marked at every zoom. */
  stationCircles: "railway-stations-circle",
  /** Every other station: marked from ORDINARY_STATION_MIN_ZOOM up. */
  stationCirclesOrdinary: "railway-stations-circle-ordinary",
  /** Ring around the goal station once the goal guidance is public; empty filter otherwise. */
  goalStation: "railway-goal-station",
  /** Transfer and target-line station names, from LABEL_MIN_ZOOM up. */
  stationLabels: "railway-stations-label",
  /** Every other station name, from LABEL_ORDINARY_MIN_ZOOM up. */
  stationLabelsOrdinary: "railway-stations-label-ordinary",
  currentPosition: "game-current-position-circle",
} as const;

export const FALLBACK_LINE_COLOR = "#80c241";
export const SEGMENT_LINE_WIDTH = 5;
/** Pixel distance between shared-track service slots at z13. */
export const CORRIDOR_SLOT_SPACING_PX = 6;
/** Shared-track offsets stay at zero through z11, then reach full spacing at z13. */
export const CORRIDOR_OFFSET_ZOOM_STOPS: ZoomStops = [[11, 0], [13, 1]];
/** Other services remain visible beside the target's shared N02 track shape. */
export const OTHER_SERVICE_LINE_WIDTH = 3;
/**
 * Drawn once, over no base track: matches the former 0.65 line over a 0.5
 * base of the same colour within 14/255 per channel (C1 pixel comparison).
 */
export const OTHER_SERVICE_LINE_OPACITY = 0.75;
/** Focused gameplay background services, issue #72. */
export const FOCUS_OTHER_SERVICE_LINE_WIDTH = 2;
/** Opacity for focused gameplay background services, issue #72. */
export const FOCUS_OTHER_SERVICE_LINE_OPACITY = 0.40;
/** Lottery candidate lines are emphasised equally while the result is hidden. */
export const LOTTERY_CANDIDATE_LINE_WIDTH = 4;
export const LOTTERY_CANDIDATE_LINE_OPACITY = 0.85;
export const CURRENT_SERVICE_LINE_WIDTH = 7;
export const NETWORK_FIT_PADDING_DESKTOP = { top: 60, right: 70, bottom: 50, left: 356 };
export const NETWORK_FIT_PADDING_PHONE = { top: 100, right: 60, left: 20 };
export const NETWORK_FIT_PANEL_GAP = 16;
/** Arrival flash: a soft, wide glow over the completed line, pulsed once (never a strobe). */
export const SEGMENT_FLASH_COLOR = "#fff59d";
export const SEGMENT_FLASH_LINE_WIDTH = 11;
export const SEGMENT_FLASH_LINE_BLUR = 3;
/** Peak opacity of the single pulse, reached at the middle of the arrival. */
export const SEGMENT_FLASH_MAX_OPACITY = 0.85;
export const PENDING_SEGMENT_COLOR = "#c040cf";
export const PENDING_SEGMENT_WIDTH = 4;
/** Dash and gap lengths, in line widths. */
export const PENDING_SEGMENT_DASH: [number, number] = [2, 1.5];
export const PENDING_SEGMENT_CASING_COLOR = "#ffffff";
export const PENDING_SEGMENT_CASING_WIDTH = 8;
/** Match casing dash lengths to the core's pixel pattern. */
export const PENDING_SEGMENT_CASING_DASH: [number, number] = [
  PENDING_SEGMENT_DASH[0] * PENDING_SEGMENT_WIDTH / PENDING_SEGMENT_CASING_WIDTH,
  PENDING_SEGMENT_DASH[1] * PENDING_SEGMENT_WIDTH / PENDING_SEGMENT_CASING_WIDTH,
];
export const CURRENT_POSITION_RADIUS = 10;
export const CURRENT_POSITION_COLOR = "#e53935";
export const CURRENT_POSITION_STROKE_COLOR = "#ffffff";
export const CURRENT_POSITION_STROKE_WIDTH = 3;
/** A station served by at least this many services is a transfer station. */
export const TRANSFER_MIN_SERVICES = 2;
/** Below this zoom only transfer and target-line stations are marked, so the lines stay readable. */
export const ORDINARY_STATION_MIN_ZOOM = 10.5;
/** [zoom, value] stops, linearly interpolated; the first/last value holds beyond the ends. */
export type ZoomStops = readonly (readonly [number, number])[];
export const KEY_STATION_RADIUS_STOPS: ZoomStops = [[8, 2.5], [11, 4], [13, 5]];
export const KEY_STATION_STROKE_STOPS: ZoomStops = [[8, 1], [12, 2]];
export const ORDINARY_STATION_RADIUS_STOPS: ZoomStops = [[ORDINARY_STATION_MIN_ZOOM, 2.5], [13, 4], [14, 5]];
export const ORDINARY_STATION_STROKE_STOPS: ZoomStops = [[ORDINARY_STATION_MIN_ZOOM, 1], [13, 2]];
export const GOAL_STATION_RING_RADIUS_STOPS: ZoomStops = [[8, 7], [11, 9], [13, 12]];
export const GOAL_STATION_RING_COLOR = "#d4a017";
export const GOAL_STATION_RING_WIDTH = 5;
export const STATION_STROKE_COLOR = "#333333";
export const STATION_FILL_COLOR = "#ffffff";
export const LABEL_FONT = ["Noto Sans Regular"];
export const LABEL_SIZE = 12;
export const LABEL_OFFSET_EM = 1.1;
export const LABEL_HALO_COLOR = "#ffffff";
export const LABEL_HALO_WIDTH = 1.5;
export const LABEL_MIN_ZOOM = 11;
export const LABEL_ORDINARY_MIN_ZOOM = 13;
export const LINE_NAME_SEPARATOR = "、";
