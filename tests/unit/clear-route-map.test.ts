// @vitest-environment jsdom
import type { Map as MapLibreMap } from "maplibre-gl";
import { act, createElement, useState, type RefObject } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { StepPath } from "../../src/features/game/animation/movePath";
import type { ClearRoute } from "../../src/features/game/clearResult";
import { clearReplayHeadPosition } from "../../src/features/game/clearRoute";
import { createClearReplayStore, type ClearReplayStore } from "../../src/features/game/clearReplayStore";
import {
  applyClearRouteFit,
  CLEAR_FIT_CREDIT_CLEARANCE_PX,
  CLEAR_FIT_MARGIN_PX,
  CLEAR_FIT_MAX_ZOOM,
  clearFitPadding,
  measureClearFit,
} from "../../src/features/map/clearRouteCamera";
import {
  applyClearRouteLayers,
  CLEAR_ROUTE_LAYER_IDS,
  CLEAR_ROUTE_LINE_WIDTH,
  CLEAR_ROUTE_OUTLINE_WIDTH,
  CLEAR_ROUTE_SOURCE_ID,
  clearRouteAnchor,
  removeClearRouteLayers,
} from "../../src/features/map/clearRouteLayers";
import { LAYER_IDS } from "../../src/features/map/mapConfig";
import { useClearRouteMap, type ClearRouteMapInput } from "../../src/features/map/useClearRouteMap";
import { REPLAY_FOLLOW_ZOOM, useClearReplayCamera } from "../../src/features/map/useClearReplayCamera";
import { mountReact, type MountedReact } from "./helpers/reactDom";

/** Every replay marker the hook created, with the positions it was given in order (null hides it). */
const replayMarkers = vi.hoisted(() => [] as Array<{ positions: unknown[]; removed: boolean }>);
vi.mock("../../src/features/map/clearReplayMarker", () => ({
  createReplayMarker: () => {
    const marker = { positions: [] as unknown[], removed: false };
    replayMarkers.push(marker);
    return {
      update: (position: unknown) => { marker.positions.push(position); },
      remove: () => { marker.removed = true; },
    };
  },
}));

interface StyleLayer {
  readonly id: string;
  readonly type: string;
}

/** The slice of MapLibre the clear-route code touches, recording every call in order. */
class FakeMap {
  readonly calls: string[] = [];
  readonly fits: Array<{ bounds: unknown; options: Record<string, unknown> }> = [];
  readonly jumps: Array<Record<string, unknown>> = [];
  readonly paddings: unknown[] = [];
  readonly sources = new Map<string, { data: { features: unknown[] } }>();
  readonly listeners = new Map<string, Set<(event: { originalEvent?: unknown }) => void>>();
  layers: StyleLayer[];
  styleLoaded = true;
  styleReads = 0;
  padding = { top: 7, right: 0, bottom: 300, left: 0 };

  constructor(readonly container: HTMLElement, layers: StyleLayer[] = stationStyle()) {
    this.layers = layers;
  }

  getContainer(): HTMLElement { return this.container; }
  getStyle(): { layers: StyleLayer[] } | undefined {
    this.styleReads += 1;
    return this.styleLoaded ? { layers: this.layers } : undefined;
  }
  getSource(id: string): { setData: (data: { features: unknown[] }) => void } | undefined {
    const source = this.sources.get(id);
    return source && { setData: (data) => { this.calls.push(`setData:${id}`); source.data = data; } };
  }
  addSource(id: string, spec: { data: { features: unknown[] } }): void {
    this.calls.push(`addSource:${id}`);
    this.sources.set(id, { data: spec.data });
  }
  addLayer(layer: StyleLayer, beforeId?: string): void {
    this.calls.push(`addLayer:${layer.id}:${beforeId ?? "top"}`);
    const index = beforeId === undefined ? this.layers.length : this.layers.findIndex((candidate) => candidate.id === beforeId);
    this.layers.splice(index, 0, layer);
  }
  getLayer(id: string): StyleLayer | undefined { return this.layers.find((layer) => layer.id === id); }
  removeLayer(id: string): void {
    this.calls.push(`removeLayer:${id}`);
    this.layers = this.layers.filter((layer) => layer.id !== id);
  }
  removeSource(id: string): void {
    this.calls.push(`removeSource:${id}`);
    this.sources.delete(id);
  }
  resize(): void { this.calls.push("resize"); }
  getPadding(): typeof this.padding { return this.padding; }
  setPadding(padding: typeof this.padding): void {
    this.calls.push("setPadding");
    this.paddings.push(padding);
  }
  fitBounds(bounds: unknown, options: Record<string, unknown>): void {
    this.emit("movestart");
    this.calls.push("fitBounds");
    this.fits.push({ bounds, options });
  }
  jumpTo(options: Record<string, unknown>): void {
    this.emit("movestart");
    this.calls.push("jumpTo");
    this.jumps.push(options);
  }
  on(event: string, listener: (event: { originalEvent?: unknown }) => void): void {
    this.listeners.set(event, (this.listeners.get(event) ?? new Set()).add(listener));
  }
  off(event: string, listener: (event: { originalEvent?: unknown }) => void): void { this.listeners.get(event)?.delete(listener); }
  emit(event: string, payload: { originalEvent?: unknown } = {}): void {
    for (const listener of this.listeners.get(event) ?? []) listener(payload);
  }
  /** A replaced style: the basemap layers come back, the app's sources and layers do not. */
  replaceStyle(): void {
    this.sources.clear();
    this.layers = stationStyle();
  }
  asMap(): MapLibreMap { return this as unknown as MapLibreMap; }
}

