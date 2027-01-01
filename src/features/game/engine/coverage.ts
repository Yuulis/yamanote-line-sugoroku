// Coverage goals (Issue #239): ride every section of a set of services. A
// section counts once, whichever direction it is ridden in. A goal service that
// skips stations is measured on the lines that do not (Issue #313): one hop of
// it covers every section it runs through.

import type { Direction, GameConfig, SegmentId, ServiceId, ServicePattern, StationId } from "../../../types/network";
import { GameEngineError } from "./errors";
import { findSegment, movableDirections, nextStationId, type RailwayNetwork, serviceCourses, serviceSections } from "./network";
import { hopDistancesTo } from "./proximity";

export interface CoverageSection {
  readonly serviceId: ServiceId;
  readonly from: StationId;
  readonly to: StationId;
  /** Riding any of these directed segments covers the section; the first two run from end to end of it, there and back. */
  readonly segmentIds: readonly [forward: SegmentId, backward: SegmentId, ...others: SegmentId[]];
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

function serviceOf(network: RailwayNetwork, serviceId: ServiceId): ServicePattern {
  const service = network.servicesById.get(serviceId);
  if (!service) throw new GameEngineError("INVALID_NETWORK", `Unknown service ${serviceId}`);
  return service;
}

function bothWays(network: RailwayNetwork, serviceId: ServiceId, from: StationId, to: StationId): [SegmentId, SegmentId] {
  const segmentId = (start: StationId, end: StationId): SegmentId => {
    const segment = findSegment(network, serviceId, start, end);
    if (!segment) throw new GameEngineError("INVALID_NETWORK", `Service ${serviceId} has no segment ${start} -> ${end}`);
    return segment.id;
  };
  return [segmentId(from, to), segmentId(to, from)];
}

/** The stops of a line between two of its stations, both included; undefined when it does not run between them. */
function stopsBetween(service: ServicePattern, from: StationId, to: StationId): readonly StationId[] | undefined {
  for (const { stationIds } of serviceCourses(service)) {
    const start = stationIds.indexOf(from);
    const end = stationIds.indexOf(to);
    if (start >= 0 && end >= 0) return start < end ? stationIds.slice(start, end + 1) : stationIds.slice(end, start + 1).reverse();
  }
  return undefined;
}

/** Sections of goal services that skip stations: between neighbouring stops of the lines on their track, each once. */
function skippedSections(
  serviceIds: readonly ServiceId[], sectionServiceIds: readonly ServiceId[], network: RailwayNetwork,
): readonly CoverageSection[] {
  const lines = sectionServiceIds.map((id) => serviceOf(network, id));
  const pairKey = (from: StationId, to: StationId): string => JSON.stringify(from < to ? [from, to] : [to, from]);
  const sections = new Map<string, { serviceId: ServiceId; from: StationId; to: StationId; segmentIds: SegmentId[] }>();
  const hops = serviceIds.flatMap((serviceId) => serviceSections(serviceOf(network, serviceId)).map(([from, to]) => {
    const line = lines.find((candidate) => stopsBetween(candidate, from, to) !== undefined);
    if (!line) throw new GameEngineError("INVALID_NETWORK", `No section line runs from ${from} to ${to}`);
    return { serviceId, from, to, stops: stopsBetween(line, from, to)! };
  }));
  for (const { serviceId, stops } of hops) {
    for (const [index, to] of stops.entries()) {
      const from = stops[index - 1];
      if (from === undefined || sections.has(pairKey(from, to))) continue;
      sections.set(pairKey(from, to), { serviceId, from, to, segmentIds: [] });
    }
  }
  // The lines come first: their segments run from end to end of a section.
  for (const line of lines) {
    for (const [from, to] of serviceSections(line)) {
      const section = sections.get(pairKey(from, to));
      section?.segmentIds.push(...bothWays(network, line.id, section.from, section.to));
    }
  }
  for (const { serviceId, from, to, stops } of hops) {
    const ids = bothWays(network, serviceId, from, to);
    for (const [index, stop] of stops.entries()) {
      if (index > 0) sections.get(pairKey(stops[index - 1]!, stop))!.segmentIds.push(...ids);
    }
  }
  return [...sections.values()].map(({ segmentIds, ...section }) => {
    const [forward, backward, ...others] = segmentIds;
    return { ...section, segmentIds: [forward!, backward!, ...others] };
  });
}

/** Every section of the goal services, in service and stop order. */
export function coverageSections(config: GameConfig, network: RailwayNetwork): readonly CoverageSection[] {
  const serviceIds = config.coverServiceIds ?? [];
  const key = JSON.stringify([serviceIds, config.sectionServiceIds]);
  const cached = sectionCache.get(network)?.get(key);
  if (cached) return cached;
  const sections = config.sectionServiceIds
    ? skippedSections(serviceIds, config.sectionServiceIds, network)
    : serviceIds.flatMap((serviceId) => serviceSections(serviceOf(network, serviceId)).map(([from, to]): CoverageSection => ({
      serviceId, from, to, segmentIds: bothWays(network, serviceId, from, to),
    })));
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
