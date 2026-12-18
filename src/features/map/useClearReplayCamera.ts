import { useEffect } from "react";
import { clearReplayHeadPosition } from "../game/clearRoute";
import type { ClearReplayUiSnapshot } from "../game/clearReplayStore";
import { applyClearRouteFit, clearFitPadding, clearFitSignature, measureClearFit } from "./clearRouteCamera";
import { type CameraPadding, isUserCameraEvent, USER_CAMERA_EVENTS } from "./camera";
import { MAP_ZOOM } from "./mapConfig";
import type { ClearRouteMapInput } from "./useClearRouteMap";
import { watchRemoval } from "./useClearRouteMap";
import { exposeClearCameraTargetForE2E, exposeClearFitPaddingForE2E, incrementClearFitCountForE2E } from "./e2eHook";

export type ClearReplayCameraInput = Pick<
  ClearRouteMapInput,
  "map" | "active" | "route" | "generation" | "cardRef" | "replayStore"
>;

const REPLAY_CAPTION_TOP_CLEARANCE_PX = 60;
/** The zoom the follow camera takes when it starts following: the zoom a new game opens at. */
export const REPLAY_FOLLOW_ZOOM = MAP_ZOOM;
type FitResult = "applied" | "unchanged" | "unavailable";
interface FollowLayout {
  readonly padding: CameraPadding;
  readonly signature: string;
}
const IDLE_UI_SNAPSHOT: ClearReplayUiSnapshot = {
  phase: "idle", recordIndex: 0, turnCount: 0, cardExpanded: false, seekRevision: 0,
};