function stationStyle(): StyleLayer[] {
  return [
    { id: "basemap-water", type: "fill" },
    { id: "railway-services", type: "line" },
    { id: LAYER_IDS.stationCircles, type: "circle" },
    { id: LAYER_IDS.stationLabels, type: "symbol" },
    { id: LAYER_IDS.currentPosition, type: "circle" },
  ];
}

function step(points: StepPath["points"]): StepPath {
  return { segmentId: "s", fromStationId: "a", toStationId: "b", newlyCompleted: false, points,
    cumulative: points.map((_, index) => index), total: points.length - 1 };
}

function route(bounds: ClearRoute["bounds"] = [[139.7, 35.6], [139.8, 35.7]], legCount = 2): ClearRoute {
  const steps = Array.from({ length: legCount }, (_, index) => step([[139.7 + index * 0.01, 35.6], [139.71 + index * 0.01, 35.61]]));
  return {
    steps,
    legs: steps.map((_, index) => ({ firstStepIndex: index, endStepIndexExclusive: index + 1, serviceId: `svc-${index}`,
      lineGroupId: `grp-${index}`, color: `#00${index}000` })),
    turnSpans: steps.map((_, index) => ({ recordIndex: index, firstStepIndex: index, endStepIndexExclusive: index + 1 })),
    bounds,
  };
}

function routeWithSpans(steps: StepPath[], turnSpans: ClearRoute["turnSpans"]): ClearRoute {
  return { steps, legs: [], turnSpans, bounds: [[0, 0], [0, 0]] };
}

function rect(left: number, top: number, width: number, height: number): DOMRect {
  return new DOMRect(left, top, width, height);
}

describe("clear replay head position", () => {
  const twoStepTurn = (): ClearRoute => routeWithSpans(
    [step([[0, 0], [2, 0]]), step([[2, 0], [2, 4]])],
    [{ recordIndex: 0, firstStepIndex: 0, endStepIndexExclusive: 2 }],
  );

  it("stands at the tip of the partially drawn step", () => {
    expect(clearReplayHeadPosition(twoStepTurn(), { recordIndex: 0, stepIndex: 0, fraction: 0 })).toEqual([0, 0]);
    expect(clearReplayHeadPosition(twoStepTurn(), { recordIndex: 0, stepIndex: 0, fraction: 0.25 })).toEqual([0.5, 0]);
    expect(clearReplayHeadPosition(twoStepTurn(), { recordIndex: 0, stepIndex: 1, fraction: 0.5 })).toEqual([2, 2]);
  });

  it("stays on the turn's last point when the cursor already names the next step", () => {
    expect(clearReplayHeadPosition(twoStepTurn(), { recordIndex: 0, stepIndex: 2, fraction: 0 })).toEqual([2, 4]);
  });

  it("uses the destination of a turn that drew nothing, and null without one", () => {
    const relocated = routeWithSpans([step([[0, 0], [1, 1]])], [
      { recordIndex: 0, firstStepIndex: 0, endStepIndexExclusive: 1 },
      { recordIndex: 1, firstStepIndex: 1, endStepIndexExclusive: 1, destination: [5, 6] },
      { recordIndex: 2, firstStepIndex: 1, endStepIndexExclusive: 1 },
    ]);
    expect(clearReplayHeadPosition(relocated, { recordIndex: 1, stepIndex: 1, fraction: 0 })).toEqual([5, 6]);
    expect(clearReplayHeadPosition(relocated, { recordIndex: 2, stepIndex: 1, fraction: 0 })).toBeNull();
  });

  it("returns null past the last turn or for a non-integer turn", () => {
    expect(clearReplayHeadPosition(twoStepTurn(), { recordIndex: 1, stepIndex: 2, fraction: 1 })).toBeNull();
    expect(clearReplayHeadPosition(twoStepTurn(), { recordIndex: 0.5, stepIndex: 0, fraction: 0 })).toBeNull();
  });
});

