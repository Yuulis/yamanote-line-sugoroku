// Landing resolution at the arrival station (spec 4.1 steps 2-5, design §1).
//
// Ruleset contract (changing any of it changes every seeded game; bump the
// rulesetVersion):
// - Only the station where a move ends triggers a landing; stations passed
//   through never do, and a move that clears the game has no landing.
// - Service candidates: the distinct services stopping at the station, in
//   network (services.json) order, the ridden service included.
// - k >= 2 candidates: policy-weighted service draw; k = 1: no draw.
// - Target service of a loop goal: always `config.targetDirection`, no draw.
// - Any other service: movable directions in course order; several: one
//   direction draw (re-drawn at every landing, even when the service is
//   unchanged: rule R1-a); one movable: forced, no draw.
// - Direction weights: the policy weighs the next stops against each other,
//   and the directions that share a next stop share its weight evenly.
// - Coverage goal: the target share is split between the goal services that
//   still have an open section, and "toward" means nearer to an open section.
// - Draw order per turn: rollDie (game.ts), service draw, direction draw.

import type {
  Direction,
  GameConfig,
  GameState,
  LandingChoice,
  SegmentId,
  ServiceId,
  StationId,
} from "../../../types/network";
import { coverageOutlook, type CoverageOutlook, isCoverageGoal, rideHopsToOpenSection } from "./coverage";
import { GameEngineError } from "./errors";
import { hasFixedDirection } from "./goal";
import { movableDirections, nextStationId, type RailwayNetwork, transferOptions } from "./network";
import { targetHopDistances } from "./proximity";
import { drawWeightedIndex } from "./rng";
import type { LandingResolvedEvent } from "./types";

export interface LandingOptions {
  stationId: StationId;
  /** Canonical order, deduplicated, the ridden service included. */
  services: readonly ServiceId[];
  /** Services the lottery favours and 乗換案内 boards: the target, or every service still to cover. */
  goalServices: ReadonlySet<ServiceId>;
  /** Positive integer weights aligned with services (no GCD normalization). */
  serviceWeights: readonly number[];
  serviceDrawRequired: boolean;
  /** Fixed-direction target -> [targetDirection]; others -> movable directions in course order. */
  directionsByService: ReadonlyMap<ServiceId, readonly Direction[]>;
  /** Weights aligned with each service's direction candidates. */
  directionWeightsByService: ReadonlyMap<ServiceId, readonly number[]>;
}

/** Where a move ended and what it left covered: everything a lottery depends on. */
export type LandingPosition = Pick<GameState, "config" | "currentStationId" | "currentServiceId" | "direction"> & {
  /** The arriving move included. */
  readonly completedSegmentIds: readonly SegmentId[];
};

export interface LandingDraw {
  choice: LandingChoice;
  nextRngState: string;
}

export interface ServiceSuspension {
  serviceId: ServiceId;
  /** Inclusive: unavailable through this turn, available on the next one. */
  expiresTurn: number;
}

export interface LandingFilters {
  turn: number;
  suspensions: readonly ServiceSuspension[];
  /** The just-ridden service when a detour is pending; absent otherwise. */
  detourServiceId?: ServiceId;
  /** A transfer guide is in use: board a goal service wherever one is still a candidate. */
  boardTarget?: boolean;
}

export interface FilteredLandingOptions {
  options: LandingOptions;
  detourConsumed: boolean;
  suspensionIgnored: boolean;
}

/** Minimum candidates for a lottery; fewer means the outcome is forced. */
const LOTTERY_MIN = 2;

function invalidState(message: string): never {
  throw new GameEngineError("INVALID_STATE", message);
}

function serviceWeights(
  services: readonly ServiceId[],
  goalServices: ReadonlySet<ServiceId>,
  config: GameConfig,
  network: RailwayNetwork,
): number[] {
  const policy = config.serviceLottery;
  const bases = services.map((id) => {
    const service = network.servicesById.get(id);
    if (!service) invalidState(`Unknown service ${id}`);
    return policy.kindWeights[service.kind];
  });
  if (isCoverageGoal(config)) return coverageServiceWeights(services, goalServices, bases, policy.target);
  const targetIndex = services.indexOf(config.targetServiceId);
  if (targetIndex < 0 || services.length === 1) return bases;
  const target = policy.target;
  if (target.kind === "weight") {
    return bases.map((base, index) => index === targetIndex ? base * target.weight : base);
  }
  const otherTotal = bases.reduce((sum, base, index) => index === targetIndex ? sum : sum + base, 0);
  return bases.map((base, index) => index === targetIndex
    ? target.numerator * otherTotal
    : (target.denominator - target.numerator) * base);
}

