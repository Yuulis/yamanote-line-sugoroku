// Item candidates and graph-hop guidance. Queries never draw dice or lotteries.

import type { Direction, ServiceId, StationId } from "../../../types/network";
import { coverageOutlook, isCoverageGoal, openRideAt, rideHopsToOpenSection } from "./coverage";
import { GameEngineError } from "./errors";
import { hasFixedDirection } from "./goal";
import {
  filterLandingOptions, landingOptions, type FilteredLandingOptions,
  type LandingFilters, type LandingOptions, type LandingPosition,
} from "./landing";
import { movableDirections, nextStationId, type RailwayNetwork } from "./network";
import { nearestStation, nearestTargetStation, targetHopDistances } from "./proximity";

export type ItemOptionPosition = LandingPosition;

export interface RouteTicketOptions {
  options: LandingOptions;
  candidates: readonly { serviceId: ServiceId; isTarget: boolean }[];
  suspensionIgnored: boolean;
}

export interface DirectionHint {
  /**
   * `targetHops`: hops from the next stop to the target service. Under a coverage
   * goal: 0 when the next section is open, otherwise the hops to an open one.
   */
  directions: readonly { direction: Direction; nextStationId: StationId; targetHops: number }[];
  /**
   * The directions whose next stop is nearest: the lottery favours them.
   * Several when they part later on; empty when all are equally far.
   */
  closerDirections: readonly Direction[];
}

export interface RelocationOutcome {
  fromStationId: StationId;
  toStationId: StationId;
  serviceId: ServiceId;
  direction: Direction;
  /** Directed hops to the destination: the length of the way there. */
  distance: number;
}

/** The landing lottery's eligible candidates, weights and effect consumption. */
export function itemLandingOptions(
  position: ItemOptionPosition,
  filters: LandingFilters,
  network: RailwayNetwork,
): FilteredLandingOptions {
  return filterLandingOptions(landingOptions(position, network), position.config, filters, network);
}

/** Route tickets obey suspension, but a pending detour only affects landing. */
export function routeTicketOptions(
  position: ItemOptionPosition,
  filters: Pick<LandingFilters, "turn" | "suspensions">,
  network: RailwayNetwork,
): RouteTicketOptions {
  const { options, suspensionIgnored } = itemLandingOptions(position, {
    turn: filters.turn, suspensions: filters.suspensions,
  }, network);
  return {
    options,
    candidates: options.services.map((serviceId) => ({ serviceId, isTarget: options.goalServices.has(serviceId) })),
    suspensionIgnored,
  };
}

/** Compare legal next stops using the same directed distances as the lottery. */
export function directionHint(position: ItemOptionPosition, network: RailwayNetwork): DirectionHint {
  const { config, currentServiceId: serviceId, currentStationId: stationId } = position;
  if (!network.servicesById.get(serviceId)?.stationIds.includes(stationId)) {
    throw new GameEngineError("INVALID_STATE", `Service ${serviceId} does not stop at ${stationId}`);
  }
  const outlook = isCoverageGoal(config) ? coverageOutlook(position, network) : null;
  const distances = outlook === null ? targetHopDistances(network, config.targetServiceId) : null;
  const legal = hasFixedDirection(config, serviceId) ? [config.targetDirection] : movableDirections(network, serviceId, stationId);
  const directions = legal.map((direction) => {
    const next = nextStationId(network, serviceId, stationId, direction);
    if (next === undefined) throw new GameEngineError("INVALID_STATE", `Service ${serviceId} cannot leave ${stationId}`);
    const targetHops = distances === null
      ? rideHopsToOpenSection(outlook!, network, serviceId, stationId, direction)
      : distances.get(next) ?? Infinity;
    return { direction, nextStationId: next, targetHops };
  });
  const minimum = Math.min(...directions.map((option) => option.targetHops));
  const nearest = directions.filter((option) => option.targetHops === minimum);
  const differ = nearest.length < directions.length || directions.length === 1;
  return { directions, closerDirections: Number.isFinite(minimum) && differ ? nearest.map(({ direction }) => direction) : [] };
}

/** Graph guidance only: on target (or an open section), or the current next stop is nearer to it. */
export function rapidHeadsTowardTarget(position: ItemOptionPosition, network: RailwayNetwork): boolean {
  const hint = directionHint(position, network);
  if (isCoverageGoal(position.config)) {
    const ride = hint.directions.find((option) => option.direction === position.direction);
    const open = coverageOutlook(position, network).distances.get(position.currentStationId) ?? Infinity;
    return ride !== undefined && Number.isFinite(ride.targetHops) && ride.targetHops <= open;
  }
  if (position.currentServiceId === position.config.targetServiceId) return true;
  const next = hint.directions.find((option) => option.direction === position.direction);
  const here = targetHopDistances(network, position.config.targetServiceId).get(position.currentStationId) ?? Infinity;
  return next !== undefined && next.targetHops < here;
}

/** Preview the nearest target stop, or stop on an open section, and the ride boarded there, without moving. */
export function deadheadDestination(position: ItemOptionPosition, network: RailwayNetwork): RelocationOutcome {
  if (isCoverageGoal(position.config)) return coverageDeadhead(position, network);
  const nearest = nearestTargetStation(network, position.config.targetServiceId, position.currentStationId);
  return {
    fromStationId: position.currentStationId,
    toStationId: nearest.stationId,
    serviceId: position.config.targetServiceId,
    direction: position.config.targetDirection,
    distance: nearest.distance,
  };
}

function coverageDeadhead(position: ItemOptionPosition, network: RailwayNetwork): RelocationOutcome {
  const outlook = coverageOutlook(position, network);
  if (outlook.openSections.length === 0) {
    // A cleared game has nowhere left to go; its preview stays where it is.
    const { currentStationId, currentServiceId, direction } = position;
    return { fromStationId: currentStationId, toStationId: currentStationId, serviceId: currentServiceId, direction, distance: 0 };
  }
  // A goal service may run through an open section without stopping at either end of it.
  const stops = position.config.sectionServiceIds
    ? (position.config.coverServiceIds ?? []).flatMap((id) => network.servicesById.get(id)!.stationIds)
      .filter((id) => openRideAt(outlook, position.config, network, id) !== undefined)
    : outlook.openSections.flatMap(({ from, to }) => [from, to]);
  const nearest = nearestStation(network, stops, position.currentStationId);
  const ride = openRideAt(outlook, position.config, network, nearest.stationId);
  if (!ride) throw new GameEngineError("INVALID_STATE", `No open section leaves ${nearest.stationId}`);
  return { fromStationId: position.currentStationId, toStationId: nearest.stationId, ...ride, distance: nearest.distance };
}
