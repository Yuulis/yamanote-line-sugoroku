import { Map as MapLibreMap, type MapOptions } from "maplibre-gl";
import type { ClearRoute } from "../game/clearResult";
import { buildClearRouteGeoJson, clearRouteFinish } from "../game/clearRoute";
import { applyClearRouteLayers } from "./clearRouteLayers";
import { CC_BY_LICENSE_NAME, CC_BY_URL } from "./attribution";
import { applyQuietBasemap } from "./basemapStyle";
import { drawCredits, drawGoals, drawResultCard, drawStops, ROUTE_IMAGE_CARD, type Point, type RouteImageCardInput, type StationMark } from "./routeImageCard";
import { MAP_CENTER, MAP_CREDITS, MAP_MAX_ZOOM, MAP_MIN_ZOOM, MAP_STYLE_URL } from "./mapConfig";

export const ROUTE_IMAGE_WIDTH = 1200;
export const ROUTE_IMAGE_HEIGHT = 675;
export const ROUTE_IMAGE_TIMEOUT_MS = 15_000;
export const ROUTE_IMAGE_FILENAME = "yamanote-sugoroku-route.png";

/** Room for the station marks and, below, for the credits. The card takes the left side. */
export const ROUTE_IMAGE_FIT_PADDING = {
  top: 36, right: 44, bottom: 96, left: ROUTE_IMAGE_CARD.left + ROUTE_IMAGE_CARD.width + 36,
} as const;
const OSM_CREDIT = "© OpenStreetMap contributors (openstreetmap.org/copyright)";

export interface RouteImageRailwayCredit {
  readonly source: string;
  readonly licenseName: string;
  readonly licenseUrl: string | null;
}

export interface RouteImageInput extends RouteImageCardInput {
  readonly route: ClearRoute;
  /** Raster wordmark of the edition; the title is written out when it is absent or does not load. */
  readonly logoUrl: string | null;
  readonly railwayCredit: RouteImageRailwayCredit;
}

/** Narrow view of MapLibre used by the exporter; tests supply the same event and rendering surface. */
export type ExportMap = Pick<
  MapLibreMap,
  | "on"
  | "off"
  | "getCanvas"
  | "getStyle"
  | "getSource"
  | "getLayer"
  | "addSource"
  | "addLayer"
  | "removeLayer"
  | "removeSource"
  | "setPaintProperty"
  | "setLayoutProperty"
  | "setFilter"
  | "fitBounds"
  | "project"
  | "triggerRepaint"
  | "redraw"
  | "remove"
>;

export interface ExportMapFactory {
  create(container: HTMLElement, options: Omit<MapOptions, "container">): ExportMap;
}

export interface RouteImageDependencies {
  readonly mapFactory: ExportMapFactory;
  readonly createCanvas: (width: number, height: number) => HTMLCanvasElement;
  readonly loadImage: (url: string) => Promise<CanvasImageSource>;
}

export interface PreparedRouteImage {
  readonly blob: Blob;
  readonly file: File;
  readonly url: string;
  readonly filename: string;
}

export type RouteImageState =
  | { readonly kind: "unavailable" | "pending" | "failed" }
  | { readonly kind: "ready"; readonly image: PreparedRouteImage };

export const browserRouteImageDependencies: RouteImageDependencies = {
  mapFactory: {
    create: (container, options) => new MapLibreMap({ ...options, container }),
  },
  createCanvas: (width, height) => {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    return canvas;
  },
  loadImage: async (url) => {
    const image = new Image();
    image.src = url;
    await image.decode();
    return image;
  },
};

function railwayCreditText(credit: RouteImageRailwayCredit): string {
  const uri = credit.licenseName === CC_BY_LICENSE_NAME ? CC_BY_URL : credit.licenseUrl;
  const license = uri ? `${credit.licenseName} ${uri}` : credit.licenseName;
  return `鉄道データ: ${credit.source}（${license}）`;
}

function creditLines(input: RouteImageInput): readonly string[] {
  const mapCredits: string[] = MAP_CREDITS.map(({ label }) => label === "© OpenStreetMap contributors" ? OSM_CREDIT : label);
  return [mapCredits.join("　"), railwayCreditText(input.railwayCredit)];
}

/** Stations where a turn ended, once each. The start and goal station gets its own mark. */
function turnStops(route: ClearRoute): readonly (readonly [number, number])[] {
  const stops = new Map<string, readonly [number, number]>();
  for (const { destination } of route.turnSpans) {
    if (destination) stops.set(destination.join(), [destination[0], destination[1]]);
  }
  return [...stops.values()];
}

