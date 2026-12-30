import {
  AttributionControl,
  Map as MapLibreMap,
  NavigationControl,
  Popup,
} from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import "./maplibreWorker";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { MutableRefObject, RefObject } from "react";
import type { RailwayData } from "../../data/loaders";
import type { Position } from "../../types/data";
import type { LivePosition } from "../game/animation/livePosition";
import type { PresentationResolver } from "../game/presentationResolver";
import { ATTRIBUTION_SELECTOR, buildDataAttribution, foldAttributionLater, watchCompactAttribution } from "./attribution";
import { exposeMapForE2E } from "./e2eHook";
import { MapOverviewControls } from "./MapOverviewControls";
import { lineBadgeFor, type LineBadgeModel } from "../game/lineBadge";
import { DEFAULT_GAME_CONFIG } from "../game/gameConfig";
import { indexServiceGeometry } from "./serviceGeometry";
import { buildMapPresentationIndex } from "./mapPresentation";
import { useClearNetworkVisibility } from "./clearNetworkVisibility";
import { goalTrackServiceIds, isLineSet, type GoalTrack } from "./goalTrack";
import { buildLineColorExpression } from "./lineColor";
import { useVisibleLineGroupIds } from "./lineVisibilityStore";
import {
  initialOverviewServices,
  isUserCameraEvent,
  USER_CAMERA_EVENTS,
} from "./camera";
import {
  MAP_CENTER,
  MAP_MAX_ZOOM,
  MAP_MIN_ZOOM,
  MAP_STYLE_URL,
  MAP_ZOOM,
  PHONE_PORTRAIT_MEDIA_QUERY,
  SHORT_SIDE_PANEL_MEDIA_QUERY,
  SOURCE_IDS,
  FALLBACK_LINE_COLOR,
  isBasemapError,
  isLoadedBasemapTile,
} from "./mapConfig";
import {
  addRailwayLayers,
  changeGoalTrack,
  setBackgroundFocus,
  type MapProgress,
  type SegmentFlashRequest,
  updateCompletedSegments,
  updateCurrentPosition,
  updateGoalStation,
  updateHighlightedService,
} from "./railwayLayers";
import {
  applyBasemapLabelFocus,
  BASEMAP_ICON_OPACITY_FACTOR,
  BASEMAP_TEXT_OPACITY_FACTOR,
  buildBasemapLabelPatches,
  type BasemapOpacityPatch,
} from "./basemapLabels";
import { applyQuietBasemap } from "./basemapStyle";
import { createHeadingMarker, type HeadingMarkerController } from "./headingMarker";
import {
  cameraLayoutKey,
  fitAdjustmentPreview,
  fitNetworkOverview,
  recentre,
  useCameraLayoutObserver,
  ZERO_MAP_PADDING,
} from "./railwayMapCamera";
import {
  type AdjustmentCandidate,
  mountAdjustmentCallouts,
} from "./rollAdjustmentPreview";
import { bindStationInteractions } from "./stationInteraction";
import { createStationPopupContent } from "./stationPopup";
import { trackException } from "../analytics/analytics";
import type { ClearRoute } from "../game/clearResult";
import type { ClearReplayStore } from "../game/clearReplayStore";
import { useClearRouteMap } from "./useClearRouteMap";
import { useClearReplayCamera } from "./useClearReplayCamera";
import { useClearMapInteraction } from "./useClearMapInteraction";
import { createPositionMarker, type ReplayMarkerController, shouldShowGameplayPosition } from "./clearReplayMarker";
import { useSegmentFlash } from "./useSegmentFlash";
import { useTitleMap } from "./useTitleMap";
import { useLotteryCandidateOverlay } from "./useLotteryCandidateOverlay";
import { mountGoalCallout, type GoalCalloutController } from "./goalCallout";
import { CorridorOffsetLoader, createCorridorOffsetWorkerDeriver } from "./corridorOffsetDeriver";
import { applyCorridorOffsetsToMap } from "./corridorOffsetMap";

const E2E_METRICS_ENABLED = import.meta.env.MODE === "e2e";

export interface MapFollow {
  enabled: boolean;
  /** Jump instead of gliding: every animation frame, or reduced motion. */
  immediate: boolean;
  /** Called when the user moves the camera, so following can be switched off. */
  onUserCameraMove: () => void;
  /** Called after an explicit current-marker recenter to resume stored following. */
  onResumeFollowing?: () => void;
  /** Snapshot and restore the owning follow state around an adjustment decision. */
  onAdjustmentPreviewOpen?: () => void;
  onAdjustmentPreviewClose?: () => void;
}