/** The target policy applied to the goal services as a group; inside a group the base weights decide. */
function coverageServiceWeights(
  services: readonly ServiceId[],
  goalServices: ReadonlySet<ServiceId>,
  bases: readonly number[],
  target: GameConfig["serviceLottery"]["target"],
): number[] {
  const isGoal = services.map((id) => goalServices.has(id));
  const total = (goal: boolean): number => bases.reduce((sum, base, index) => isGoal[index] === goal ? sum + base : sum, 0);
  const goalTotal = total(true);
  const otherTotal = total(false);
  if (goalTotal === 0 || otherTotal === 0) return [...bases];
  const [goalFactor, otherFactor] = target.kind === "weight"
    ? [target.weight, 1]
    : [target.numerator * otherTotal, (target.denominator - target.numerator) * goalTotal];
  return bases.map((base, index) => base * (isGoal[index] ? goalFactor : otherFactor));
}

function greatestCommonDivisor(a: number, b: number): number {
  return b === 0 ? a : greatestCommonDivisor(b, a % b);
}

/** Split each next stop's weight evenly among the directions that go there, in whole numbers. */
function shareByNextStop(nextStops: readonly (StationId | undefined)[], stopWeights: readonly number[]): number[] {
  const sharing = nextStops.map((stop) => nextStops.filter((other) => other === stop).length);
  const parts = sharing.reduce((all, count) => (all * count) / greatestCommonDivisor(all, count), 1);
  return stopWeights.map((weight, index) => (weight * parts) / sharing[index]!);
}

function directionWeights(
  directions: readonly Direction[],
  serviceId: ServiceId,
  stationId: StationId,
  config: GameConfig,
  network: RailwayNetwork,
  outlook: CoverageOutlook | null,
): number[] {
  const towardWeight = config.directionLottery.towardTargetWeight;
  const awayWeight = config.directionLottery.awayFromTargetWeight ?? 1;
  if (directions.length < LOTTERY_MIN) return directions.map(() => 1);
  const nextStops = directions.map((direction) => nextStationId(network, serviceId, stationId, direction));
  if (towardWeight === 1 && awayWeight === 1) return shareByNextStop(nextStops, directions.map(() => 1));
  const distances = outlook === null ? targetHopDistances(network, config.targetServiceId) : null;
  const nextDistances = directions.map((direction, index) => {
    if (distances === null) return rideHopsToOpenSection(outlook!, network, serviceId, stationId, direction);
    const next = nextStops[index];
    return next === undefined ? Infinity : distances.get(next) ?? Infinity;
  });
  const nearest = Math.min(...nextDistances);
  const stopWeights = nextDistances.every((distance) => distance === nearest)
    ? directions.map(() => 1)
    : nextDistances.map((distance) => distance === nearest ? towardWeight : awayWeight);
  return shareByNextStop(nextStops, stopWeights);
}

/**
 * The landing options at `arrival.currentStationId` (pure, no RNG). The
 * ridden service (`arrival.currentServiceId`) must stop there.
 *
 * @throws GameEngineError `INVALID_STATE`
 */
export function landingOptions(
  arrival: LandingPosition,
  network: RailwayNetwork,
): LandingOptions {
  const { config, currentStationId: stationId, currentServiceId } = arrival;
  const services = transferOptions(network, stationId).map((option) => option.serviceId);
  if (!services.includes(currentServiceId)) {
    invalidState(`Service ${currentServiceId} does not stop at ${stationId}`);
  }
  const outlook = isCoverageGoal(config) ? coverageOutlook(arrival, network) : null;
  const goalServices = outlook?.openServiceIds ?? new Set([config.targetServiceId]);
  const directionsByService = new Map<ServiceId, readonly Direction[]>();
  const directionWeightsByService = new Map<ServiceId, readonly number[]>();
  for (const serviceId of services) {
    const directions =
      hasFixedDirection(config, serviceId)
        ? [config.targetDirection]
        : movableDirections(network, serviceId, stationId);
    if (directions.length === 0) invalidState(`Service ${serviceId} cannot leave ${stationId}`);
    directionsByService.set(serviceId, directions);
    directionWeightsByService.set(serviceId, directionWeights(directions, serviceId, stationId, config, network, outlook));
  }
  return {
    stationId,
    services,
    goalServices,
    serviceWeights: serviceWeights(services, goalServices, config, network),
    serviceDrawRequired: services.length >= LOTTERY_MIN,
    directionsByService,
    directionWeightsByService,
  };
}

