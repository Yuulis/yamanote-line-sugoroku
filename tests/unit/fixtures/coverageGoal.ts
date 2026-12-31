import type { RailwayNetwork } from "../../../src/features/game/engine";
import { ITEM_GAME_CONFIG } from "../../../src/features/game/gameConfig";
import type { GameConfig } from "../../../src/types/network";

/** The tram and the guideway line of 東京都交通局: the goal is its subway (Issue #261). */
export const LINES_OUTSIDE_OPERATOR_GOALS: ReadonlySet<string> = new Set(["toden-arakawa", "nippori-toneri"]);

/** Operator-coverage rules on the shipped network (Issue #239); the start may be any station of the operator. */
export function operatorGoalConfig(network: RailwayNetwork, operator: string, startStationId: string): GameConfig {
  const covered = [...network.servicesById.values()].filter((service) =>
    service.operator === operator && !LINES_OUTSIDE_OPERATOR_GOALS.has(service.id));
  const first = covered.find(({ stationIds }) => stationIds.includes(startStationId));
  if (!first) throw new Error(`${operator} does not stop at ${startStationId}`);
  return {
    ...ITEM_GAME_CONFIG, rulesetVersion: "coverage-test", goalArrivalPolicy: "pass-through",
    targetServiceId: first.id, startStationId,
    targetDirection: first.circular || first.stationIds.at(-1) !== startStationId ? 1 : -1,
    coverServiceIds: covered.map(({ id }) => id),
    serviceLottery: { ...ITEM_GAME_CONFIG.serviceLottery, target: { kind: "share", numerator: 3, denominator: 4 } },
  };
}
