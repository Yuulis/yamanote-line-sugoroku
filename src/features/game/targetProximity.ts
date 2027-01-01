import type { Direction, GameConfig } from "../../types/network";
import { isCoverageGoal, stopsAhead, targetHopDistances, type RailwayNetwork } from "./engine";
import { LOOP_GOAL_COPY } from "./goalCopy";
import { goalDistances, type GoalModel } from "./goalModel";

export const TARGET_PROXIMITY_COPY = {
  countPrefix: "あと",
  stationSuffix: "駅",
  closer: "（近づく）",
  farther: "（遠ざかる）",
} as const;

const TARGET_DISTANCE = 0;

export interface TargetProximity {
  readonly hops: number;
  readonly trend: "closer" | "farther" | null;
  readonly text: string;
}

export interface TargetProximityInput {
  readonly stationId: string;
  /** The station before it on the ride, for a train that calls there twice. */
  readonly previousStationId?: string | undefined;
  readonly ride: Readonly<{ serviceId: string; direction: Direction }>;
  readonly targetServiceId: string;
  readonly targetComplete: boolean;
}

export function deriveTargetProximity(
  input: TargetProximityInput,
  network: RailwayNetwork,
  label: string = LOOP_GOAL_COPY.distanceLabel,
): TargetProximity | null {
  if (input.ride.serviceId === input.targetServiceId || input.targetComplete) return null;
  return proximityFrom(input, targetHopDistances(network, input.targetServiceId), label, network);
}

/** Distance to the goal's line, or under a coverage goal to the nearest section still to be covered. */
export function deriveGoalProximity(
  input: Pick<TargetProximityInput, "stationId" | "previousStationId" | "ride"> & {
    readonly config: GameConfig;
    readonly goal: GoalModel;
    readonly completedSegmentIds: readonly string[];
  },
  network: RailwayNetwork,
): TargetProximity | null {
  const { config, goal, completedSegmentIds } = input;
  if (goal.completedCount(completedSegmentIds) >= goal.requiredCount) return null;
  if (!isCoverageGoal(config)) {
    return deriveTargetProximity({ ...input, targetServiceId: config.targetServiceId, targetComplete: false }, network, goal.copy.distanceLabel);
  }
  return proximityFrom(input, goalDistances(config, completedSegmentIds, network), goal.copy.distanceLabel, network);
}

function proximityFrom(
  input: Pick<TargetProximityInput, "stationId" | "previousStationId" | "ride">,
  distances: ReadonlyMap<string, number>,
  label: string,
  network: RailwayNetwork,
): TargetProximity | null {
  const hops = distances.get(input.stationId);
  if (hops === undefined || hops === TARGET_DISTANCE) return null;
  const nextStation = stopsAhead(network, input.ride.serviceId, input.stationId, input.ride.direction, input.previousStationId).next().value;
  const nextDistance = nextStation === undefined ? undefined : distances.get(nextStation);
  const trend = nextDistance === undefined ? null
    : nextDistance < hops ? "closer" : nextDistance > hops ? "farther" : null;
  const trendText = trend === null ? "" : TARGET_PROXIMITY_COPY[trend];
  return {
    hops,
    trend,
    text: `${label} ${TARGET_PROXIMITY_COPY.countPrefix}${hops}${TARGET_PROXIMITY_COPY.stationSuffix}${trendText}`,
  };
}
