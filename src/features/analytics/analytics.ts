import { ANIMATION_SPEEDS } from "../game/gameConfig";
import { LOOP_GOAL_ID } from "../editions/goalIds";
import { LINE_GOALS } from "../editions/lineGoals";
import { OPERATOR_GOALS } from "../editions/operatorGoals";
import { PRESENTATION_LEVELS } from "../game/gameSettings";
import { COMPACT_HUD_MEDIA_QUERY } from "../map/mapConfig";
import type { RoomFailure } from "../multiplayer/roomServer";
import { COVERAGE_PROGRESS_THRESHOLDS, SEGMENT_PROGRESS_THRESHOLDS, TURN_PROGRESS_THRESHOLDS } from "./gameAnalytics";

export const ANALYTICS_OPT_OUT_KEY = "yamanote-line-sugoroku:analytics-opt-out";
const GA_SCRIPT_BASE_URL = "https://www.googletagmanager.com/gtag/js?id=";
const MEASUREMENT_ID_PATTERN = /^G-[A-Z0-9]{4,}$/;
const MAX_ERROR_NAME_LENGTH = 100;
const COUNT_KEYS: readonly string[] = ["turns", "moves", "transfers"];
const CLEAR_RANGE_KEYS: readonly string[] = ["turns_range", "moves_range", "transfers_range"];
const RANGE_KEYS: readonly string[] = [...CLEAR_RANGE_KEYS, "minutes_range"];
const RANGE_PATTERN = /^\d{4,}-\d{4,}$/;

/** `ROOM_ERRORS` in protocol.ts, which must not load for a lone player; a test compares the two. */
const JOIN_RESULTS = [
  "success", "unreachable", "bad-message", "version-mismatch", "room-not-found", "room-full", "already-started", "seat-lost",
  "invalid-name", "not-host", "stale-decision", "illegal-decision", "not-enough-players", "too-many-messages", "too-many-requests",
  "replaced", "room-closed", "unavailable", "suspended",
] as const satisfies readonly (RoomFailure | "success")[];

/** The events of a race have names of their own, so that the figures of lone players stay what they are. */
type EventName = "game_start" | "game_progress" | "game_clear" | "result_share"
  | "room_join" | "room_abandon" | "race_start" | "race_end" | "race_leave";
type EventParams = Record<string, string | number>;
type Gtag = (...args: unknown[]) => void;

interface AnalyticsConfig {
  measurementId?: string;
  production: boolean;
  /** App version, sent as `release` with every event: GA4 keeps `app_version` for mobile apps. */
  release: string;
  window: Window;
  document: Document;
  storage?: Pick<Storage, "getItem" | "setItem" | "removeItem">;
}

interface Analytics {
  initAnalytics: () => void;
  trackEvent: (name: EventName, params: EventParams) => void;
  trackException: (description: string, fatal: boolean) => void;
  isAnalyticsOptedOut: () => boolean;
  setAnalyticsOptOut: (optedOut: boolean) => void;
}

const EVENT_KEYS: Record<EventName, readonly string[]> = {
  game_start: ["mode", "goal", "speed", "follow", "presentation", "segments_bucket"],
  game_progress: ["goal", "milestone"],
  game_clear: ["goal", ...COUNT_KEYS, ...CLEAR_RANGE_KEYS],
  result_share: ["method", "outcome"],
  room_join: ["way", "join_result"],
  room_abandon: ["players"],
  race_start: ["players", "goal", "rematch"],
  race_end: ["players", "goal", "end", "turns_range", "minutes_range", "timeouts", "reconnects"],
  race_leave: ["players", "goal", "turns_range"],
};
const EVENT_VALUES: Record<string, readonly string[]> = {
  mode: ["new", "resume"],
  goal: [LOOP_GOAL_ID, ...[...LINE_GOALS, ...OPERATOR_GOALS].map(({ id }) => id)],
  speed: ANIMATION_SPEEDS.map((speed) => speed.id),
  follow: ["on", "off"],
  presentation: PRESENTATION_LEVELS.map((level) => level.id),
  segments_bucket: ["0", ...SEGMENT_PROGRESS_THRESHOLDS.map(String)],
  milestone: [
    ...TURN_PROGRESS_THRESHOLDS.map((threshold) => `turn_${threshold}`),
    ...SEGMENT_PROGRESS_THRESHOLDS.map((threshold) => `segments_${threshold}`),
    ...COVERAGE_PROGRESS_THRESHOLDS.map((threshold) => `coverage_${threshold}`),
  ],
  method: ["copy", "share", "x", "save"],
  outcome: ["success", "failed", "cancelled"],
  way: ["create", "code", "link"],
  join_result: JOIN_RESULTS,
  players: ["1", "2", "3", "4"],
  rematch: ["yes", "no"],
  end: ["cleared", "cleared_alone", "stopped"],
  timeouts: ["0", "1-2", "3-5", "6+"],
  reconnects: ["0", "1-2", "3-5", "6+"],
};

function safeParams(name: EventName, params: EventParams): EventParams | null {
  const allowed = EVENT_KEYS[name];
  const keys = Object.keys(params);
  if (keys.some((key) => !allowed.includes(key))) return null;
  for (const [key, value] of Object.entries(params)) {
    if (EVENT_VALUES[key] && (typeof value !== "string" || !EVENT_VALUES[key]!.includes(value))) return null;
    if (COUNT_KEYS.includes(key) && (typeof value !== "number" || !Number.isInteger(value) || value < 0)) return null;
    if (RANGE_KEYS.includes(key) && (typeof value !== "string" || !RANGE_PATTERN.test(value))) return null;
  }
  return { ...params };
}

