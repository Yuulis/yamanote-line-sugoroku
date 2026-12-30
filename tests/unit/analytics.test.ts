// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ANALYTICS_OPT_OUT_KEY, createAnalytics } from "../../src/features/analytics/analytics";

declare global {
  interface Window {
    dataLayer?: unknown[];
  }
}

function analytics(options: { measurementId?: string; production?: boolean; optedOut?: boolean } = {}) {
  const memory = new Map<string, string>();
  if (options.optedOut) memory.set(ANALYTICS_OPT_OUT_KEY, "true");
  const storage = {
    getItem: (key: string) => memory.get(key) ?? null,
    setItem: (key: string, value: string) => { memory.set(key, value); },
    removeItem: (key: string) => { memory.delete(key); },
  };
  return {
    instance: createAnalytics({
      measurementId: options.measurementId,
      production: options.production ?? true,
      release: "9.8.7",
      window,
      document,
      storage,
    }),
    memory,
  };
}

/** gtag.js commands as plain arrays; the queue itself must hold `arguments` objects. */
function queued(): unknown[][] {
  return (window.dataLayer ?? []).map((entry) => Array.from(entry as ArrayLike<unknown>));
}

beforeEach(() => {
  document.head.replaceChildren();
  delete (window as Window & { dataLayer?: unknown[] }).dataLayer;
  delete (window as Window & { gtag?: (...args: unknown[]) => void }).gtag;
});

afterEach(() => vi.unstubAllGlobals());