function prefersReducedMotion(): boolean {
  return typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function replaying(snapshot: ClearReplayUiSnapshot): boolean {
  return snapshot.phase === "playing" || snapshot.phase === "paused";
}

/**
 * Owns the clear camera. Before and after a replay it frames the whole route; mid-replay it keeps the replay
 * marker centred in the map area the card leaves open, frame by frame. A user camera move stops following until
 * the player starts, resumes, seeks or steps the replay again.
 */
export function useClearReplayCamera({ map, active, route, generation, cardRef, replayStore }: ClearReplayCameraInput): void {
  useEffect(() => {
    if (!map || !active || !route) return;

    const removal = watchRemoval(map);
    const container = map.getContainer();
    const entryPadding = map.getPadding();
    let frame: number | null = null;
    let disposed = false;
    let userLocked = false;
    let pendingInitialFit = true;
    let lastFitSignature: string | null = null;
    let lastUiSnapshot: ClearReplayUiSnapshot | null = null;
    let observedUiSnapshot = replayStore?.getUiSnapshot() ?? IDLE_UI_SNAPSHOT;
    let pendingCompletionFit = false;
    let pendingExpandedFit = false;
    // Follow state: the zoom is set once per engagement, then only the centre moves.
    let followZoomPending = true;
    let followLayout: FollowLayout | null = null;
    let lastFollowSignature: string | null = null;

    const fit = (bounds: readonly [[number, number], [number, number]], recordIndex: number | null, force: boolean): FitResult => {
      if (disposed || removal.isRemoved()) return "unavailable";
      const measurement = measureClearFit(container, cardRef?.current ?? null);
      if (!measurement) return "unavailable";
      const basePadding = clearFitPadding(measurement);
      if (!basePadding) {
        exposeClearFitPaddingForE2E(null);
        return "unavailable";
      }
      const padding = { ...basePadding, top: Math.max(basePadding.top, REPLAY_CAPTION_TOP_CLEARANCE_PX) };
      const signature = clearFitSignature(measurement.viewport, padding, bounds);
      if (!force && signature === lastFitSignature) {
        exposeClearFitPaddingForE2E(padding);
        return "unchanged";
      }
      applyClearRouteFit(map, bounds, padding);
      lastFitSignature = signature;
      exposeClearFitPaddingForE2E(padding);
      exposeClearCameraTargetForE2E(bounds, recordIndex);
      incrementClearFitCountForE2E();
      return "applied";
    };

    /** Padding of the open map area, measured once per layout instead of on every animation frame. */
    const measureFollowLayout = (): FollowLayout | null => {
      if (followLayout) return followLayout;
      const measurement = measureClearFit(container, cardRef?.current ?? null);
      const basePadding = measurement ? clearFitPadding(measurement) : null;
      if (!measurement || !basePadding) return null;
      const padding = { ...basePadding, top: Math.max(basePadding.top, REPLAY_CAPTION_TOP_CLEARANCE_PX) };
      // A new layout may come with a new canvas size, which the map must see before it centres on it.
      map.resize();
      followLayout = {
        padding,
        signature: JSON.stringify([measurement.viewport.width, measurement.viewport.height,
          padding.top, padding.right, padding.bottom, padding.left]),
      };
      return followLayout;
    };

    const follows = (snapshot: ClearReplayUiSnapshot): boolean =>
      replaying(snapshot) && !snapshot.cardExpanded && !prefersReducedMotion();

    /** Centre the replay marker; the first move of an engagement also sets the follow zoom. */
    const followHead = (): FitResult => {
      if (disposed || removal.isRemoved() || !replayStore) return "unavailable";
      const snapshot = replayStore.getSnapshot();
      // A cursor with no resolvable coordinates deliberately keeps the current view.
      const head = clearReplayHeadPosition(route, snapshot);
      if (!head) return "unchanged";
      const layout = measureFollowLayout();
      if (!layout) return "unavailable";
      const signature = `${layout.signature}:${head[0]},${head[1]}`;
      if (!followZoomPending && signature === lastFollowSignature) return "unchanged";
      map.jumpTo({
        center: head,
        padding: layout.padding,
        ...(followZoomPending ? { zoom: REPLAY_FOLLOW_ZOOM } : {}),
      });
      if (followZoomPending) incrementClearFitCountForE2E();
      followZoomPending = false;
      lastFollowSignature = signature;
      // The next full-route fit must not be skipped as unchanged: the camera has moved since.
      lastFitSignature = null;
      exposeClearFitPaddingForE2E(layout.padding);
      exposeClearCameraTargetForE2E([head, head], snapshot.recordIndex);
      return "applied";
    };

    /** Start, resume, seek and step hand the camera back to the replay. */
    const engageFollow = (): void => {
      userLocked = false;
      followZoomPending = true;
      lastFollowSignature = null;
    };

    /** Record what a store change means for the camera. Idempotent: both store channels call it. */
    const observeUi = (latest: ClearReplayUiSnapshot): void => {
      const previous = observedUiSnapshot;
      if (latest === previous) return;
      const startedOrResumed = (!replaying(previous) && replaying(latest)) ||
        (previous.phase === "paused" && latest.phase === "playing");
      if (startedOrResumed || latest.seekRevision !== previous.seekRevision) engageFollow();
      if (previous.phase !== latest.phase || previous.cardExpanded !== latest.cardExpanded) followLayout = null;
      if (previous.phase !== "done" && latest.phase === "done") pendingCompletionFit = true;
      if (!previous.cardExpanded && latest.cardExpanded) pendingExpandedFit = true;
      observedUiSnapshot = latest;
    };

    /** Follow synchronously, in the store's own frame, so the camera never trails the marker it centres. */
    const followNow = (): void => {
      const latest = replayStore?.getUiSnapshot() ?? IDLE_UI_SNAPSHOT;
      observeUi(latest);
      if (!follows(latest) || userLocked) return;
      if (followHead() === "unavailable") schedule();
    };

    const runScheduledWork = (): void => {
      frame = null;
      if (disposed || removal.isRemoved()) return;

      // Notifications only request work. The latest snapshot decides which turn still owns the camera.
      const snapshot = replayStore?.getUiSnapshot() ?? IDLE_UI_SNAPSHOT;
      observeUi(snapshot);
      const previous = lastUiSnapshot;
      const initial = previous === null;

      if (!follows(snapshot)) {
        const completion = snapshot.phase === "done" && (pendingCompletionFit || initial || previous?.phase !== "done");
        const expanded = snapshot.cardExpanded && (pendingExpandedFit || initial || previous?.cardExpanded !== true);
        const shouldForce = pendingInitialFit || completion || expanded;
        // Completion and an explicit results expansion supersede the manual lock.
        const result = shouldForce || !userLocked ? fit(route.bounds, null, shouldForce) : "unchanged";
        if (result !== "unavailable") pendingInitialFit = false;
        if (completion && result === "unavailable") pendingCompletionFit = true;
        if (expanded && result === "unavailable") pendingExpandedFit = true;
        if (snapshot.phase !== "done" || (completion && result !== "unavailable")) pendingCompletionFit = false;
        if (!snapshot.cardExpanded || (expanded && result !== "unavailable")) pendingExpandedFit = false;
      } else {
        // Layout changes and retries of an unmeasurable follow land here; ordinary frames follow in followNow.
        if (!userLocked) followHead();
        pendingInitialFit = false;
        pendingCompletionFit = false;
        pendingExpandedFit = false;
      }

      lastUiSnapshot = snapshot;
    };

    const schedule = (): void => {
      if (disposed || removal.isRemoved() || frame !== null) return;
      frame = window.requestAnimationFrame(runScheduledWork);
    };
    const cancelScheduledWork = (): void => {
      if (frame === null) return;
      window.cancelAnimationFrame(frame);
      frame = null;
    };
    const onMapRemoved = (): void => cancelScheduledWork();

    // A seek to the turn already shown can change only the UI snapshot, so both channels follow.
    const onUiChange = (): void => {
      followNow();
      schedule();
    };
    const onCameraEvent = (event: { originalEvent?: unknown }): void => {
      if (isUserCameraEvent(event)) {
        userLocked = true;
        pendingInitialFit = false;
      }
    };

    const unsubscribeUi = replayStore?.subscribeUi(onUiChange);
    const unsubscribeFrames = replayStore?.subscribe(followNow);
    map.on("remove", onMapRemoved);
    for (const type of USER_CAMERA_EVENTS) map.on(type, onCameraEvent);

    const scheduleLayout = (): void => {
      followLayout = null;
      schedule();
    };
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(scheduleLayout);
    observer?.observe(container);
    const card = cardRef?.current;
    if (card) observer?.observe(card);
    const viewport = window.visualViewport;
    window.addEventListener("resize", scheduleLayout);
    window.addEventListener("orientationchange", scheduleLayout);
    viewport?.addEventListener("resize", scheduleLayout);

    schedule();
    return () => {
      disposed = true;
      cancelScheduledWork();
      unsubscribeUi?.();
      unsubscribeFrames?.();
      observer?.disconnect();
      window.removeEventListener("resize", scheduleLayout);
      window.removeEventListener("orientationchange", scheduleLayout);
      viewport?.removeEventListener("resize", scheduleLayout);
      map.off("remove", onMapRemoved);
      for (const type of USER_CAMERA_EVENTS) map.off(type, onCameraEvent);
      if (!removal.isRemoved()) map.setPadding(entryPadding);
      exposeClearFitPaddingForE2E(null);
      exposeClearCameraTargetForE2E(null, null);
      removal.stop();
    };
  }, [map, active, route, generation, cardRef, replayStore]);
}