describe("clear route layers", () => {
  it("adds one source with the outline below the main line, both below the first station layer", () => {
    const map = new FakeMap(document.createElement("div"));
    const added = applyClearRouteLayers(map.asMap(), { type: "FeatureCollection", features: [] });

    expect(added).toBe(true);
    expect(map.calls).toEqual([
      `addSource:${CLEAR_ROUTE_SOURCE_ID}`,
      `addLayer:${CLEAR_ROUTE_LAYER_IDS.outline}:${LAYER_IDS.stationCircles}`,
      `addLayer:${CLEAR_ROUTE_LAYER_IDS.line}:${LAYER_IDS.stationCircles}`,
    ]);
    expect(map.layers.map((layer) => layer.id)).toEqual([
      "basemap-water", "railway-services", CLEAR_ROUTE_LAYER_IDS.outline, CLEAR_ROUTE_LAYER_IDS.line,
      LAYER_IDS.stationCircles, LAYER_IDS.stationLabels, LAYER_IDS.currentPosition,
    ]);
  });

  it("anchors below the first station layer in style order, whichever kind it is", () => {
    expect(clearRouteAnchor([
      { id: "a", type: "symbol" }, { id: LAYER_IDS.stationLabels, type: "symbol" }, { id: LAYER_IDS.stationCircles, type: "circle" },
    ])).toBe(LAYER_IDS.stationLabels);
    expect(clearRouteAnchor([{ id: LAYER_IDS.goalStation, type: "circle" }])).toBe(LAYER_IDS.goalStation);
  });

  it("falls back to the first symbol layer when no station layer exists, then to the top", () => {
    expect(clearRouteAnchor([
      { id: "water", type: "fill" }, { id: "place-labels", type: "symbol" }, { id: "road-labels", type: "symbol" },
    ])).toBe("place-labels");
    expect(clearRouteAnchor([{ id: "water", type: "fill" }])).toBeUndefined();

    const map = new FakeMap(document.createElement("div"), [{ id: "water", type: "fill" }]);
    applyClearRouteLayers(map.asMap(), { type: "FeatureCollection", features: [] });
    expect(map.calls.slice(1)).toEqual([
      `addLayer:${CLEAR_ROUTE_LAYER_IDS.outline}:top`, `addLayer:${CLEAR_ROUTE_LAYER_IDS.line}:top`,
    ]);
    expect(map.layers.map((layer) => layer.id)).toEqual(["water", CLEAR_ROUTE_LAYER_IDS.outline, CLEAR_ROUTE_LAYER_IDS.line]);
  });

  it("updates the existing source instead of adding the layers twice", () => {
    const map = new FakeMap(document.createElement("div"));
    applyClearRouteLayers(map.asMap(), { type: "FeatureCollection", features: [] });
    map.calls.length = 0;
    const latest = { type: "FeatureCollection" as const, features: [] };
    applyClearRouteLayers(map.asMap(), latest);
    expect(map.calls).toEqual([`setData:${CLEAR_ROUTE_SOURCE_ID}`]);
    expect(map.sources.get(CLEAR_ROUTE_SOURCE_ID)?.data).toBe(latest);
  });

  it("reads the style only when the route has to be added, never to update an existing source", () => {
    const map = new FakeMap(document.createElement("div"));
    applyClearRouteLayers(map.asMap(), { type: "FeatureCollection", features: [] });
    expect(map.styleReads).toBe(1);

    map.styleLoaded = false;
    const latest = { type: "FeatureCollection" as const, features: [] };
    expect(applyClearRouteLayers(map.asMap(), latest), "an existing source is updated even while the style reads as absent").toBe(true);
    expect(map.styleReads).toBe(1);
    expect(map.sources.get(CLEAR_ROUTE_SOURCE_ID)?.data).toBe(latest);
  });

  it("draws the route at 7 px over an 11 px white casing", () => {
    expect(CLEAR_ROUTE_LINE_WIDTH).toBe(7);
    expect(CLEAR_ROUTE_OUTLINE_WIDTH).toBe(11);
    const map = new FakeMap(document.createElement("div"));
    const added: Array<{ id: string; paint: Record<string, unknown> }> = [];
    const addLayer = map.addLayer.bind(map);
    map.addLayer = (layer, beforeId) => { added.push(layer as unknown as typeof added[number]); addLayer(layer, beforeId); };
    applyClearRouteLayers(map.asMap(), { type: "FeatureCollection", features: [] });
    expect(added.map((layer) => [layer.id, layer.paint["line-width"]])).toEqual([
      [CLEAR_ROUTE_LAYER_IDS.outline, 11], [CLEAR_ROUTE_LAYER_IDS.line, 7],
    ]);
  });

  it("writes nothing while the style is not loaded", () => {
    const map = new FakeMap(document.createElement("div"));
    map.styleLoaded = false;
    expect(applyClearRouteLayers(map.asMap(), { type: "FeatureCollection", features: [] })).toBe(false);
    expect(map.calls).toEqual([]);
  });

  it("removes the layers before the source and skips parts a style replacement already dropped", () => {
    const map = new FakeMap(document.createElement("div"));
    applyClearRouteLayers(map.asMap(), { type: "FeatureCollection", features: [] });
    map.calls.length = 0;
    removeClearRouteLayers(map.asMap());
    expect(map.calls).toEqual([
      `removeLayer:${CLEAR_ROUTE_LAYER_IDS.line}`, `removeLayer:${CLEAR_ROUTE_LAYER_IDS.outline}`, `removeSource:${CLEAR_ROUTE_SOURCE_ID}`,
    ]);

    map.calls.length = 0;
    removeClearRouteLayers(map.asMap());
    expect(map.calls).toEqual([]);
  });
});

describe("clear route padding", () => {
  const margin = CLEAR_FIT_MARGIN_PX;
  const credit = CLEAR_FIT_CREDIT_CLEARANCE_PX;

  it("frames the route beside a centred desktop card, on the side that keeps more room", () => {
    const padding = clearFitPadding({
      viewport: { width: 1280, height: 800 }, creditEdge: "bottom",
      card: { left: 420, top: 40, right: 860, bottom: 760 },
    });
    // Left and right strips are equal; the left one wins the tie.
    expect(padding).toEqual({ top: margin, right: 1280 - 420 + margin, bottom: margin + credit, left: margin });
  });

  it("prefers the wider side when the card is off centre", () => {
    const padding = clearFitPadding({
      viewport: { width: 1280, height: 800 }, creditEdge: "bottom",
      card: { left: 100, top: 40, right: 540, bottom: 760 },
    });
    expect(padding).toEqual({ top: margin, right: margin, bottom: margin + credit, left: 540 + margin });
  });

  it("frames the route above a phone bottom sheet and keeps the credit button clear at the top", () => {
    const padding = clearFitPadding({
      viewport: { width: 320, height: 568 }, creditEdge: "top",
      card: { left: 8, top: 191, right: 312, bottom: 560 },
    });
    expect(padding).toEqual({ top: margin + credit, right: margin, bottom: 568 - 191 + margin, left: margin });
  });

  it("uses the whole map minus margins when the card is outside it", () => {
    const padding = clearFitPadding({
      viewport: { width: 600, height: 400 }, creditEdge: "bottom",
      card: { left: 700, top: 0, right: 900, bottom: 100 },
    });
    expect(padding).toEqual({ top: margin, right: margin, bottom: margin + credit, left: margin });
  });

  it("returns null when no open region keeps 64 px on both axes after the margins", () => {
    const sheet = (top: number) => ({
      viewport: { width: 320, height: 568 }, creditEdge: "top" as const, card: { left: 8, top, right: 312, bottom: 560 },
    });
    expect(clearFitPadding({
      viewport: { width: 320, height: 568 }, creditEdge: "top", card: { left: 0, top: 0, right: 320, bottom: 568 },
    }), "the card covers the whole map").toBeNull();
    expect(clearFitPadding(sheet(155)), "63 px of height is left above the sheet").toBeNull();
    expect(clearFitPadding(sheet(156)), "exactly 64 px is enough").toEqual({
      top: margin + credit, right: margin, bottom: 568 - 156 + margin, left: margin,
    });
    expect(clearFitPadding({ viewport: { width: 0, height: 0 }, creditEdge: "top", card: { left: 0, top: 0, right: 0, bottom: 0 } })).toBeNull();
  });
});