function composeImage(context: CanvasRenderingContext2D, input: RouteImageInput, project: (position: readonly [number, number]) => Point, logo: CanvasImageSource | null): void {
  drawStops(context, turnStops(input.route).map(project));
  const start = input.route.steps[0]?.points[0];
  const finish = clearRouteFinish(input.route);
  const marks: StationMark[] = [];
  if (input.finishName !== null && finish) marks.push({ point: project([finish[0], finish[1]]), name: input.finishName });
  if (start) {
    marks.push({ point: project([start[0], start[1]]), name: input.finishName === null ? input.goalName : `出発：${input.goalName}` });
  }
  const canvas = { width: ROUTE_IMAGE_WIDTH, height: ROUTE_IMAGE_HEIGHT };
  drawGoals(context, marks, canvas, drawCredits(context, creditLines(input), canvas));
  drawResultCard(context, input, logo);
}

function exportError(reason: unknown): Error {
  if (reason instanceof Error) return reason;
  if (typeof reason === "string" && reason !== "") return new Error(reason);
  return new Error("MapLibre route image export failed");
}

function abortError(): Error {
  const error = new Error("Route image export was aborted");
  error.name = "AbortError";
  return error;
}

function combineErrors(errors: readonly Error[]): Error | null {
  if (errors.length === 0) return null;
  if (errors.length === 1) return errors[0] ?? null;
  return new AggregateError(errors, "Route image export cleanup failed");
}

function mapOn(map: ExportMap, event: "error" | "style.load" | "idle", listener: (event?: unknown) => void): void {
  map.on(event as never, listener as never);
}

function mapOff(map: ExportMap, event: "error" | "style.load" | "idle", listener: (event?: unknown) => void): void {
  map.off(event as never, listener as never);
}