/** The arrangement the app starts in; a small window on a PC counts as `phone` too. */
function startLayout(browserWindow: Window): "phone" | "tablet" | "desktop" {
  const matches = (query: string): boolean =>
    typeof browserWindow.matchMedia === "function" && browserWindow.matchMedia(query).matches;
  if (matches(COMPACT_HUD_MEDIA_QUERY)) return "phone";
  return matches("(pointer: coarse)") ? "tablet" : "desktop";
}

export function createAnalytics(config: AnalyticsConfig): Analytics {
  const { measurementId, production, release, window: browserWindow, document: browserDocument } = config;
  const storage = config.storage;
  const enabled = Boolean(production && measurementId && MEASUREMENT_ID_PATTERN.test(measurementId));
  let optedOut = false;
  let initialized = false;
  let gtag: Gtag | null = null;

  const readOptOut = (): boolean => {
    if (optedOut) return true;
    try {
      optedOut = storage?.getItem(ANALYTICS_OPT_OUT_KEY) === "true";
    } catch {
      // Storage failure allows analytics for this session unless opted out in memory.
    }
    return optedOut;
  };
  const setDisabledFlag = (disabled: boolean): void => {
    if (!measurementId) return;
    (browserWindow as Window & Record<string, unknown>)[`ga-disable-${measurementId}`] = disabled;
  };
  const invoke = (...args: unknown[]): void => {
    if (!enabled || readOptOut()) return;
    gtag?.(...args);
  };

  const initAnalytics = (): void => {
    if (!enabled || initialized) return;
    setDisabledFlag(readOptOut());
    if (readOptOut()) return;
    initialized = true;
    const existing = (browserWindow as Window & { dataLayer?: unknown[]; gtag?: Gtag }).gtag;
    // gtag.js only processes `arguments` objects queued on dataLayer; a
    // spread array is silently ignored, so keep the canonical snippet form.
    gtag = existing ?? function queueGtag() {
      const target = browserWindow as Window & { dataLayer?: unknown[] };
      target.dataLayer = target.dataLayer ?? [];
      // eslint-disable-next-line prefer-rest-params
      target.dataLayer.push(arguments);
    };
    (browserWindow as Window & { gtag?: Gtag }).gtag = gtag;
    gtag("js", new Date());
    gtag("config", measurementId, {
      // Age, gender and interests of people who allow it in their Google account.
      // Collected only while the GA4 property has Google signals on as well.
      allow_google_signals: true,
      allow_ad_personalization_signals: false,
      release,
      layout: startLayout(browserWindow),
      page_location: `${browserWindow.location.origin}${browserWindow.location.pathname}`,
    });
    const scriptUrl = `${GA_SCRIPT_BASE_URL}${measurementId}`;
    if (!browserDocument.querySelector(`script[src="${scriptUrl}"]`)) {
      const script = browserDocument.createElement("script");
      script.async = true;
      script.src = scriptUrl;
      script.onerror = () => undefined;
      browserDocument.head.append(script);
    }
    browserWindow.addEventListener("error", (event) => {
      const errorName = event.error instanceof Error ? event.error.name : "Error";
      trackException(errorName, false);
    });
    browserWindow.addEventListener("unhandledrejection", (event) => {
      const errorName = event.reason instanceof Error ? event.reason.name : "Error";
      trackException(errorName, false);
    });
  };

  const trackEvent = (name: EventName, params: EventParams): void => {
    const clean = safeParams(name, params);
    if (!clean) return;
    invoke("event", name, clean);
  };
  const trackException = (description: string, fatal: boolean): void => {
    if (!enabled || readOptOut()) return;
    const errorName = description.slice(0, MAX_ERROR_NAME_LENGTH) || "Error";
    invoke("event", "exception", { description: errorName, fatal });
  };
  const setAnalyticsOptOut = (next: boolean): void => {
    optedOut = next;
    setDisabledFlag(next);
    try {
      if (next) storage?.setItem(ANALYTICS_OPT_OUT_KEY, "true");
      else storage?.removeItem(ANALYTICS_OPT_OUT_KEY);
    } catch {
      // Keep this preference in memory for the current session.
    }
    if (!next) initAnalytics();
  };
  return { initAnalytics, trackEvent, trackException, isAnalyticsOptedOut: readOptOut, setAnalyticsOptOut };
}

function createBrowserAnalytics(): Analytics | null {
  if (typeof window === "undefined" || typeof document === "undefined") return null;
  let storage: Storage | undefined;
  try {
    storage = window.localStorage;
  } catch {
    storage = undefined;
  }
  return createAnalytics({
    measurementId: import.meta.env.VITE_GA_MEASUREMENT_ID,
    production: import.meta.env.PROD,
    release: __APP_VERSION__,
    window,
    document,
    storage,
  });
}

let browserAnalytics: Analytics | null | undefined;
function analytics(): Analytics | null {
  browserAnalytics ??= createBrowserAnalytics();
  return browserAnalytics;
}

export const initAnalytics = (): void => analytics()?.initAnalytics();
export const trackEvent = (name: EventName, params: EventParams): void => analytics()?.trackEvent(name, params);
export const trackException = (description: string, fatal: boolean): void => analytics()?.trackException(description, fatal);
export const isAnalyticsOptedOut = (): boolean => analytics()?.isAnalyticsOptedOut() ?? false;
export const setAnalyticsOptOut = (optedOut: boolean): void => analytics()?.setAnalyticsOptOut(optedOut);