describe("clear route measurement and fit", () => {
  it("measures the card in map coordinates and finds the credit edge from the map controls", () => {
    const container = document.createElement("div");
    const card = document.createElement("section");
    vi.spyOn(container, "getBoundingClientRect").mockReturnValue(rect(10, 20, 1000, 700));
    vi.spyOn(card, "getBoundingClientRect").mockReturnValue(rect(110, 70, 400, 500));
    expect(measureClearFit(container, card)).toEqual({
      viewport: { width: 1000, height: 700 }, card: { left: 100, top: 50, right: 500, bottom: 550 }, creditEdge: "bottom",
    });

    const topLeft = document.createElement("div");
    topLeft.className = "maplibregl-ctrl-top-left";
    const attribution = document.createElement("div");
    attribution.className = "maplibregl-ctrl-attrib";
    topLeft.append(attribution);
    container.append(topLeft);
    expect(measureClearFit(container, card)?.creditEdge).toBe("top");
  });

  it("is unavailable until both the map and the card are laid out", () => {
    const container = document.createElement("div");
    const card = document.createElement("section");
    expect(measureClearFit(container, card), "jsdom lays nothing out").toBeNull();
    expect(measureClearFit(container, null)).toBeNull();
    vi.spyOn(container, "getBoundingClientRect").mockReturnValue(rect(0, 0, 800, 600));
    expect(measureClearFit(container, card), "the card has no size").toBeNull();
  });

  it("re-measures the canvas, clears retained padding, then fits without animation and caps the zoom", () => {
    const map = new FakeMap(document.createElement("div"));
    const padding = { top: 1, right: 2, bottom: 3, left: 4 };
    applyClearRouteFit(map.asMap(), [[139.7, 35.6], [139.8, 35.7]], padding);
    expect(map.calls).toEqual(["resize", "setPadding", "fitBounds"]);
    expect(map.paddings[0]).toEqual({ top: 0, right: 0, bottom: 0, left: 0 });
    expect(map.fits[0]).toEqual({ bounds: [[139.7, 35.6], [139.8, 35.7]], options: { padding, animate: false, maxZoom: CLEAR_FIT_MAX_ZOOM } });
  });

  it("centres a single point with jumpTo at the maximum zoom instead of fitting", () => {
    const map = new FakeMap(document.createElement("div"));
    const padding = { top: 1, right: 2, bottom: 3, left: 4 };
    applyClearRouteFit(map.asMap(), [[139.7, 35.6], [139.7, 35.6]], padding);
    expect(map.calls).toEqual(["resize", "setPadding", "jumpTo"]);
    expect(map.jumps[0]).toEqual({ center: [139.7, 35.6], zoom: CLEAR_FIT_MAX_ZOOM, padding });
  });
});

