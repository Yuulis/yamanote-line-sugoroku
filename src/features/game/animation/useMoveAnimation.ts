import { useEffect, useMemo, useRef, useState } from "react";
import type { RailwayNetwork } from "../engine";
import type { MoveAnimation } from "../gameSession";
import type { AnimationView } from "./displayedProgress";
import { createLivePosition, type LivePosition } from "./livePosition";
import { buildMovePlan, type GeometryIndex } from "./movePath";
import { browserFrameScheduler, runMoveAnimation } from "./runner";
import type { AnimationFrame } from "./timeline";

interface FrameState {
  animation: MoveAnimation;
  frame: AnimationFrame;
}

export interface MoveAnimationState {
  /** Changes when a hop finishes, not on every frame. */
  view: AnimationView | null;
  /** The marker position on every frame of this move. */
  livePosition: LivePosition;
}

export interface MoveAnimationOptions {
  startAllowed?: boolean;
  /** Read when the move starts, as `stepMs`; the animation's own limit applies as well. */
  maxDurationMs?: number;
}

/** True when `frame` shows nothing new for the panel: same move, same hops finished. */
export function isSameStep(
  previous: FrameState | null,
  animation: MoveAnimation,
  frame: AnimationFrame,
): boolean {
  return previous?.animation === animation &&
    previous.frame.stepsCompleted === frame.stepsCompleted &&
    previous.frame.done === frame.done;
}

/**
 * Drive the marker along the current move. `stepMs` is read when a move
 * starts, so a speed change applies from the next move; turning on reduced
 * motion (`stepMs` 0) finishes the current move immediately. `onFinished` is
 * called once per move (the reducer also ignores repeats and stale ids).
 */
export function useMoveAnimation(
  animation: MoveAnimation | null,
  network: RailwayNetwork,
  geometry: GeometryIndex,
  stepMs: number,
  onFinished: (animation: MoveAnimation) => void,
  options: MoveAnimationOptions = {},
): MoveAnimationState {
  const [frameState, setFrameState] = useState<FrameState | null>(null);
  const stepMsRef = useRef(stepMs);
  const maxDurationRef = useRef(options.maxDurationMs);
  const onFinishedRef = useRef(onFinished);
  useEffect(() => {
    stepMsRef.current = stepMs;
    maxDurationRef.current = options.maxDurationMs;
    onFinishedRef.current = onFinished;
  });

  const steps = useMemo(
    () => (animation ? buildMovePlan(animation.events, network, geometry) : []),
    [animation, network, geometry],
  );
  // One per move, so a position left over from an earlier move is never read.
  const livePosition = useMemo(() => createLivePosition(), [animation]);

  // Switching to instant (reduced motion turned on mid-move) restarts the
  // effect, which then finishes the move at once; plain speed changes do not.
  const instant = stepMs <= 0;
  const startAllowed = options.startAllowed ?? true;
  useEffect(() => {
    if (!animation) return;
    if (!startAllowed) {
      livePosition.set(null);
      return;
    }
    return runMoveAnimation(
      steps,
      stepMsRef.current,
      browserFrameScheduler,
      (frame) => {
        livePosition.set(frame.position);
        setFrameState((previous) => (isSameStep(previous, animation, frame) ? previous : { animation, frame }));
      },
      () => onFinishedRef.current(animation),
      Math.min(animation.maxDurationMs ?? Infinity, maxDurationRef.current ?? Infinity),
    );
  }, [animation, steps, instant, livePosition, startAllowed]);

  // A frame left over from an earlier move must never move the marker back.
  const frame = animation && frameState?.animation === animation ? frameState.frame : null;
  const view = useMemo(
    () => (animation && (steps.length > 0 || !startAllowed)
      ? { fromStationId: animation.fromStationId, steps, frame: startAllowed ? frame : null } : null),
    [animation, steps, frame, startAllowed],
  );
  const visibleLivePosition = useMemo<LivePosition>(() => startAllowed ? livePosition : {
    subscribe: livePosition.subscribe,
    get: () => null,
  }, [livePosition, startAllowed]);
  return { view, livePosition: visibleLivePosition };
}
