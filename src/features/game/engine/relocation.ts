// The way a deadhead train takes: fewest hops, then fewest changes of line.

import type { Segment, SegmentId, ServiceId, StationId } from "../../../types/network";
import { GameEngineError } from "./errors";
import { type RailwayNetwork, serviceCourses, servicePairs } from "./network";
import { hopDistancesTo, segmentsFrom } from "./proximity";
import type { SegmentTraversedEvent } from "./types";

interface Reached {
  readonly segment: Segment | null;
  readonly changes: number;
  readonly before: Reached | null;
}

/**
 * A shortest route over the directed segments, as their ids. Among routes of
 * equal length the one that changes lines least wins, staying on
 * `ridingServiceId` if it can; what is still equal is decided by segment order.
 *
 * @throws GameEngineError `INVALID_STATE` when there is no route.
 */
export function shortestRoute(
  network: RailwayNetwork, from: StationId, to: StationId, ridingServiceId: ServiceId,
): SegmentId[] {
  const distances = hopDistancesTo(network, [to]);
  const total = distances.get(from);
  if (total === undefined) throw new GameEngineError("INVALID_STATE", `No route from ${from} to ${to}`);
  // The best way to every station of this distance, one for each line it can be reached by.
  let layer = new Map<StationId, Map<ServiceId, Reached>>([[from, new Map([[ridingServiceId, { segment: null, changes: 0, before: null }]])]]);
  for (let left = total - 1; left >= 0; left -= 1) {
    const next = new Map<StationId, Map<ServiceId, Reached>>();
    for (const [stationId, ways] of layer) {
      for (const segment of segmentsFrom(network, stationId)) {
        if (distances.get(segment.to) !== left) continue;
        const arrivals = next.get(segment.to) ?? new Map<ServiceId, Reached>();
        next.set(segment.to, arrivals);
        for (const [serviceId, before] of ways) {
          const changes = before.changes + (serviceId === segment.serviceId ? 0 : 1);
          const best = arrivals.get(segment.serviceId);
          if (!best || changes < best.changes) arrivals.set(segment.serviceId, { segment, changes, before });
        }
      }
    }
    layer = next;
  }
  const ends = [...layer.get(to)!.values()];
  const fewest = Math.min(...ends.map(({ changes }) => changes));
  const route: SegmentId[] = [];
  let step: Reached | null = ends.find(({ changes }) => changes === fewest)!;
  for (; step?.segment; step = step.before) route.unshift(step.segment.id);
  return route;
}

/**
 * The hops of a relocation over `segmentIds`, which may belong to several
 * lines; null when they are not one chain that starts at `from`.
 */
export function relocationHops(
  network: RailwayNetwork, from: StationId, segmentIds: readonly SegmentId[], completedSegmentIds: readonly SegmentId[] = [],
): SegmentTraversedEvent[] | null {
  const completed = new Set(completedSegmentIds);
  const hops: SegmentTraversedEvent[] = [];
  let stationId = from;
  for (const segmentId of segmentIds) {
    const segment = network.segmentsById.get(segmentId);
    const service = segment && network.servicesById.get(segment.serviceId);
    if (!service || segment.from !== stationId) return null;
    const course = serviceCourses(service).find(({ direction }) =>
      servicePairs(service, direction).some(([start, end]) => start === segment.from && end === segment.to));
    if (!course) return null;
    hops.push({
      type: "segment-traversed", step: hops.length + 1, serviceId: service.id, direction: course.direction, segmentId,
      fromStationId: segment.from, toStationId: segment.to, newlyCompleted: !completed.has(segmentId),
    });
    completed.add(segmentId);
    stationId = segment.to;
  }
  return hops;
}