interface RailwayMapProps {
  data: RailwayData;
  /** Selects which screen owns the map camera. */
  mode?: RailwayMapMode;
  /** Resolver from the already-validated gameplay network, when available. */
  presentation?: PresentationResolver;
  /** Game progress to draw; omitted when no game is running. */
  progress?: MapProgress;
  /** Reveal-gated heading from the shared turn display. */
  markerBearing?: number | null;
  /** Reveal-gated goal station id from the shared turn display; null/omitted clears the ring. */
  goalStationId?: string | null;
  /** Reveal-gated landings of the open roll-adjustment decision; empty/omitted shows no callouts. */
  adjustmentCandidates?: readonly AdjustmentCandidate[];
  /** Reveal-gated service candidates during the lottery flip and settle. */
  lotteryCandidateServiceIds?: readonly string[];
  /** The presented arrival's flash of newly completed target segments; null/omitted clears the flash layer. */
  segmentFlash?: SegmentFlashRequest | null;
  /** Per-frame marker position of a running move; overrides the progress position once set. */
  livePosition?: LivePosition;
  follow?: MapFollow;
  /** Session identity for rebinding layout observation when the panel is replaced. */
  panelKey?: number;
  /** New/resumed turn-0 session: fit the entire network even on a reused map. */
  overviewKey?: number;
  /** Remove map controls from keyboard and assistive technology while another screen is active. */
  inert?: boolean;
  /** The published clear's travelled route, drawn and framed in clear mode; null when it could not be verified. */
  clearRoute?: ClearRoute | null;
  /** Generation of the published clear; a new publication frames the route again. */
  clearRouteKey?: number;
  /** The clear card, so the route is framed in the map area it leaves open. */
  clearCardRef?: RefObject<HTMLElement | null>;
  /** Store drives partial route frames imperatively while the map remains outside React state. */
  clearReplayStore?: ClearReplayStore;
  /** The edition's loop: its middle slot on shared tracks and the first view depend on it, so a change rebuilds the map. */
  targetServiceId?: string;
  /** The lines of the goal in play; the loop when omitted. Changing it restyles the map in place. */
  goalTrack?: GoalTrack;
  /** Mark and name of the goal on the button that shows its lines. */
  goalBadge?: LineBadgeModel;
  /** The station the title pins on the loop. */
  startStationId?: string;
  /** The title ticket, so the loop is framed in the map area it leaves open; null while rules or credits show. */
  titleTicket?: HTMLElement | null;
  minZoom?: number;
  /** Other pieces are put on the map: it is handed over as soon as it has its layers, and the own piece lies above them. */
  onSharedMap?: (map: MapLibreMap | null) => void;
}

export type RailwayMapMode = "title" | "game" | "clear";

const subscribeToNoReplayPhase = (_listener: () => void): (() => void) => () => {};
const getIdleReplayPhase = (): "idle" => "idle";

const NO_LIVE_POSITION: LivePosition = {
  subscribe: () => () => {},
  get: () => null,
};

function attributionPosition(atTop: boolean): "top-left" | "bottom-right" {
  return atTop ? "top-left" : "bottom-right";
}

/**
 * Phones and short landscape: the panel covers the bottom (or the bottom-left
 * and centre), so the attribution goes top-left and starts collapsed.
 */
function usesCompactAttribution(): boolean {
  return typeof window !== "undefined" && typeof window.matchMedia === "function" &&
    (window.matchMedia(PHONE_PORTRAIT_MEDIA_QUERY).matches || window.matchMedia(SHORT_SIDE_PANEL_MEDIA_QUERY).matches);
}

function attachStationPopup(
  map: MapLibreMap,
  isClearMode: () => boolean,
  popupRef: MutableRefObject<Popup | null>,
): void {
  bindStationInteractions(map, ({ name, lineNames, lngLat }) => {
    if (isClearMode()) return;
    // Kept so entering the clear screen can close a popup left open from gameplay.
    popupRef.current = new Popup({ closeButton: true })
      .setLngLat(lngLat)
      .setDOMContent(createStationPopupContent(name, lineNames))
      .addTo(map);
  });
}

/**
 * MapLibre throws from its constructor when no WebGL2 context can be created.
 * Returning null lets the game carry on without a map instead of unmounting
 * the whole React tree.
 */
function createMap(container: HTMLElement, minZoom: number): MapLibreMap | null {
  try {
    return new MapLibreMap({
      container,
      style: MAP_STYLE_URL,
      center: MAP_CENTER,
      zoom: MAP_ZOOM,
      minZoom,
      maxZoom: MAP_MAX_ZOOM,
      attributionControl: false,
    });
  } catch (error) {
    console.warn("Map unavailable: could not create the map.", error);
    return null;
  }
}

function navigationControlsContainFocus(mapContainer: HTMLElement | null): boolean {
  const focusedElement = document.activeElement;
  if (!mapContainer || !(focusedElement instanceof HTMLElement)) return false;
  const zoomGroup = mapContainer.querySelector(".maplibregl-ctrl-zoom");
  const overview = mapContainer.parentElement?.querySelector(".map-overview");
  return Boolean(zoomGroup?.contains(focusedElement) || overview?.contains(focusedElement));
}

const NO_ADJUSTMENT_CANDIDATES: readonly AdjustmentCandidate[] = [];