describe("analytics safeguards", () => {
  it("does not load or emit without a valid production measurement ID or when opted out", () => {
    for (const options of [
      { measurementId: undefined, production: true },
      { measurementId: "not-an-id", production: true },
      { measurementId: "G-ABCD1234", production: false },
      { measurementId: "G-ABCD1234", production: true, optedOut: true },
    ]) {
      const instance = analytics(options).instance;
      instance.initAnalytics();
      instance.trackEvent("game_start", { mode: "new" });
      expect(document.querySelectorAll("script[src*='googletagmanager']")).toHaveLength(0);
    }
  });

  it("injects one async script and configures privacy-safe page location", () => {
    const { instance } = analytics({ measurementId: "G-ABCD1234" });
    window.history.replaceState({}, "", "/play?secret=not-sent");
    instance.initAnalytics();
    instance.initAnalytics();
    expect(document.querySelectorAll("script[src='https://www.googletagmanager.com/gtag/js?id=G-ABCD1234']")).toHaveLength(1);
    expect(document.querySelector("script")?.async).toBe(true);
    // gtag.js ignores queued arrays; only `arguments` objects are processed.
    expect((window.dataLayer ?? []).every((entry) => Object.prototype.toString.call(entry) === "[object Arguments]")).toBe(true);
    expect(queued()).toContainEqual(["config", "G-ABCD1234", {
      allow_google_signals: true,
      allow_ad_personalization_signals: false,
      release: "9.8.7",
      layout: "desktop",
      page_location: `${window.location.origin}/play`,
    }]);
  });

  it.each([
    { layout: "phone", matching: ["(max-width: 600px), (max-height: 500px)", "(pointer: coarse)"] },
    { layout: "tablet", matching: ["(pointer: coarse)"] },
    { layout: "desktop", matching: [] },
  ])("names the $layout layout the app starts in", ({ layout, matching }) => {
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: matching.includes(query) }));
    analytics({ measurementId: "G-ABCD1234" }).instance.initAnalytics();
    expect(queued()).toContainEqual(["config", "G-ABCD1234", expect.objectContaining({ layout })]);
  });

  it("persists opt-out and only sends the allowed event keys and values", () => {
    const { instance, memory } = analytics({ measurementId: "G-ABCD1234" });
    instance.initAnalytics();
    instance.setAnalyticsOptOut(true);
    expect(instance.isAnalyticsOptedOut()).toBe(true);
    expect(memory.get(ANALYTICS_OPT_OUT_KEY)).toBe("true");
    instance.trackEvent("game_start", { mode: "new" });
    expect(queued()).not.toContainEqual(["event", "game_start", { mode: "new" }]);
    instance.setAnalyticsOptOut(false);
    expect(instance.isAnalyticsOptedOut()).toBe(false);
    instance.trackEvent("game_start", { mode: "resume", stationId: "secret" });
    expect(queued()).not.toContainEqual(expect.arrayContaining(["event", "game_start"]));
    instance.trackEvent("game_clear", { turns: 15, moves: 10, transfers: 2 });
    expect(queued()).toContainEqual(["event", "game_clear", { turns: 15, moves: 10, transfers: 2 }]);
    instance.trackEvent("game_clear", { turns: 16, turns_range: "0010-0019" });
    expect(queued()).toContainEqual(["event", "game_clear", { turns: 16, turns_range: "0010-0019" }]);
    instance.trackEvent("game_clear", { turns: 17, turns_range: "shimbashi" });
    expect(queued()).not.toContainEqual(["event", "game_clear", expect.objectContaining({ turns: 17 })]);
  });

  it("allows the image share and save methods for result_share and nothing else", () => {
    const { instance } = analytics({ measurementId: "G-ABCD1234" });
    instance.initAnalytics();
    for (const [method, outcome] of [["x", "success"], ["x", "failed"], ["x", "cancelled"], ["save", "success"], ["save", "failed"], ["copy", "success"], ["share", "cancelled"]]) {
      instance.trackEvent("result_share", { method: method!, outcome: outcome! });
      expect(queued()).toContainEqual(["event", "result_share", { method, outcome }]);
    }
  });

  it("queues game progress milestones and the extended game start snapshot", () => {
    const { instance } = analytics({ measurementId: "G-ABCD1234" });
    instance.initAnalytics();
    instance.trackEvent("game_progress", { milestone: "turn_10" });
    instance.trackEvent("game_progress", { goal: "tokyo-metro", milestone: "coverage_75" });
    instance.trackEvent("game_start", {
      mode: "resume",
      speed: "very-fast",
      follow: "off",
      presentation: "important",
      segments_bucket: "29",
    });

    expect(queued()).toContainEqual(["event", "game_progress", { milestone: "turn_10" }]);
    expect(queued()).toContainEqual(["event", "game_progress", { goal: "tokyo-metro", milestone: "coverage_75" }]);
    expect(queued()).toContainEqual(["event", "game_start", {
      mode: "resume",
      speed: "very-fast",
      follow: "off",
      presentation: "important",
      segments_bucket: "29",
    }]);
  });

  it("rejects raw progress numbers, unknown values, and extra keys", () => {
    const { instance } = analytics({ measurementId: "G-ABCD1234" });
    instance.initAnalytics();
    const before = queued().length;
    instance.trackEvent("game_progress", { milestone: 10 });
    instance.trackEvent("game_progress", { milestone: "turn_11" });
    instance.trackEvent("game_progress", { milestone: "segments_10", turn: 10 });
    instance.trackEvent("game_start", { mode: "resume", segments_bucket: 12 });
    instance.trackEvent("game_start", { mode: "resume", segments_bucket: "30" });
    instance.trackEvent("game_start", { mode: "new", seed: "secret" });

    expect(queued()).toHaveLength(before);
  });

  it("rejects unknown result_share values, the raw shared outcome, and any extra attribute", () => {
    const { instance } = analytics({ measurementId: "G-ABCD1234" });
    instance.initAnalytics();
    const before = queued().length;
    instance.trackEvent("result_share", { method: "twitter", outcome: "success" });
    instance.trackEvent("result_share", { method: "x", outcome: "shared" });
    instance.trackEvent("result_share", { method: "save", outcome: "success", text: "山手線すごろく" });
    instance.trackEvent("result_share", { method: "x", outcome: "success", url: "https://x.com/intent/post" });
    instance.trackEvent("result_share", { method: "x", outcome: "success", seed: "abc", route: "r", history: "h", image: "png" });
    instance.trackEvent("result_share", { method: 1, outcome: "success" });
    expect(queued()).toHaveLength(before);
  });
});