/** Render the verified, complete route on a disposable 1200×675 MapLibre canvas and encode a PNG. */
export function renderRouteImage(
  input: RouteImageInput,
  signal: AbortSignal,
  dependencies: RouteImageDependencies = browserRouteImageDependencies,
): Promise<Blob> {
  if (signal.aborted) return Promise.reject(abortError());

  return new Promise<Blob>((resolve, reject) => {
    let container: HTMLDivElement | null = null;
    let imageCanvas: HTMLCanvasElement | null = null;
    let context: CanvasRenderingContext2D | null = null;
    let map: ExportMap | null = null;
    let setupComplete = false;
    /** undefined while the wordmark is loading, null when the card writes the title instead. */
    let logo: CanvasImageSource | null | undefined = input.logoUrl === null ? null : undefined;
    let idleArmed = false;
    let captureStarted = false;
    let settled = false;
    let cleaned = false;
    let idleListener: ((event?: unknown) => void) | null = null;
    let timeout: ReturnType<typeof setTimeout> | null = null;
    let contextLostListener: ((event: Event) => void) | null = null;

    const releaseContainer = (): Error[] => {
      const currentContainer = container;
      if (!currentContainer) return [];
      container = null;
      if (!currentContainer.parentNode) return [];
      try {
        currentContainer.parentNode.removeChild(currentContainer);
        return [];
      } catch (error) {
        return [exportError(error)];
      }
    };

    const releaseMap = (): Error[] => {
      const currentMap = map;
      map = null;
      const cleanupErrors: Error[] = [];
      if (currentMap) {
        const onError = handleMapError;
        const onStyleLoad = handleStyleLoad;
        try { mapOff(currentMap, "error", onError); } catch (error) { cleanupErrors.push(exportError(error)); }
        try { mapOff(currentMap, "style.load", onStyleLoad); } catch (error) { cleanupErrors.push(exportError(error)); }
        if (idleListener) {
          try { mapOff(currentMap, "idle", idleListener); } catch (error) { cleanupErrors.push(exportError(error)); }
          idleListener = null;
        }
        if (contextLostListener) {
          try { currentMap.getCanvas().removeEventListener("webglcontextlost", contextLostListener); }
          catch (error) { cleanupErrors.push(exportError(error)); }
          contextLostListener = null;
        }
        try { currentMap.remove(); } catch (error) { cleanupErrors.push(exportError(error)); }
      }
      return [...cleanupErrors, ...releaseContainer()];
    };

    const cleanup = (): Error[] => {
      if (cleaned) return [];
      cleaned = true;
      if (timeout !== null) clearTimeout(timeout);
      timeout = null;
      signal.removeEventListener("abort", handleAbort);
      const cleanupErrors = releaseMap();
      if (imageCanvas) {
        try {
          imageCanvas.width = 0;
          imageCanvas.height = 0;
        } catch (error) {
          cleanupErrors.push(exportError(error));
        }
      }
      imageCanvas = null;
      context = null;
      return cleanupErrors;
    };

    const settle = (blob: Blob | null, error: Error | null): void => {
      if (settled) return;
      settled = true;
      const cleanupErrors = cleanup();
      const allErrors = error === null ? cleanupErrors : [error, ...cleanupErrors];
      const finalError = combineErrors(allErrors);
      if (finalError) {
        reject(finalError);
        return;
      }
      if (!blob) {
        reject(new Error("PNG encoding returned no image"));
        return;
      }
      resolve(blob);
    };

    const fail = (reason: unknown): void => settle(null, exportError(reason));

    const handleAbort = (): void => settle(null, abortError());
    const handleTimeout = (): void => fail(new Error(`Route image export timed out after ${ROUTE_IMAGE_TIMEOUT_MS / 1000} seconds`));
    const handleContextLost = (): void => fail(new Error("WebGL context was lost during route image export"));
    const handleMapError = (event?: unknown): void => {
      const reason = typeof event === "object" && event !== null && "error" in event
        ? (event as { error?: unknown }).error
        : undefined;
      fail(reason ?? new Error("MapLibre reported a resource error during route image export"));
    };

    const handleIdle = (): void => {
      if (settled || !setupComplete || !idleArmed || captureStarted || logo === undefined || !map || !imageCanvas || !context) return;
      captureStarted = true;
      try {
        map.redraw();
        const mapCanvas = map.getCanvas();
        if (mapCanvas.width !== ROUTE_IMAGE_WIDTH || mapCanvas.height !== ROUTE_IMAGE_HEIGHT) {
          throw new Error(`Export map canvas has unexpected size ${mapCanvas.width}×${mapCanvas.height}`);
        }
        context.fillStyle = "#ffffff";
        context.fillRect(0, 0, ROUTE_IMAGE_WIDTH, ROUTE_IMAGE_HEIGHT);
        context.drawImage(mapCanvas, 0, 0);
        const exportMap = map;
        composeImage(context, input, ([longitude, latitude]) => exportMap.project([longitude, latitude]), logo);
        const mapCleanupError = combineErrors(releaseMap());
        if (mapCleanupError) throw mapCleanupError;
        imageCanvas.toBlob((blob) => {
          if (settled) return;
          if (!blob || blob.size === 0) {
            fail(new Error("PNG encoding returned an empty image"));
            return;
          }
          settle(blob, null);
        }, "image/png");
      } catch (error) {
        fail(error);
      }
    };

    const handleStyleLoad = (): void => {
      if (settled || setupComplete || !map) return;
      try {
        applyQuietBasemap(map);
        const added = applyClearRouteLayers(map as MapLibreMap, buildClearRouteGeoJson(input.route));
        if (!added) throw new Error("The export map style is not ready for the clear route");
        const [[southWestLongitude, southWestLatitude], [northEastLongitude, northEastLatitude]] = input.route.bounds;
        map.fitBounds([[southWestLongitude, southWestLatitude], [northEastLongitude, northEastLatitude]], {
          padding: { ...ROUTE_IMAGE_FIT_PADDING },
          duration: 0,
          maxZoom: MAP_MAX_ZOOM,
        });
        setupComplete = true;
        idleListener = handleIdle;
        mapOn(map, "idle", handleIdle);
        idleArmed = true;
        map.triggerRepaint();
      } catch (error) {
        fail(error);
      }
    };

    /** A wordmark that fails to load does not cost the image. The repaint brings the idle event the capture waits for. */
    const handleLogo = (loaded: CanvasImageSource | null): void => {
      logo = loaded;
      if (!settled && idleArmed) map?.triggerRepaint();
    };

    try {
      timeout = setTimeout(handleTimeout, ROUTE_IMAGE_TIMEOUT_MS);
      signal.addEventListener("abort", handleAbort, { once: true });
      if (signal.aborted) {
        handleAbort();
        return;
      }

      container = document.createElement("div");
      container.className = "route-image-export-container";
      container.setAttribute("aria-hidden", "true");
      Object.assign(container.style, {
        position: "fixed",
        left: "-1300px",
        top: "0",
        width: `${ROUTE_IMAGE_WIDTH}px`,
        height: `${ROUTE_IMAGE_HEIGHT}px`,
        overflow: "hidden",
        pointerEvents: "none",
      });
      document.body.appendChild(container);
      imageCanvas = dependencies.createCanvas(ROUTE_IMAGE_WIDTH, ROUTE_IMAGE_HEIGHT);
      imageCanvas.width = ROUTE_IMAGE_WIDTH;
      imageCanvas.height = ROUTE_IMAGE_HEIGHT;
      context = imageCanvas.getContext("2d");
      if (!context) throw new Error("A 2D canvas context is unavailable for route image export");

      map = dependencies.mapFactory.create(container, {
        style: MAP_STYLE_URL,
        center: MAP_CENTER,
        zoom: 8,
        minZoom: MAP_MIN_ZOOM,
        maxZoom: MAP_MAX_ZOOM,
        pixelRatio: 1,
        interactive: false,
        fadeDuration: 0,
        attributionControl: false,
        canvasContextAttributes: { preserveDrawingBuffer: true },
      });
      const onError = handleMapError;
      const onStyleLoad = handleStyleLoad;
      mapOn(map, "error", onError);
      contextLostListener = handleContextLost;
      map.getCanvas().addEventListener("webglcontextlost", handleContextLost);
      mapOn(map, "style.load", onStyleLoad);
      if (input.logoUrl !== null) dependencies.loadImage(input.logoUrl).then(handleLogo, () => handleLogo(null));
    } catch (error) {
      fail(error);
    }
  });
}