export function RailwayMap({ data, mode = "game", presentation, progress, markerBearing: displayedBearing, goalStationId = null, adjustmentCandidates = NO_ADJUSTMENT_CANDIDATES, lotteryCandidateServiceIds, segmentFlash = null, livePosition = NO_LIVE_POSITION, follow, panelKey, overviewKey, inert = false, clearRoute = null, clearRouteKey, clearCardRef, clearReplayStore, targetServiceId = DEFAULT_GAME_CONFIG.targetServiceId, goalTrack = targetServiceId, goalBadge, startStationId = DEFAULT_GAME_CONFIG.startStationId, titleTicket = null, minZoom = MAP_MIN_ZOOM, onSharedMap }: RailwayMapProps) {
  const services = data.services.ok ? data.services.value.services : [];
  const lines = data.services.ok ? data.services.value.lines : [];
  const segments = data.segments.ok ? data.segments.value : [];
  const canonicalGeometry = data.geometry.ok ? data.geometry.value : undefined;
  const uiPresentation = data.manifest.ok ? data.manifest.value.uiPresentation : undefined;
  const selectedGroupIds = useVisibleLineGroupIds();
  const serviceGeometry = useMemo(
    () => indexServiceGeometry(data.segments.ok ? data.segments.value : []), [data.segments],
  );
  const mapPresentationIndex = useMemo(
    () => buildMapPresentationIndex(services, segments, uiPresentation, lines),
    [services, segments, uiPresentation, lines],
  );
  const initialServices = useMemo(
    () => initialOverviewServices(services, targetServiceId),
    [services, targetServiceId],
  );
  const goalServices = useMemo(() => {
    const ids = new Set(goalTrackServiceIds(goalTrack));
    return services.filter((service) => ids.has(service.id));
  }, [services, goalTrack]);
  const goalTrackRef = useRef(goalTrack);
  goalTrackRef.current = goalTrack;
  /** The goal the map's layers were last built for. */
  const drawnGoalTrackRef = useRef(goalTrack);
  const goalPosition = useMemo(() => {
    if (!goalStationId || !data.stations.ok) return null;
    return data.stations.value.find((station) => station.id === goalStationId)?.coordinates ?? null;
  }, [data.stations, goalStationId]);
  const containerRef = useRef<HTMLDivElement>(null);
  const goalCalloutRef = useRef<GoalCalloutController | null>(null);
  const [styleFailed, setStyleFailed] = useState(false);
  const restoreFocusAfterMapFailureRef = useRef(false);
  // The browser cannot create a WebGL2 context: no map can ever be shown here.
  const [unsupported, setUnsupported] = useState(false);
  const [attempt, setAttempt] = useState(0);
  // The map instance once its layers exist, so progress can be applied to it.
  const [loadedMap, setLoadedMap] = useState<MapLibreMap | null>(null);
  const attemptRef = useRef(attempt);
  attemptRef.current = attempt;
  const modeRef = useRef(mode);
  const stationPopupRef = useRef<Popup | null>(null);
  modeRef.current = mode;
  const headingMarkerRef = useRef<HeadingMarkerController | null>(null);
  const positionMarkerRef = useRef<ReplayMarkerController | null>(null);
  // Bumped when a replaced style forced the layers to be re-added, so the
  // progress and visibility effects below apply their state to them again.
  const [layersRevision, setLayersRevision] = useState(0);
  const basemapLabelPatchesRef = useRef<readonly BasemapOpacityPatch[]>([]);
  const [cameraLayoutRevision, setCameraLayoutRevision] = useState(0);
  // Set synchronously by a user camera gesture, before React re-renders with
  // following off, so no queued follow update can cancel the gesture.
  const userMovedRef = useRef(false);
  const previewCameraOverrideRef = useRef(false);
  const previewActiveRef = useRef(false);
  const previousPreviewActiveRef = useRef(false);
  const onUserCameraMoveRef = useRef(follow?.onUserCameraMove);
  const adjustmentPreviewCallbacksRef = useRef({
    onOpen: follow?.onAdjustmentPreviewOpen,
    onClose: follow?.onAdjustmentPreviewClose,
  });
  useEffect(() => {
    onUserCameraMoveRef.current = follow?.onUserCameraMove;
    adjustmentPreviewCallbacksRef.current = {
      onOpen: follow?.onAdjustmentPreviewOpen,
      onClose: follow?.onAdjustmentPreviewClose,
    };
  });

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const customAttribution = data.manifest.ok
      ? buildDataAttribution(data.manifest.value)
      : undefined;
    const map = createMap(container, minZoom);
    if (!map) {
      setUnsupported(true);
      trackException("webgl2_unavailable", false);
      return;
    }
    const corridorOffsetLoader = new CorridorOffsetLoader(() => {
      if (E2E_METRICS_ENABLED && new URLSearchParams(window.location.search).get("disableCorridorOffsets") === "1") {
        return null;
      }
      return createCorridorOffsetWorkerDeriver();
    });
    let mapPublishedAt: number | null = null;
    let firstMapPaintAt: number | null = null;
    let styleLifetime = new AbortController();
    let corridorBlobUrl: { blob: Blob; url: string } | null = null;
    const blobUrlFor = (blob: Blob): string => {
      if (corridorBlobUrl?.blob === blob) return corridorBlobUrl.url;
      // A new payload can only replace the old URL after its style was removed.
      if (corridorBlobUrl) URL.revokeObjectURL(corridorBlobUrl.url);
      const url = URL.createObjectURL(blob);
      corridorBlobUrl = { blob, url };
      return url;
    };
    const releaseBlobUrl = (blob: Blob, url: string): void => {
      if (corridorBlobUrl?.blob !== blob || corridorBlobUrl.url !== url) return;
      corridorBlobUrl = null;
      URL.revokeObjectURL(url);
    };
    setUnsupported(false);
    // On phones and short landscape the control panel covers the bottom edge,
    // so the attribution goes to the top where it stays readable (spec 6.2) and
    // starts collapsed (one tap opens the full credit). Elsewhere the full credit
    // sits bottom-right and folds to the same toggle after a few seconds. The corner follows the
    // media queries so a resize or rotation never leaves it under the panel; a
    // reattached control is a fresh container, so it is watched again.
    const attributionControl = new AttributionControl({ compact: true, customAttribution });
    let attributionAtTop = usesCompactAttribution();
    let stopAttribution: (() => void) | null = null;
    const unwatchAttribution = (): void => {
      stopAttribution?.();
      stopAttribution = null;
    };
    const watchAttribution = (atTop: boolean): void => {
      const element = container.querySelector<HTMLElement>(ATTRIBUTION_SELECTOR);
      if (element) stopAttribution = atTop ? watchCompactAttribution(element) : foldAttributionLater(element);
    };
    map.addControl(attributionControl, attributionPosition(attributionAtTop));
    watchAttribution(attributionAtTop);
    const attributionQueries = typeof window.matchMedia === "function"
      ? [window.matchMedia(PHONE_PORTRAIT_MEDIA_QUERY), window.matchMedia(SHORT_SIDE_PANEL_MEDIA_QUERY)]
      : [];
    const onAttributionQueryChange = () => {
      const atTop = usesCompactAttribution();
      if (atTop === attributionAtTop) return;
      attributionAtTop = atTop;
      unwatchAttribution();
      map.removeControl(attributionControl);
      map.addControl(attributionControl, attributionPosition(atTop));
      watchAttribution(atTop);
    };
    for (const query of attributionQueries) query.addEventListener("change", onAttributionQueryChange);
    // A failed style or startup tile error is fatal until "load" AND a loaded basemap
    // tile: "load" also fires when every tile errored. Later tile errors are tolerated.
    let basemapLoaded = false;
    let startupBasemapFailed = false;
    let sawBasemapTile = false;
    let layersReady = false;
    let active = true;
    const effectAttempt = attempt;
    map.on("error", (event) => {
      if (!active || attemptRef.current !== effectAttempt) return;
      if (!basemapLoaded && isBasemapError(event)) {
        startupBasemapFailed = true;
        restoreFocusAfterMapFailureRef.current ||= navigationControlsContainFocus(containerRef.current);
        setStyleFailed(true);
        trackException("map_style_or_tile_failure", false);
      }
    });
    const clearBasemapFailure = (): void => {
      if (!startupBasemapFailed || !basemapLoaded || !sawBasemapTile) return;
      startupBasemapFailed = false;
      restoreFocusAfterMapFailureRef.current = false;
      setStyleFailed(false);
      const retryButton = document.querySelector<HTMLButtonElement>(".map-error[role='alert'] button");
      if (retryButton && document.activeElement === retryButton) {
        const panel = document.querySelector<HTMLElement>(".game-panel");
        if (panel) {
          if (!panel.hasAttribute("tabindex")) panel.tabIndex = -1;
          panel.focus();
        }
      }
    };
    map.on("sourcedata", (event) => {
      if (!active || attemptRef.current !== effectAttempt || sawBasemapTile || !isLoadedBasemapTile(event)) return;
      sawBasemapTile = true;
      clearBasemapFailure();
    });
    map.once("load", () => {
      if (!active || attemptRef.current !== effectAttempt) return;
      basemapLoaded = true;
      clearBasemapFailure();
    });
    map.on("render", () => {
      if (E2E_METRICS_ENABLED && layersReady && firstMapPaintAt === null) {
        firstMapPaintAt = performance.now();
        performance.mark("map-first-paint");
      }
    });
    // The railway layers need only the parsed style, not the basemap tiles, so
    // they are added on "style.load" while the basemap is still loading.
    let initialised = false;
    map.on("style.load", () => {
      // A replaced style drops custom layers; never add them twice.
      if (map.getSource(SOURCE_IDS.currentPosition)) return;
      styleLifetime.abort();
      const lifetime = styleLifetime = new AbortController();
      applyQuietBasemap(map);
      // Capture this style's own values before railway station labels are added.
      // Reloads replace this baseline, so opacity never compounds across styles.
      basemapLabelPatchesRef.current = buildBasemapLabelPatches(map.getStyle().layers, {
        text: BASEMAP_TEXT_OPACITY_FACTOR,
        icon: BASEMAP_ICON_OPACITY_FACTOR,
      });
      const cachedOffsets = canonicalGeometry && corridorOffsetLoader.cached(canonicalGeometry, targetServiceId);
      const cachedGeometry = cachedOffsets ? cachedOffsets.geoJson : undefined;
      const initialCorridorData = cachedGeometry instanceof Blob ? blobUrlFor(cachedGeometry) : cachedGeometry;
      addRailwayLayers(map, {
        stations: data.stations.ok ? data.stations.value : undefined,
        services: data.services.ok ? data.services.value.services : undefined,
        geometry: canonicalGeometry,
        corridorGeometry: initialCorridorData,
        lines: data.services.ok ? data.services.value.lines : undefined,
        goalTrack: goalTrackRef.current,
        focusBackground: modeRef.current !== "title",
        presentation,
        presentationIndex: mapPresentationIndex,
      });
      drawnGoalTrackRef.current = goalTrackRef.current;
      if (canonicalGeometry) {
        corridorOffsetLoader.request(canonicalGeometry, targetServiceId, (result, requestId) => {
          const request = { requestId, geometry: canonicalGeometry, targetServiceId };
          return applyCorridorOffsetsToMap(map, canonicalGeometry, result, request, {
            signal: lifetime.signal,
            alreadyRegistered: cachedOffsets === result,
            isCurrent: () => active
              && attemptRef.current === effectAttempt
              && !lifetime.signal.aborted
              && corridorOffsetLoader.isCurrent(request),
            ...(E2E_METRICS_ENABLED ? {
              mapPublishedAt: () => mapPublishedAt,
              firstMapPaintAt: () => firstMapPaintAt,
            } : {}),
            blobUrlFor,
            releaseBlobUrl,
          });
        });
      }
      if (initialised) {
        setLayersRevision((revision) => revision + 1);
        return;
      }
      initialised = true;
      layersReady = true;
      attachStationPopup(map, () => modeRef.current === "clear", stationPopupRef);
      for (const type of USER_CAMERA_EVENTS) {
        map.on(type, (event: { originalEvent?: unknown }) => {
          if (!isUserCameraEvent(event)) return;
          userMovedRef.current = true;
          if (previewActiveRef.current) previewCameraOverrideRef.current = true;
          onUserCameraMoveRef.current?.();
        });
      }
      setLoadedMap(map);
      exposeMapForE2E(map);
      if (E2E_METRICS_ENABLED) mapPublishedAt ??= performance.now();
    });

    return () => {
      active = false;
      styleLifetime.abort();
      corridorOffsetLoader.dispose();
      for (const query of attributionQueries) query.removeEventListener("change", onAttributionQueryChange);
      unwatchAttribution();
      exposeMapForE2E(null);
      setLoadedMap(null);
      map.remove();
      if (corridorBlobUrl) releaseBlobUrl(corridorBlobUrl.blob, corridorBlobUrl.url);
    };
  }, [data, attempt, targetServiceId, minZoom, initialServices, presentation, mapPresentationIndex]);

  // Declared before every effect that styles the goal's layers, so those run again on the new ones.
  useEffect(() => {
    if (!loadedMap || drawnGoalTrackRef.current === goalTrack) return;
    drawnGoalTrackRef.current = goalTrack;
    changeGoalTrack(loadedMap, {
      stations: data.stations.ok ? data.stations.value : undefined, services, presentation,
      presentationIndex: mapPresentationIndex, goalTrack,
    });
  }, [loadedMap, goalTrack, data.stations, services, presentation, mapPresentationIndex]);

  const completedFeatureIds = progress?.completedFeatureIds;
  const backgroundFocused = mode !== "title";
  useLayoutEffect(() => {
    if (loadedMap) setBackgroundFocus(loadedMap, backgroundFocused);
  }, [loadedMap, layersRevision, backgroundFocused]);
  const basemapLabelsFocused = mode !== "title";
  useLayoutEffect(() => {
    if (loadedMap) applyBasemapLabelFocus(loadedMap, basemapLabelPatchesRef.current, basemapLabelsFocused);
  }, [loadedMap, layersRevision, basemapLabelsFocused]);

  useClearMapInteraction(loadedMap, mode === "clear", stationPopupRef);

  // Only this component re-renders on animation frames, not the game UI.
  const framePosition = useSyncExternalStore(livePosition.subscribe, livePosition.get, livePosition.get);
  const replayPhase = useSyncExternalStore(
    clearReplayStore?.subscribePhase ?? subscribeToNoReplayPhase,
    clearReplayStore?.getPhase ?? getIdleReplayPhase,
    clearReplayStore?.getPhase ?? getIdleReplayPhase,
  );
  const position = framePosition ?? progress?.currentPosition ?? null;
  // Keyed by content: the list is rebuilt on every hop of a move but only
  // changes when a segment is finished, so the filters are set that often.
  const completedKey = completedFeatureIds?.join("\n");
  const markerBearing = displayedBearing ?? null;
  const hideGameplayPosition = !shouldShowGameplayPosition(mode, replayPhase);
  const displayedPosition = hideGameplayPosition ? null : position;
  const previewOpen = adjustmentCandidates.length > 0;
  const previewActive = mode === "game" && previewOpen;
  previewActiveRef.current = previewActive;
  useEffect(() => {
    const wasActive = previousPreviewActiveRef.current;
    if (previewActive && !wasActive) {
      previewCameraOverrideRef.current = false;
      adjustmentPreviewCallbacksRef.current.onOpen?.();
    } else if (!previewActive && wasActive) {
      previewCameraOverrideRef.current = false;
      adjustmentPreviewCallbacksRef.current.onClose?.();
    }
    previousPreviewActiveRef.current = previewActive;
  }, [previewActive]);
  const previewOriginKey = position?.join(",") ?? "unknown";
  const previewOriginRef = useRef<Position | null>(position);
  previewOriginRef.current = position;
  const previewFitRef = useRef<{ map: MapLibreMap; signature: string; zoomBefore: number } | null>(null);
  const overviewModeRef = useRef<{ map: MapLibreMap; mode: RailwayMapMode } | null>(null);
  useEffect(() => {
    if (!loadedMap) return;
    const headingMarker = createHeadingMarker(loadedMap);
    headingMarkerRef.current = headingMarker;
    return () => {
      headingMarker.remove();
      if (headingMarkerRef.current === headingMarker) headingMarkerRef.current = null;
    };
  }, [loadedMap]);
  useEffect(() => {
    if (!loadedMap || !onSharedMap) return;
    const positionMarker = createPositionMarker(loadedMap, "map-position-marker");
    positionMarkerRef.current = positionMarker;
    onSharedMap(loadedMap);
    return () => {
      onSharedMap(null);
      positionMarker.remove();
      positionMarkerRef.current = null;
    };
  }, [loadedMap, onSharedMap]);
  // Keyed by content: the parent rebuilds the array on every render.
  const candidatesRef = useRef(adjustmentCandidates);
  candidatesRef.current = adjustmentCandidates;
  const candidatesKey = adjustmentCandidates
    .map((candidate) => `${candidate.delta}:${candidate.stationId}:${candidate.travelledSteps}:${candidate.position?.join(",") ?? ""}`)
    .join("|");
  useEffect(() => {
    if (!loadedMap || candidatesRef.current.length === 0) return;
    return mountAdjustmentCallouts(loadedMap, candidatesRef.current);
  }, [loadedMap, panelKey, candidatesKey]);
  useEffect(() => {
    if (loadedMap && completedFeatureIds) updateCompletedSegments(loadedMap, completedFeatureIds, goalTrack);
  }, [loadedMap, layersRevision, completedKey, goalTrack]);
  useEffect(() => {
    if (!loadedMap || mode !== "game" || !goalPosition) return;
    const callout = mountGoalCallout(loadedMap, goalPosition);
    goalCalloutRef.current = callout;
    return () => {
      callout.remove();
      if (goalCalloutRef.current === callout) goalCalloutRef.current = null;
    };
  }, [loadedMap, mode, goalStationId, goalPosition]);
  useEffect(() => {
    goalCalloutRef.current?.setAdjustmentCandidates(adjustmentCandidates);
  }, [loadedMap, mode, goalStationId, goalPosition, candidatesKey]);
  useClearNetworkVisibility({
    map: loadedMap, layersRevision, active: mode === "clear", index: mapPresentationIndex, selectedGroupIds, goalTrack,
  });
  useEffect(() => {
    if (!loadedMap) return;
    const displayedPosition = hideGameplayPosition ? null : position;
    updateCurrentPosition(loadedMap, onSharedMap ? null : displayedPosition);
    positionMarkerRef.current?.update(displayedPosition);
    headingMarkerRef.current?.update(displayedPosition, hideGameplayPosition ? null : markerBearing);
  }, [loadedMap, layersRevision, position, markerBearing, hideGameplayPosition, onSharedMap]);
  useEffect(() => {
    if (loadedMap) updateGoalStation(loadedMap, goalStationId);
  }, [loadedMap, layersRevision, goalStationId]);
  useSegmentFlash(loadedMap, layersRevision, segmentFlash, goalTrack);
  const clearRouteMapInput = {
    map: loadedMap, layersRevision, active: mode === "clear", route: clearRoute, generation: clearRouteKey,
    cardRef: clearCardRef, replayStore: clearReplayStore,
  };
  useClearRouteMap(clearRouteMapInput);
  useClearReplayCamera(clearRouteMapInput);

  const goalColor = useMemo(() => isLineSet(goalTrack)
    ? buildLineColorExpression(goalServices, presentation)
    : presentation?.lineGroupColor(goalTrack) ?? goalServices[0]?.color ?? FALLBACK_LINE_COLOR, [goalTrack, goalServices, presentation]);
  useTitleMap({
    map: loadedMap, active: mode === "title", layersRevision, layoutRevision: cameraLayoutRevision,
    goalTrack, services: goalServices, color: goalColor,
    geometry: canonicalGeometry,
    startStation: data.stations.ok ? data.stations.value.find((station) => station.id === startStationId) : undefined,
    ticket: titleTicket,
  });

  useEffect(() => {
    if (!loadedMap) return;
    const previousOverviewMode = overviewModeRef.current;
    const enteringGame = previousOverviewMode?.map !== loadedMap || previousOverviewMode.mode !== "game";
    if (mode !== "game") {
      overviewModeRef.current = { map: loadedMap, mode };
      return;
    }
    if (!data.services.ok) return;
    overviewModeRef.current = { map: loadedMap, mode };
    // Fit once when entering game, then only for an explicit overview request.
    // GameApp clears overviewKey after turn zero; that is not a new request.
    if (!enteringGame && overviewKey === undefined) return;
    fitNetworkOverview(loadedMap, isLineSet(goalTrack) ? goalServices : initialServices);
  }, [loadedMap, mode, overviewKey, initialServices, goalTrack, goalServices, data.services]);

  const highlightedServiceId = progress?.highlightedServiceId;
  useLotteryCandidateOverlay(
    loadedMap,
    layersRevision,
    mode === "game" ? lotteryCandidateServiceIds : undefined,
    serviceGeometry,
  );
  useEffect(() => {
    if (!loadedMap) return;
    const service = services.find((item) => item.id === highlightedServiceId);
    updateHighlightedService(
      loadedMap,
      serviceGeometry.get(highlightedServiceId ?? "") ?? [],
      presentation?.lineGroupColor(highlightedServiceId ?? "") ?? service?.color ?? "#80c241",
    );
  }, [loadedMap, layersRevision, highlightedServiceId, services, serviceGeometry, presentation]);

  const followEnabled = follow?.enabled ?? false;
  const immediate = follow?.immediate ?? false;
  const followEnabledRef = useRef(followEnabled);
  followEnabledRef.current = followEnabled;
  const trackCameraLayout = mode === "title" || (mode === "game" && (followEnabled || previewOpen));
  const handledCameraLayoutRevisionRef = useRef(cameraLayoutRevision);
  // Layout last applied by follow; null forces the next observed layout.
  const appliedCameraLayoutRef = useRef<string | null>(null);
  const inFlightRecentreRef = useRef<{ map: MapLibreMap; position: string; layoutKey: string } | null>(null);
  useEffect(() => {
    if (!loadedMap) return;
    const clearInFlightRecentre = (): void => { if (inFlightRecentreRef.current?.map === loadedMap) inFlightRecentreRef.current = null; };
    loadedMap.on("moveend", clearInFlightRecentre);
    return () => { loadedMap.off("moveend", clearInFlightRecentre); };
  }, [loadedMap]);
  const rememberRecentre = (map: MapLibreMap, target: Position, layoutKey: string): void => {
    appliedCameraLayoutRef.current = layoutKey;
    inFlightRecentreRef.current = { map, position: target.join(","), layoutKey };
  };
  useCameraLayoutObserver(
    trackCameraLayout ? loadedMap : null,
    panelKey,
    () => { appliedCameraLayoutRef.current = null; },
    () => {
      if (!loadedMap) return;
      if (mode === "title") {
        setCameraLayoutRevision((revision) => revision + 1);
        return;
      }
      if (mode !== "game") return;
      if (previewOpen) {
        setCameraLayoutRevision((revision) => revision + 1);
        return;
      }
      // A resize that leaves the camera layout unchanged (any panel resize
      // on desktop) must not pull a moved camera back to the marker.
      if (cameraLayoutKey(loadedMap) === appliedCameraLayoutRef.current) return;
      setCameraLayoutRevision((revision) => revision + 1);
    },
    mode === "game" && previewOpen,
    mode === "game" ? candidatesKey : "",
    mode === "title" ? titleTicket : null,
  );
  useEffect(() => {
    if (!loadedMap || mode === "clear") return;
    if (mode === "title") {
      previewFitRef.current = null;
      return;
    }
    if (!previewOpen) {
      const previousFit = previewFitRef.current;
      previewFitRef.current = null;
      if (previousFit?.map !== loadedMap) return;
      loadedMap.setPadding(ZERO_MAP_PADDING);
      // A small free area can push the preview far out; the ride continues at the zoom it had, unless the player moved.
      if (followEnabledRef.current && !userMovedRef.current && loadedMap.getZoom() < previousFit.zoomBefore) {
        loadedMap.jumpTo({ zoom: previousFit.zoomBefore });
      }
      return;
    }
    if (previewCameraOverrideRef.current) return;
    const previousFit = previewFitRef.current?.map === loadedMap ? previewFitRef.current : null;
    const zoomBefore = previousFit?.zoomBefore ?? loadedMap.getZoom();
    const signature = fitAdjustmentPreview(
      loadedMap,
      previewOriginRef.current,
      candidatesRef.current,
      panelKey,
      candidatesKey,
      previewOriginKey,
      previousFit?.signature ?? null,
    );
    if (signature !== null) previewFitRef.current = { map: loadedMap, signature, zoomBefore };
  }, [loadedMap, mode, previewOpen, panelKey, candidatesKey, previewOriginKey, cameraLayoutRevision]);
  // Declared before the camera effect: re-enabling following clears the
  // gesture flag before the camera recentres.
  useEffect(() => {
    if (mode !== "game") return;
    if (followEnabled) userMovedRef.current = false;
  }, [mode, followEnabled]);
  useEffect(() => {
    if (mode !== "game") {
      inFlightRecentreRef.current = null; return;
    }
    if (!loadedMap || !followEnabled || previewOpen || userMovedRef.current || !position) return;
    const layoutKey = cameraLayoutKey(loadedMap);
    const positionKey = position.join(",");
    const inFlight = inFlightRecentreRef.current;
    if (inFlight?.map === loadedMap && inFlight.position === positionKey && inFlight.layoutKey === layoutKey) return;
    if (recentre(loadedMap, position, immediate)) rememberRecentre(loadedMap, position, layoutKey);
  }, [loadedMap, mode, followEnabled, previewOpen, position, immediate]);
  // Layout changes only: re-checked here because a revision queued before a
  // follow move applied the same layout is stale by the time it renders.
  useEffect(() => {
    if (mode !== "game") return;
    if (handledCameraLayoutRevisionRef.current === cameraLayoutRevision) return;
    if (!loadedMap) return;
    if (previewOpen) {
      handledCameraLayoutRevisionRef.current = cameraLayoutRevision;
      return;
    }
    if (!followEnabled || userMovedRef.current || !position) return;
    handledCameraLayoutRevisionRef.current = cameraLayoutRevision;
    const layoutKey = cameraLayoutKey(loadedMap);
    if (layoutKey === appliedCameraLayoutRef.current) return;
    recentre(loadedMap, position, immediate, true);
    rememberRecentre(loadedMap, position, layoutKey);
  }, [loadedMap, mode, followEnabled, previewOpen, position, immediate, cameraLayoutRevision]);

  const resumeAtDisplayedPosition = (): void => {
    if (!loadedMap || !displayedPosition) return;
    userMovedRef.current = false;
    if (previewActiveRef.current) { previewCameraOverrideRef.current = true; previewFitRef.current = null; }
    const layoutKey = cameraLayoutKey(loadedMap);
    recentre(loadedMap, displayedPosition, immediate, true);
    rememberRecentre(loadedMap, displayedPosition, layoutKey);
    follow?.onResumeFollowing?.();
  };

  const requestOverview = (target: "all" | "goal"): void => {
    if (!loadedMap || !data.services.ok) return;
    userMovedRef.current = true;
    if (previewActiveRef.current) previewCameraOverrideRef.current = true;
    onUserCameraMoveRef.current?.();
    fitNetworkOverview(loadedMap, target === "all" ? data.services.value.services : goalServices);
  };

  const retry = () => {
    setStyleFailed(false);
    setAttempt((count) => count + 1);
  };

  const showNavigationControls = mode === "game" && loadedMap !== null && !styleFailed && !unsupported;
  const targetBadge = goalBadge ?? (presentation
    ? lineBadgeFor(targetServiceId, presentation, services.find((service) => service.id === targetServiceId)?.color)
    : null);
  useEffect(() => {
    if (!loadedMap || !showNavigationControls) return;
    const navigationControl = new NavigationControl({ showCompass: false });
    loadedMap.addControl(navigationControl);
    return () => {
      if (loadedMap.hasControl(navigationControl)) loadedMap.removeControl(navigationControl);
    };
  }, [loadedMap, showNavigationControls]);
  useLayoutEffect(() => {
    if (!styleFailed || !restoreFocusAfterMapFailureRef.current) return;
    restoreFocusAfterMapFailureRef.current = false;
    const retryButton = document.querySelector<HTMLButtonElement>(".map-error[role='alert'] button");
    if (retryButton) {
      retryButton.focus();
      return;
    }
    const panel = document.querySelector<HTMLElement>(".game-panel");
    if (panel) {
      if (!panel.hasAttribute("tabindex")) panel.tabIndex = -1;
      panel.focus();
    }
  }, [styleFailed]);

  return (
    <>
      <div inert={inert && mode !== "clear"}>
        <div ref={containerRef} className="map-container" />
        {showNavigationControls && <MapOverviewControls
          disabled={!loadedMap}
          locationDisabled={!loadedMap || !displayedPosition}
          target={targetBadge}
          onShowAll={() => requestOverview("all")}
          onShowTarget={() => requestOverview("goal")}
          onShowLocation={resumeAtDisplayedPosition}
        />}
      </div>
      {unsupported && (
        // The clear screen owns the only polite live region, so the notice stays visible there without one.
        <div className="map-error" role={mode === "clear" ? undefined : "status"}>
          <p>
            この端末・ブラウザでは地図を表示できません（WebGL2 が必要です）。
            地図なしでゲームを続けられます。
          </p>
        </div>
      )}
      {styleFailed && !unsupported && (
        <div className="map-error" role="alert">
          <p>地図の読み込みに失敗しました。</p>
          <button type="button" onClick={retry}>
            再試行
          </button>
        </div>
      )}
    </>
  );
}
