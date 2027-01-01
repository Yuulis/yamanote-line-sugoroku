// Distances to the target, in directed gameplay hops. Transfers at a shared
// station are free; a rapid service segment is one hop regardless of geometry.

import type { Segment, ServiceId, StationId } from "../../../types/network";
import { GameEngineError } from "./errors";
import { type RailwayNetwork, serviceCourses, servicePairs } from "./network";

// Built networks, including nested records and arrays, are immutable by contract.
// This identity-keyed cache has no invalidation; edits require building a new network.
const cache = new WeakMap<RailwayNetwork, Map<ServiceId, ReadonlyMap<StationId, number>>>();
const adjacencyCache = new WeakMap<RailwayNetwork, ReadonlyMap<StationId, readonly Segment[]>>();
const predecessorCache = new WeakMap<RailwayNetwork, ReadonlyMap<StationId, readonly StationId[]>>();

export interface NearestTargetStation {
  stationId: StationId;
  /** Directed hops. */
  distance: number;
}

/** Segments some train runs over, in network order: a one-way loop also has the track of the other way round. */
function riddenSegments(network: RailwayNetwork): readonly Segment[] {
  const ridden = new Set([...network.servicesById.values()].flatMap((service) =>
    serviceCourses(service).flatMap(({ direction }) => servicePairs(service, direction))
      .map(([from, to]) => JSON.stringify([service.id, from, to]))));
  return [...network.segmentsById.values()].filter(({ serviceId, from, to }) => ridden.has(JSON.stringify([serviceId, from, to])));
}

function forwardAdjacency(network: RailwayNetwork): ReadonlyMap<StationId, readonly Segment[]> {
  const cached = adjacencyCache.get(network);
  if (cached) return cached;
  const adjacency = new Map<StationId, Segment[]>();
  for (const segment of riddenSegments(network)) {
    const next = adjacency.get(segment.from) ?? [];
    next.push(segment);
    adjacency.set(segment.from, next);
  }
  adjacencyCache.set(network, adjacency);
  return adjacency;
}

/** The directed segments a train can leave a station on, in network order. */
export function segmentsFrom(network: RailwayNetwork, stationId: StationId): readonly Segment[] {
  return forwardAdjacency(network).get(stationId) ?? [];
}

/**
 * Forward BFS over directed segments. Ties at the first reachable depth use
 * target station order, independently of adjacency or service iteration order.
 * @throws GameEngineError `INVALID_STATE` for an unknown origin or no path,
 *   `INVALID_NETWORK` for an unknown target service.
 */
export function nearestTargetStation(
  network: RailwayNetwork,
  targetServiceId: ServiceId,
  from: StationId,
): NearestTargetStation {
  const target = network.servicesById.get(targetServiceId);
  if (!target) throw new GameEngineError("INVALID_NETWORK", `Unknown target service ${targetServiceId}`);
  return nearestStation(network, target.stationIds, from);
}

/**
 * The nearest of `candidates` by directed hops; ties use candidate order.
 * @throws GameEngineError `INVALID_STATE` for an unknown origin or no path.
 */
export function nearestStation(
  network: RailwayNetwork,
  candidates: readonly StationId[],
  from: StationId,
): NearestTargetStation {
  if (!network.stationsById.has(from)) throw new GameEngineError("INVALID_STATE", `Unknown origin station ${from}`);
  const seen = new Set<StationId>([from]);
  let frontier: StationId[] = [from];
  for (let distance = 0; frontier.length > 0; distance += 1) {
    const reached = new Set(frontier);
    const stationId = candidates.find((id) => reached.has(id));
    if (stationId !== undefined) return { stationId, distance };
    const next: StationId[] = [];
    for (const station of frontier) {
      for (const { to: neighbour } of segmentsFrom(network, station)) {
        if (seen.has(neighbour)) continue;
        seen.add(neighbour);
        next.push(neighbour);
      }
    }
    frontier = next;
  }
  throw new GameEngineError("INVALID_STATE", `No target station reachable from ${from}`);
}

/**
 * Reverse-edge multi-source BFS from every target stop. Missing map entries
 * are unreachable (callers compare them as Infinity). Cache by immutable
 * network identity and target id; neither input is mutated. Landing calls
 * this only when the direction policy differs from uniform.
 */
export function targetHopDistances(
  network: RailwayNetwork,
  targetServiceId: ServiceId,
): ReadonlyMap<StationId, number> {
  const cached = cache.get(network)?.get(targetServiceId);
  if (cached) return cached;
  const target = network.servicesById.get(targetServiceId);
  if (!target) throw new GameEngineError("INVALID_NETWORK", `Unknown target service ${targetServiceId}`);
  const distances = hopDistancesTo(network, target.stationIds);
  const targets = cache.get(network) ?? new Map<ServiceId, ReadonlyMap<StationId, number>>();
  targets.set(targetServiceId, distances);
  cache.set(network, targets);
  return distances;
}

function predecessorsOf(network: RailwayNetwork): ReadonlyMap<StationId, readonly StationId[]> {
  const cached = predecessorCache.get(network);
  if (cached) return cached;
  const predecessors = new Map<StationId, StationId[]>();
  for (const segments of forwardAdjacency(network).values()) for (const segment of segments) {
    const incoming = predecessors.get(segment.to) ?? [];
    incoming.push(segment.from);
    predecessors.set(segment.to, incoming);
  }
  predecessorCache.set(network, predecessors);
  return predecessors;
}

/** Directed hops from every station to the nearest of `stationIds`; unreachable stations are absent. */
export function hopDistancesTo(
  network: RailwayNetwork,
  stationIds: readonly StationId[],
): ReadonlyMap<StationId, number> {
  const predecessors = predecessorsOf(network);
  const distances = new Map<StationId, number>(stationIds.map((stationId) => [stationId, 0]));
  const queue = [...distances.keys()];
  for (let head = 0; head < queue.length; head += 1) {
    const stationId = queue[head]!;
    const nextDistance = distances.get(stationId)! + 1;
    for (const predecessor of predecessors.get(stationId) ?? []) {
      if (distances.has(predecessor)) continue;
      distances.set(predecessor, nextDistance);
      queue.push(predecessor);
    }
  }
  return distances;
}