/** Filter before weighting: suspension fallback first, then a pending detour, then a transfer guide. */
export function filterLandingOptions(
  options: LandingOptions,
  config: GameConfig,
  filters: LandingFilters,
  network: RailwayNetwork,
): FilteredLandingOptions {
  const suspended = new Set(filters.suspensions
    .filter((entry) => entry.expiresTurn >= filters.turn)
    .map((entry) => entry.serviceId));
  const active = options.services.filter((serviceId) => !suspended.has(serviceId));
  const suspensionIgnored = active.length === 0 && options.services.length > 0;
  let services = suspensionIgnored ? [...options.services] : active;
  let detourConsumed = false;
  if (filters.detourServiceId !== undefined) {
    const alternatives = services.filter((serviceId) => serviceId !== filters.detourServiceId);
    if (alternatives.length > 0) {
      services = alternatives;
      detourConsumed = true;
    }
  }
  if (filters.boardTarget) {
    const goalCandidates = services.filter((serviceId) => options.goalServices.has(serviceId));
    if (goalCandidates.length > 0) services = goalCandidates;
  }
  return {
    options: {
      stationId: options.stationId,
      services,
      goalServices: options.goalServices,
      serviceWeights: serviceWeights(services, options.goalServices, config, network),
      serviceDrawRequired: services.length >= LOTTERY_MIN,
      directionsByService: new Map(services.map((id) => [id, [...directionsOf(options, id)]])),
      directionWeightsByService: new Map(services.map((id) => [id, [...options.directionWeightsByService.get(id)!]])),
    },
    detourConsumed,
    suspensionIgnored,
  };
}

function directionsOf(options: LandingOptions, serviceId: ServiceId): readonly Direction[] {
  const directions = options.directionsByService.get(serviceId);
  if (!directions || !options.services.includes(serviceId)) {
    invalidState(`Service ${serviceId} cannot be boarded at ${options.stationId}`);
  }
  return directions;
}

/** The whole outcome when no choice exists (one service, one direction). */
function forcedChoice(options: LandingOptions): LandingChoice | undefined {
  const [serviceId] = options.services;
  if (serviceId === undefined || options.serviceDrawRequired) return undefined;
  const directions = directionsOf(options, serviceId);
  const [direction] = directions;
  if (direction === undefined || directions.length >= LOTTERY_MIN) return undefined;
  return { serviceId, direction };
}

/**
 * Validate a landing choice against `options` and build the landing event
 * (spec 8.1 `resolveLandingEvent`). Never appends history or bumps the turn.
 * An omitted choice is accepted only when the whole outcome is forced.
 *
 * @throws GameEngineError `INVALID_STATE` for an omitted non-forced choice,
 *   an unknown service or an ineligible direction.
 */
export function resolveLandingEvent(
  options: LandingOptions,
  ridingServiceId: ServiceId,
  choice?: LandingChoice,
): { choice: LandingChoice; event: LandingResolvedEvent } {
  const resolved = choice ?? forcedChoice(options);
  if (!resolved) invalidState(`A landing choice is required at ${options.stationId}`);
  const directionCandidates = directionsOf(options, resolved.serviceId);
  if (!directionCandidates.includes(resolved.direction)) {
    invalidState(`Direction ${resolved.direction} is not available on ${resolved.serviceId}`);
  }
  const settled = { serviceId: resolved.serviceId, direction: resolved.direction };
  return {
    choice: settled,
    event: {
      type: "landing-resolved",
      stationId: options.stationId,
      serviceCandidates: [...options.services],
      serviceId: settled.serviceId,
      serviceDrawRequired: options.serviceDrawRequired,
      directionCandidates: [...directionCandidates],
      direction: settled.direction,
      directionDrawRequired: directionCandidates.length >= LOTTERY_MIN,
      changedService: settled.serviceId !== ridingServiceId,
    },
  };
}

/**
 * Draw the landing outcome from the seeded RNG: a service draw iff k >= 2,
 * then a direction draw iff the chosen service has several candidate directions.
 * Forced choices consume no draws.
 *
 * @throws GameEngineError `INVALID_RNG_STATE`, `INVALID_STATE`
 */
export function drawLanding(options: LandingOptions, rngState: string): LandingDraw {
  let state = rngState;
  let serviceId = options.services[0];
  if (options.serviceDrawRequired) {
    if (options.serviceWeights.length !== options.services.length) invalidState("Service weights do not match candidates");
    const draw = drawWeightedIndex(state, options.serviceWeights);
    serviceId = options.services[draw.index];
    state = draw.nextRngState;
  }
  if (serviceId === undefined) invalidState(`No service stops at ${options.stationId}`);
  const directions = directionsOf(options, serviceId);
  let direction = directions[0];
  if (directions.length >= LOTTERY_MIN) {
    const weights = options.directionWeightsByService.get(serviceId);
    if (!weights || weights.length !== directions.length) invalidState("Direction weights do not match candidates");
    const draw = drawWeightedIndex(state, weights);
    direction = directions[draw.index];
    state = draw.nextRngState;
  }
  if (direction === undefined) invalidState(`Service ${serviceId} cannot leave ${options.stationId}`);
  return { choice: { serviceId, direction }, nextRngState: state };
}
