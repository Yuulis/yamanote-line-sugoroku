// Goal rule (spec 3.3, confirmed 2026-10-11).

import type { GameConfig, GameState, ServiceId } from "../../../types/network";
import { isCoverageGoal, openCoverageSections } from "./coverage";
import { type RailwayNetwork, requiredSegmentIds } from "./network";

/** Whether a service may only be ridden in the target direction: the target of a loop goal. */
export function hasFixedDirection(config: GameConfig, serviceId: ServiceId): boolean {
  return !isCoverageGoal(config) && serviceId === config.targetServiceId;
}

/** Segment ids a loop goal must complete: the target service, target direction. */
export function targetSegmentIds(
  config: GameConfig,
  network: RailwayNetwork,
): string[] {
  return requiredSegmentIds(network, config.targetServiceId, config.targetDirection);
}

/**
 * Goal predicate, independent of status and of how the player got here:
 * a coverage goal needs no open section; a loop goal means standing on the
 * start station with every target segment completed.
 */
export function checkGoal(state: GameState, network: RailwayNetwork): boolean {
  if (isCoverageGoal(state.config)) return openCoverageSections(state, network).length === 0;
  if (state.currentStationId !== state.config.startStationId) return false;
  const completed = new Set(state.completedSegmentIds);
  return targetSegmentIds(state.config, network).every((id) => completed.has(id));
}

/**
 * Whether reaching the goal on this step ends the move. Arrival on the
 * final rolled step always clears; mid-move arrival clears only under
 * `pass-through`, or under `truncate-on-target-service` while riding the
 * target service (the service that ran this step, not one chosen after
 * arrival) or a line that ends there: a train at its terminus carries nobody
 * past the goal. `isFinalRolledStep` means `step === roll`, never "the move
 * ended here": under `exact-stop` an endpoint truncation does not count.
 */
export function stopsAtGoal(
  config: GameConfig,
  ridingServiceId: ServiceId,
  isFinalRolledStep: boolean,
  isLineEnd = false,
): boolean {
  if (isFinalRolledStep) return true;
  switch (config.goalArrivalPolicy) {
    case "pass-through":
      return true;
    case "truncate-on-target-service":
      return isLineEnd || ridingServiceId === config.targetServiceId;
    case "exact-stop":
      return false;
  }
}
