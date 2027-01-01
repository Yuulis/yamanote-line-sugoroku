// Station-by-station advance for one rolled move (spec 3.2, 3.3, 4.1 step 1;
// design §1). Private to the engine: game.ts wraps it with the landing
// resolution and the move record.

import type {
  GameState,
  SegmentId,
  StationId,
  StopReason,
} from "../../../types/network";
import { GameEngineError } from "./errors";
import { isCoverageGoal, openCoverageSections } from "./coverage";
import { hasFixedDirection, stopsAtGoal, targetSegmentIds } from "./goal";
import { findSegment, nextStationId, type RailwayNetwork, serviceCourse, stopsAhead } from "./network";
import type { MoveEvent } from "./types";

/** A game state without its history: all a turn needs to read. */
export type GamePosition = Omit<GameState, "movementHistory">;

/** Where a move ends, before the landing is resolved. */
export interface Advance {
  stationId: StationId;
  completedSegmentIds: SegmentId[];
  traversedSegmentIds: SegmentId[];
  /** Hop events, then a goal or endpoint event when the move stopped early. */
  events: MoveEvent[];
  cleared: boolean;
  stopReason: StopReason;
  unusedPips: number;
}

function invalidState(message: string): never {
  throw new GameEngineError("INVALID_STATE", message);
}

/**
 * Reject a playing state that is not "settled": the station must be on the
 * current service, a loop goal's target may only be ridden in the target
 * direction, and the current direction must have a next stop (a landing
 * never leaves the player facing off an end).
 */
export function assertSettledPosition(state: GamePosition, network: RailwayNetwork): void {
  const { config, currentServiceId, currentStationId, direction } = state;
  const service = network.servicesById.get(currentServiceId);
  if (!service?.stationIds.includes(currentStationId)) {
    invalidState(`Station ${currentStationId} is not on service ${currentServiceId}`);
  }
  if (!serviceCourse(service, direction)) invalidState(`Service ${currentServiceId} has no direction ${direction}`);
  if (hasFixedDirection(config, currentServiceId) && direction !== config.targetDirection) {
    invalidState("The target service is only ridden in the target direction");
  }
  if (nextStationId(network, currentServiceId, currentStationId, direction) === undefined) {
    invalidState(`No next stop from ${currentStationId} on ${currentServiceId}`);
  }
}

type GoalWatcher = (
  segmentId: SegmentId, stationId: StationId, completed: ReadonlySet<SegmentId>, isFinalRolledStep: boolean, isLineEnd: boolean,
) => boolean;

/**
 * Whether a hop clears the game. A coverage goal clears on the hop that covers
 * the last open section, wherever that is; a loop goal clears at the start
 * station, as its arrival policy allows.
 */
function goalWatcher(state: GamePosition, network: RailwayNetwork): GoalWatcher {
  const { config, currentServiceId } = state;
  if (isCoverageGoal(config)) {
    const open = openCoverageSections(state, network);
    const covered = new Set<number>();
    return (segmentId) => {
      const before = covered.size;
      for (const [section, { segmentIds }] of open.entries()) if (segmentIds.includes(segmentId)) covered.add(section);
      return covered.size > before && covered.size === open.length;
    };
  }
  const required = targetSegmentIds(config, network);
  return (_segmentId, stationId, completed, isFinalRolledStep, isLineEnd) => stationId === config.startStationId
    && required.every((id) => completed.has(id))
    && stopsAtGoal(config, currentServiceId, isFinalRolledStep, isLineEnd);
}

/**
 * Move up to `roll` stations along the current service and direction.
 * Stops early when (a) the goal is reached and the arrival policy allows
 * truncation, or (b) there is no next station (terminus or area boundary),
 * discarding the remaining pips. Precedence: goal > endpoint > roll, where
 * `goal` means the move cleared the game (with or without unused pips) and
 * `endpoint` is reported only when pips were discarded: landing exactly on
 * a terminus is an ordinary `roll` stop.
 *
 * The goal predicate's "last step" means the final rolled step
 * (`step === roll`), never "the move ended here"; a line that ends at the
 * start station is passed to the arrival policy separately.
 */
export function advance(state: GamePosition, roll: number, network: RailwayNetwork): Advance {
  const { currentServiceId: serviceId, direction } = state;
  const goalReached = goalWatcher(state, network);
  const completed = new Set<SegmentId>(state.completedSegmentIds);
  const completedSegmentIds = [...state.completedSegmentIds];
  const traversedSegmentIds: SegmentId[] = [];
  const events: MoveEvent[] = [];
  let stationId: StationId = state.currentStationId;
  const ahead = stopsAhead(network, serviceId, stationId, direction);
  let upcoming = ahead.next().value;

  for (let step = 1; step <= roll; step += 1) {
    const toStationId = upcoming;
    if (toStationId === undefined) {
      const discardedPips = roll - traversedSegmentIds.length;
      events.push({ type: "endpoint-reached", step: step - 1, stationId, discardedPips });
      return {
        stationId,
        completedSegmentIds,
        traversedSegmentIds,
        events,
        cleared: false,
        stopReason: "endpoint",
        unusedPips: discardedPips,
      };
    }
    const segment = findSegment(network, serviceId, stationId, toStationId);
    if (!segment) invalidState(`No segment ${stationId} -> ${toStationId}`);
    const newlyCompleted = !completed.has(segment.id);
    if (newlyCompleted) {
      completed.add(segment.id);
      completedSegmentIds.push(segment.id);
    }
    traversedSegmentIds.push(segment.id);
    events.push({
      type: "segment-traversed",
      step,
      serviceId,
      direction,
      segmentId: segment.id,
      fromStationId: stationId,
      toStationId,
      newlyCompleted,
    });
    stationId = toStationId;
    upcoming = ahead.next().value;

    if (goalReached(segment.id, stationId, completed, step === roll, upcoming === undefined)) {
      events.push({ type: "goal-reached", step, stationId });
      return {
        stationId,
        completedSegmentIds,
        traversedSegmentIds,
        events,
        cleared: true,
        stopReason: "goal",
        unusedPips: roll - step,
      };
    }
  }

  return {
    stationId,
    completedSegmentIds,
    traversedSegmentIds,
    events,
    cleared: false,
    stopReason: "roll",
    unusedPips: 0,
  };
}