describe("clear route layers and replay camera", () => {
  let mounted: MountedReact | null = null;
  let frames: Array<FrameRequestCallback | null> = [];
  let observers: FakeResizeObserver[] = [];
  let mapRect = rect(0, 0, 1280, 800);
  let cardRect = rect(420, 40, 440, 720);
  let container: HTMLElement;
  let card: HTMLElement;
  let cardRef: RefObject<HTMLElement | null>;
  let replayStores: ClearReplayStore[] = [];
  let currentInput: ClearRouteMapInput | null = null;
  let updateHookInput: ((input: ClearRouteMapInput) => void) | null = null;

  function HookHarness(): null {
    const [input, setInput] = useState(() => {
      if (!currentInput) throw new Error("The clear route map test input is not set");
      return currentInput;
    });
    updateHookInput = setInput;
    useClearRouteMap(input);
    useClearReplayCamera(input);
    return null;
  }

  class FakeReplayScheduler {
    private callbacks = new Map<number, (now: number) => void>();
    private next = 1;
    request(callback: (now: number) => void): number {
      const handle = this.next++;
      this.callbacks.set(handle, callback);
      return handle;
    }
    cancel(handle: number): void { this.callbacks.delete(handle); }
    now(): number { return 0; }
    frameAt(time: number): void {
      const entry = this.callbacks.entries().next().value as [number, (now: number) => void] | undefined;
      if (!entry) return;
      this.callbacks.delete(entry[0]);
      entry[1](time);
    }
  }

  class FakeResizeObserver {
    readonly targets: Element[] = [];
    disconnected = false;
    constructor(readonly callback: () => void) { observers.push(this); }
    observe(target: Element): void { this.targets.push(target); }
    disconnect(): void { this.disconnected = true; }
  }

  function flushFrames(): void {
    const pending = frames;
    frames = [];
    act(() => { for (const callback of pending) callback?.(0); });
  }

  function mount(map: FakeMap, overrides: Partial<ClearRouteMapInput> = {}): ClearRouteMapInput {
    const input: ClearRouteMapInput = {
      map: map.asMap(), layersRevision: 0, active: true, route: route(), generation: 1, cardRef, ...overrides,
    };
    render(input);
    flushFrames();
    return input;
  }

  function render(input: ClearRouteMapInput): void {
    currentInput = input;
    if (mounted && updateHookInput) act(() => updateHookInput?.(input));
    else mounted = mountReact(createElement(HookHarness));
  }

  function mountReplay(map: FakeMap, replayRoute: ClearRoute = route()): {
    readonly input: ClearRouteMapInput;
    readonly route: ClearRoute;
    readonly scheduler: FakeReplayScheduler;
    readonly store: ClearReplayStore;
  } {
    const currentRoute = replayRoute;
    const scheduler = new FakeReplayScheduler();
    const store = createClearReplayStore({ route: currentRoute, scheduler });
    replayStores.push(store);
    const input = mount(map, { route: currentRoute, replayStore: store });
    return { input, route: currentRoute, scheduler, store };
  }

  beforeEach(() => {
    frames = [];
    observers = [];
    mapRect = rect(0, 0, 1280, 800);
    cardRect = rect(420, 40, 440, 720);
    container = document.createElement("div");
    card = document.createElement("section");
    vi.spyOn(container, "getBoundingClientRect").mockImplementation(() => mapRect);
    vi.spyOn(card, "getBoundingClientRect").mockImplementation(() => cardRect);
    cardRef = { current: card };
    vi.stubGlobal("ResizeObserver", FakeResizeObserver);
    vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => frames.push(callback));
    vi.stubGlobal("cancelAnimationFrame", (handle: number) => { frames[handle - 1] = null; });
  });

  afterEach(() => {
    replayMarkers.length = 0;
    mounted?.cleanup();
    mounted = null;
    updateHookInput = null;
    for (const store of replayStores) store.dispose();
    replayStores = [];
    currentInput = null;
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("draws every leg and fits the camera immediately to the area beside the card", () => {
    const map = new FakeMap(container);
    mount(map);

    expect(map.layers.map((layer) => layer.id)).toContain(CLEAR_ROUTE_LAYER_IDS.line);
    expect(map.sources.get(CLEAR_ROUTE_SOURCE_ID)?.data.features).toHaveLength(2);
    expect(map.fits).toHaveLength(1);
    expect(map.fits[0]?.options).toEqual({
      padding: { top: 60, right: 1280 - 420 + 24, bottom: 24 + CLEAR_FIT_CREDIT_CLEARANCE_PX, left: 24 },
      animate: false, maxZoom: 13,
    });
  });

  it("refits at most once per frame on resize, orientation and visual viewport changes, only when the layout changed", () => {
    const map = new FakeMap(container);
    mount(map);
    map.fits.length = 0;

    window.dispatchEvent(new Event("resize"));
    window.dispatchEvent(new Event("orientationchange"));
    expect(frames, "one animation frame serves every notification").toHaveLength(1);
    flushFrames();
    expect(map.fits, "unchanged measurements are not fitted again").toHaveLength(0);

    mapRect = rect(0, 0, 1100, 700);
    cardRect = rect(330, 20, 440, 660);
    window.dispatchEvent(new Event("resize"));
    window.dispatchEvent(new Event("resize"));
    flushFrames();
    expect(map.fits).toHaveLength(1);
    expect((map.fits[0]?.options.padding as { right: number }).right).toBe(1100 - 330 + 24);
  });

  it("refits when the card is resized and does not refit for an unchanged card (history dialog open or closed)", () => {
    const map = new FakeMap(container);
    mount(map);
    map.fits.length = 0;
    const [observer] = observers;
    expect(observer?.targets).toEqual([container, card]);

    act(() => observer?.callback());
    flushFrames();
    expect(map.fits, "the modal dialog lives in the top layer and leaves the card rectangle unchanged").toHaveLength(0);

    cardRect = rect(520, 40, 440, 720);
    act(() => observer?.callback());
    flushFrames();
    expect(map.fits).toHaveLength(1);
  });

  it("keeps the previous camera while the card or map has no measurable size, then fits once it does", () => {
    const map = new FakeMap(container);
    cardRect = rect(0, 0, 0, 0);
    mount(map);
    expect(map.fits).toHaveLength(0);
    expect(map.calls).not.toContain("resize");
    expect(map.calls).not.toContain("setPadding");

    cardRect = rect(420, 40, 440, 720);
    window.dispatchEvent(new Event("resize"));
    flushFrames();
    expect(map.fits).toHaveLength(1);

    mapRect = rect(0, 0, 0, 0);
    window.dispatchEvent(new Event("resize"));
    flushFrames();
    expect(map.fits).toHaveLength(1);
  });

  it("keeps the camera when the card leaves no usable area", () => {
    const map = new FakeMap(container);
    mapRect = rect(0, 0, 320, 568);
    cardRect = rect(0, 0, 320, 568);
    mount(map);
    expect(map.fits).toHaveLength(0);
  });

  it("fits again for a new publication even with identical measurements", () => {
    const map = new FakeMap(container);
    const input = mount(map);
    expect(map.fits).toHaveLength(1);
    render({ ...input, generation: 2 });
    flushFrames();
    expect(map.fits).toHaveLength(2);
  });

  it("restores the retained padding, removes the route and stops observing when the clear screen is left", () => {
    const map = new FakeMap(container);
    const input = mount(map);
    map.calls.length = 0;
    window.dispatchEvent(new Event("resize"));
    expect(frames).toHaveLength(1);

    render({ ...input, active: false });
    expect(frames[0], "leaving the clear screen cancels its scheduled camera work").toBeNull();

    expect(map.calls).toEqual([
      `removeLayer:${CLEAR_ROUTE_LAYER_IDS.line}`, `removeLayer:${CLEAR_ROUTE_LAYER_IDS.outline}`,
      `removeSource:${CLEAR_ROUTE_SOURCE_ID}`, "setPadding",
    ]);
    expect(map.paddings.at(-1)).toEqual({ top: 7, right: 0, bottom: 300, left: 0 });
    expect(observers.every((observer) => observer.disconnected)).toBe(true);
    map.fits.length = 0;
    window.dispatchEvent(new Event("resize"));
    flushFrames();
    expect(map.fits).toHaveLength(0);
  });

  it("removes and reattaches the same clear listeners without accumulating them", () => {
    const map = new FakeMap(container);
    const input = mount(map);
    const listenersWhileClear = Object.fromEntries(
      [...map.listeners].map(([event, listeners]) => [event, listeners.size]),
    );
    expect(Object.values(listenersWhileClear).some((count) => count > 0)).toBe(true);

    render({ ...input, active: false });
    expect([...map.listeners.values()].every((listeners) => listeners.size === 0)).toBe(true);

    render(input);
    expect(Object.fromEntries(
      [...map.listeners].map(([event, listeners]) => [event, listeners.size]),
    )).toEqual(listenersWhileClear);
  });

  it("does nothing for a route that could not be verified or outside the clear screen", () => {
    const map = new FakeMap(container);
    mount(map, { route: null });
    expect(map.calls).toEqual([]);
    mounted?.cleanup();
    mounted = null;

    const other = new FakeMap(container);
    mount(other, { active: false });
    expect(other.calls).toEqual([]);
    expect(observers).toHaveLength(0);
  });

  it("does nothing before the map exists", () => {
    mount(new FakeMap(container), { map: null });
    expect(observers).toHaveLength(0);
  });

  it("adds the route again after a style replacement, with the latest data", () => {
    const map = new FakeMap(container);
    const input = mount(map);
    map.replaceStyle();
    map.calls.length = 0;

    const latest = route(undefined, 3);
    render({ ...input, layersRevision: 1, route: latest });

    expect(map.calls.filter((call) => call.startsWith("add"))).toEqual([
      `addSource:${CLEAR_ROUTE_SOURCE_ID}`,
      `addLayer:${CLEAR_ROUTE_LAYER_IDS.outline}:${LAYER_IDS.stationCircles}`,
      `addLayer:${CLEAR_ROUTE_LAYER_IDS.line}:${LAYER_IDS.stationCircles}`,
    ]);
    expect(map.sources.get(CLEAR_ROUTE_SOURCE_ID)?.data.features).toHaveLength(3);
  });

  it("restores the latest partial store snapshot after a style replacement", () => {
    const map = new FakeMap(container);
    const scheduler = {
      callbacks: new Map<number, (now: number) => void>(),
      time: 0,
      next: 1,
      request(callback: (now: number) => void): number {
        const handle = this.next++;
        this.callbacks.set(handle, callback);
        return handle;
      },
      cancel(handle: number): void { this.callbacks.delete(handle); },
      now(): number { return this.time; },
      frameAt(time: number): void {
        this.time = time;
        const entry = this.callbacks.entries().next().value as [number, (now: number) => void] | undefined;
        if (!entry) return;
        this.callbacks.delete(entry[0]);
        entry[1](time);
      },
    };
    const currentRoute = route();
    const replayStore = createClearReplayStore({ route: currentRoute, scheduler });
    const input = mount(map, { route: currentRoute, replayStore });
    replayStore.start();
    scheduler.frameAt(0);
    scheduler.frameAt(200);
    const partial = map.sources.get(CLEAR_ROUTE_SOURCE_ID)?.data.features ?? [];
    expect(partial).toHaveLength(1);
    const firstFeature = partial[0] as { geometry: { coordinates: [number, number][] } } | undefined;
    const currentEndpoint = firstFeature?.geometry.coordinates.at(-1)?.[0];
    expect(currentEndpoint).toBeDefined();
    expect(currentEndpoint).toBeLessThan(139.71);

    map.replaceStyle();
    map.calls.length = 0;
    render({ ...input, layersRevision: 1 });
    const restored = map.sources.get(CLEAR_ROUTE_SOURCE_ID)?.data.features ?? [];
    expect(restored).toHaveLength(1);
    const restoredFeature = restored[0] as { geometry: { coordinates: [number, number][] } } | undefined;
    expect(restoredFeature?.geometry.coordinates.at(-1)?.[0]).toBe(currentEndpoint);
    expect(map.calls.filter((call) => call.startsWith("add"))).toEqual([
      `addSource:${CLEAR_ROUTE_SOURCE_ID}`,
      `addLayer:${CLEAR_ROUTE_LAYER_IDS.outline}:${LAYER_IDS.stationCircles}`,
      `addLayer:${CLEAR_ROUTE_LAYER_IDS.line}:${LAYER_IDS.stationCircles}`,
    ]);
    replayStore.dispose();
  });

  it("follows the replay marker every frame at the follow zoom without fitting turns", () => {
    const map = new FakeMap(container);
    const { route: replayRoute, scheduler, store } = mountReplay(map);
    expect(map.fits[0]?.bounds).toEqual(replayRoute.bounds);
    map.fits.length = 0;

    store.start();
    expect(map.jumps).toHaveLength(1);
    expect(map.jumps[0]).toEqual({
      center: [139.7, 35.6],
      zoom: REPLAY_FOLLOW_ZOOM,
      padding: { top: 60, right: 1280 - 420 + 24, bottom: 24 + CLEAR_FIT_CREDIT_CLEARANCE_PX, left: 24 },
    });

    scheduler.frameAt(0);
    scheduler.frameAt(275);
    const midTurn = clearReplayHeadPosition(replayRoute, store.getSnapshot());
    expect(midTurn?.[0]).toBeCloseTo(139.705);
    expect(map.jumps.at(-1)?.center).toEqual(midTurn);
    expect(map.jumps.at(-1), "only the first move of an engagement sets the zoom").not.toHaveProperty("zoom");

    scheduler.frameAt(600);
    expect(store.getUiSnapshot().recordIndex).toBe(1);
    expect(map.jumps.at(-1)?.center).toEqual(clearReplayHeadPosition(replayRoute, store.getSnapshot()));
    flushFrames();
    expect(map.fits, "an automatic turn change keeps following instead of framing the turn").toHaveLength(0);
  });

  it("does not move the camera again while the marker stands still", () => {
    const map = new FakeMap(container);
    const { scheduler, store } = mountReplay(map);
    store.start();
    scheduler.frameAt(0);
    scheduler.frameAt(100);
    store.pause();
    const jumpsWhilePaused = map.jumps.length;
    flushFrames();
    window.dispatchEvent(new Event("orientationchange"));
    flushFrames();

    expect(map.jumps).toHaveLength(jumpsWhilePaused);
  });

  it("recentres on a new layout once per frame with the new open area", () => {
    const map = new FakeMap(container);
    const { scheduler, store } = mountReplay(map);
    store.start();
    scheduler.frameAt(0);
    const jumpsBeforeLayout = map.jumps.length;

    cardRect = rect(350, 20, 440, 660);
    window.dispatchEvent(new Event("resize"));
    act(() => observers[0]?.callback());
    window.dispatchEvent(new Event("orientationchange"));
    expect(frames, "all layout notifications share one frame").toHaveLength(1);
    flushFrames();

    expect(map.jumps).toHaveLength(jumpsBeforeLayout + 1);
    expect((map.jumps.at(-1)?.padding as { left: number }).left).toBe(350 + 440 + CLEAR_FIT_MARGIN_PX);
  });

  it("moves one red marker along the tip of the partial route only during the replay", () => {
    const map = new FakeMap(container);
    const { input, route: replayRoute, scheduler, store } = mountReplay(map);
    expect(replayMarkers, "a clear that is not replayed adds no marker").toHaveLength(0);

    store.start();
    scheduler.frameAt(0);
    scheduler.frameAt(275);
    const tip = clearReplayHeadPosition(replayRoute, store.getSnapshot());
    expect(replayMarkers).toHaveLength(1);
    const marker = replayMarkers[0]!;
    expect(marker.positions.at(-1)).toEqual(tip);
    const partial = map.sources.get(CLEAR_ROUTE_SOURCE_ID)?.data.features ?? [];
    const lastFeature = partial.at(-1) as { geometry: { coordinates: [number, number][] } } | undefined;
    expect(lastFeature?.geometry.coordinates.at(-1), "the marker stands on the drawn tip").toEqual(tip);

    store.pause();
    expect(marker.positions.at(-1), "a paused replay keeps its marker").toEqual(tip);
    store.finish();
    expect(marker.positions.at(-1), "the finished replay hides the marker").toBeNull();
    store.start();
    expect(replayMarkers, "a second playback reuses the marker").toHaveLength(1);

    render({ ...input, active: false });
    expect(marker.removed).toBe(true);
  });

  it("ignores programmatic camera events but stops following after a user camera event", () => {
    const map = new FakeMap(container);
    const { scheduler, store } = mountReplay(map, route(undefined, 3));
    store.start();
    scheduler.frameAt(0);
    map.emit("movestart");
    scheduler.frameAt(100);
    const jumpsBeforeDrag = map.jumps.length;
    expect(jumpsBeforeDrag).toBeGreaterThan(1);

    map.emit("dragstart", { originalEvent: { type: "pointerdown" } });
    scheduler.frameAt(300);
    scheduler.frameAt(700);
    flushFrames();

    expect(store.getUiSnapshot().recordIndex).toBe(1);
    expect(map.jumps, "a user drag stops following across turns").toHaveLength(jumpsBeforeDrag);
    expect(map.fits).toHaveLength(1);
  });

  it("resumes following at the follow zoom when the player seeks or steps under the manual lock", () => {
    const map = new FakeMap(container);
    const { route: replayRoute, scheduler, store } = mountReplay(map, route(undefined, 3));
    store.start();
    scheduler.frameAt(0);
    map.emit("zoomstart", { originalEvent: { type: "wheel" } });

    store.seek(2);
    expect(map.jumps.at(-1)).toMatchObject({ center: replayRoute.steps[2]!.points[0], zoom: REPLAY_FOLLOW_ZOOM });
    scheduler.frameAt(100);
    expect(map.jumps.at(-1)?.center).toEqual(clearReplayHeadPosition(replayRoute, store.getSnapshot()));

    store.pause();
    map.emit("dragstart", { originalEvent: { type: "pointerdown" } });
    store.step(-1);
    expect(map.jumps.at(-1)).toMatchObject({ center: replayRoute.steps[1]!.points[0], zoom: REPLAY_FOLLOW_ZOOM });
  });

  it("re-centres a same-turn seek even when the marker does not move", () => {
    const map = new FakeMap(container);
    const { store } = mountReplay(map);
    store.start();
    store.pause();
    map.emit("dragstart", { originalEvent: { type: "pointerdown" } });
    const jumpsBeforeSeek = map.jumps.length;

    store.seek(0);

    expect(map.jumps).toHaveLength(jumpsBeforeSeek + 1);
    expect(map.jumps.at(-1)).toMatchObject({ center: [139.7, 35.6], zoom: REPLAY_FOLLOW_ZOOM });
  });

  it("resumes following when a paused replay is played again after a manual pan", () => {
    const map = new FakeMap(container);
    const { scheduler, store } = mountReplay(map);
    store.start();
    scheduler.frameAt(0);
    scheduler.frameAt(100);
    store.pause();
    map.emit("dragstart", { originalEvent: { type: "pointerdown" } });
    const jumpsAfterPan = map.jumps.length;

    store.resume();

    expect(map.jumps).toHaveLength(jumpsAfterPan + 1);
    expect(map.jumps.at(-1)).toHaveProperty("zoom", REPLAY_FOLLOW_ZOOM);
  });

  it("retries a follow the card made unmeasurable once the layout can be measured", () => {
    const map = new FakeMap(container);
    const { scheduler, store } = mountReplay(map);
    cardRect = rect(420, 40, 0, 0);
    store.start();
    scheduler.frameAt(0);
    flushFrames();
    expect(map.jumps).toHaveLength(0);

    cardRect = rect(420, 40, 440, 720);
    window.dispatchEvent(new Event("resize"));
    flushFrames();

    expect(map.jumps).toHaveLength(1);
    expect(map.jumps[0]).toHaveProperty("zoom", REPLAY_FOLLOW_ZOOM);
  });

  it("lets completion supersede following and frame the full route", () => {
    const map = new FakeMap(container);
    const { route: replayRoute, store } = mountReplay(map);
    map.fits.length = 0;

    store.start();
    map.emit("dragstart", { originalEvent: { type: "pointerdown" } });
    store.finish();
    flushFrames();

    expect(map.fits).toHaveLength(1);
    expect(map.fits[0]?.bounds).toEqual(replayRoute.bounds);
  });

  it("follows again from the first turn when a new playback starts after completion", () => {
    const map = new FakeMap(container);
    const { scheduler, store } = mountReplay(map);
    store.start();
    scheduler.frameAt(0);
    map.emit("dragstart", { originalEvent: { type: "pointerdown" } });
    store.finish();
    flushFrames();
    const jumpsAfterDone = map.jumps.length;

    store.start();

    expect(map.jumps).toHaveLength(jumpsAfterDone + 1);
    expect(map.jumps.at(-1)).toMatchObject({ center: [139.7, 35.6], zoom: REPLAY_FOLLOW_ZOOM });
  });

  it("keeps a manual pan made right after playback starts", () => {
    const map = new FakeMap(container);
    const { scheduler, store } = mountReplay(map);
    store.start();
    map.emit("dragstart", { originalEvent: { type: "pointerdown" } });
    const jumpsAfterPan = map.jumps.length;
    flushFrames();
    scheduler.frameAt(0);
    scheduler.frameAt(200);

    expect(map.jumps, "the later user pan wins over following").toHaveLength(jumpsAfterPan);
  });

  it("keeps the manual lock across a style reload", () => {
    const map = new FakeMap(container);
    const { input, scheduler, store } = mountReplay(map, route(undefined, 3));
    store.start();
    scheduler.frameAt(0);
    flushFrames();
    map.emit("dragstart", { originalEvent: { type: "pointerdown" } });
    const fitCountBeforeReload = map.fits.length;
    const jumpCountBeforeReload = map.jumps.length;

    map.replaceStyle();
    render({ ...input, layersRevision: 1 });
    flushFrames();
    scheduler.frameAt(600);
    flushFrames();

    expect(map.fits).toHaveLength(fitCountBeforeReload);
    expect(map.jumps, "a style reload does not resume following").toHaveLength(jumpCountBeforeReload);
  });

  it("holds the write while the style is absent and applies it when the style is back", () => {
    const map = new FakeMap(container);
    map.styleLoaded = false;
    const input = mount(map);
    expect(map.sources.size).toBe(0);

    map.styleLoaded = true;
    render({ ...input, layersRevision: 1 });
    expect(map.sources.get(CLEAR_ROUTE_SOURCE_ID)?.data.features).toHaveLength(2);
  });

  it("does not fit a map that was removed before a queued refit ran", () => {
    const map = new FakeMap(container);
    mount(map);
    map.fits.length = 0;
    map.calls.length = 0;

    mapRect = rect(0, 0, 1100, 700);
    window.dispatchEvent(new Event("resize"));
    map.emit("remove");
    expect(frames[0], "map removal cancels its scheduled camera work").toBeNull();
    flushFrames();

    expect(map.fits).toHaveLength(0);
    expect(map.calls).toEqual([]);
  });

  it("makes no call on a map that was already removed", () => {
    const map = new FakeMap(container);
    mount(map);
    map.emit("remove");
    map.calls.length = 0;

    mounted?.cleanup();
    mounted = null;

    expect(map.calls).toEqual([]);
    expect(map.listeners.get("remove")?.size).toBe(0);
  });
});
