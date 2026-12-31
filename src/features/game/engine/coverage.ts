// Coverage goals (Issue #239): ride every section of a set of services. A
// section counts once, whichever direction it is ridden in.

import type { Direction, GameConfig, SegmentId, ServiceId, StationId } from "../../../types/network";
import { GameEngineError } from "./errors";
import { findSegment, movableDirections, nextStationId, type RailwayNetwork, serviceSections } from "./network";
import { hopDistancesTo } from "./proximity";

export interface CoverageSection {
  readonly serviceId: ServiceId;
  readonly from: StationId;
  readonly to: StationId;
  /** The two directed segments; riding either one covers the section. */
  readonly segmentIds: readonly [forward: SegmentId, backward: SegmentId];
}

/** What is left of a coverage goal, and how far it is from every station. */
export interface CoverageOutlook {
  readonly openSections: readonly CoverageSection[];
  /** Goal services that still have an open section. */
  readonly openServiceIds: ReadonlySet<ServiceId>;
  /** Directed segments that would cover an open section. */
  readonly openSegmentIds: ReadonlySet<SegmentId>;
  /** Directed hops to the nearest station on an open section; 0 on one. */
  readonly distances: ReadonlyMap<StationId, number>;
}

type CoverageProgress = {
  readonly config: GameConfig;
  readonly completedSegmentIds: readonly SegmentId[];
};

// Built networks are immutable by contract, so the section list never changes.
const sectionCache = new WeakMap<RailwayNetwork, Map<string, readonly CoverageSection[]>>();

// One turn asks for the same outlook many times; keyed by content, not identity.
const latestOutlook = new WeakMap<RailwayNetwork, { key: string; outlook: CoverageOutlook }>();

export function isCoverageGoal(config: Pick<GameConfig, "coverServiceIds">): boolean {
  return config.coverServiceIds !== undefined;
}

/** Every section of the goal services, in service and stop order. */
export function coverageSections(config: GameConfig, network: RailwayNetwork): readonly CoverageSection[] {
  const serviceIds = config.coverServiceIds ?? [];
  const key = JSON.stringify(serviceIds);
  const cached = sectionCache.get(network)?.get(key);
  if (cached) return cached;
  const segmentId = (serviceId: ServiceId, from: StationId, to: StationId): SegmentId => {
    const segment = findSegment(network, serviceId, from, to);
    if (!segment) throw new GameEngineError("INVALID_NETWORK", `Service ${serviceId} has no segment ${from} -> ${to}`);
    return segment.id;
  };
  const sections = serviceIds.flatMap((serviceId) => {
    const service = network.servicesById.get(serviceId);
    if (!service) throw new GameEngineError("INVALID_NETWORK", `Unknown service ${serviceId}`);
    return serviceSections(service).map(([from, to]): CoverageSection => ({
      serviceId, from, to, segmentIds: [segmentId(serviceId, from, to), segmentId(serviceId, to, from)],
    }));
  });
  const byGoal = sectionCache.get(network) ?? new Map<string, readonly CoverageSection[]>();
  byGoal.set(key, sections);
  sectionCache.set(network, byGoal);
  return sections;
}

export function openCoverageSections(
  { config, completedSegmentIds }: CoverageProgress,
  network: RailwayNetwork,
): readonly CoverageSection[] {
  const completed = new Set(completedSegmentIds);
  return coverageSections(config, network).filter(({ segmentIds }) => !segmentIds.some((id) => completed.has(id)));
}

export function coverageOutlook(progress: CoverageProgress, network: RailwayNetwork): CoverageOutlook {
  const openSections = openCoverageSections(progress, network);
  const key = openSections.map(({ segmentIds }) => segmentIds[0]).join("|");
  const latest = latestOutlook.get(network);
  if (latest?.key === key) return latest.outlook;
  const outlook = buildOutlook(openSections, network);
  latestOutlook.set(network, { key, outlook });
  return outlook;
}

function buildOutlook(openSections: readonly CoverageSection[], network: RailwayNetwork): CoverageOutlook {
  return {
    openSections,
    openServiceIds: new Set(openSections.map(({ serviceId }) => serviceId)),
    openSegmentIds: new Set(openSections.flatMap(({ segmentIds }) => segmentIds)),
    distances: hopDistancesTo(network, openSections.flatMap(({ from, to }) => [from, to])),
  };
}

/**
 * Hops a ride needs before it can cover an open section: 0 when its next hop
 * is one, otherwise the hops to a station on one (Infinity when unreachable).
 */
export function rideHopsToOpenSection(
  outlook: CoverageOutlook,
  network: RailwayNetwork,
  serviceId: ServiceId,
  stationId: StationId,
  direction: Direction,
): number {
  const next = nextStationId(network, serviceId, stationId, direction);
  if (next === undefined) return Infinity;
  const segment = findSegment(network, serviceId, stationId, next);
  if (segment && outlook.openSegmentIds.has(segment.id)) return 0;
  return 1 + (outlook.distances.get(next) ?? Infinity);
}

/** The first goal ride from `stationId` whose next hop is open: service order, then direction order. */
export function openRideAt(
  outlook: CoverageOutlook,
  config: GameConfig,
  network: RailwayNetwork,
  stationId: StationId,
): { serviceId: ServiceId; direction: Direction } | undefined {
  for (const serviceId of config.coverServiceIds ?? []) {
    for (const direction of movableDirections(network, serviceId, stationId)) {
      if (rideHopsToOpenSection(outlook, network, serviceId, stationId, direction) === 0) return { serviceId, direction };
    }
  }
  return undefined;
}
