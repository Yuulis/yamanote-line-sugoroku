// The multi-service network plus two services with branches.
//
//   M_FORK  b - q - r - s - w      like 武蔵野線: two ends past the junction r,
//                   \- t           and a delta course t - r - s - w
//   M_SIX   h - e - k - h - l - m  like 大江戸線: a train calls at h twice;
//                                  another starts at h towards m
//
// Transfer stations: b (loop, line, spur, fork) and e (loop, six).

import type { RailwayNetworkInput } from "../../../src/features/game/engine";
import type { ServiceCourse, ServicePattern, Station } from "../../../src/types/network";
import { bothWays, multiServiceInput } from "./multiService";

export const M_FORK = "m-fork";
export const M_SIX = "m-six";
export const FORK = { toW: 1, toT: 2, fromW: 3, fromT: 4, delta: 5 } as const;
export const SIX = { roundToM: 1, straightToM: 2, fromM: 3 } as const;

const COORDINATES: Station["coordinates"] = [139.9, 35.9];

function course(direction: number, stationIds: string[]): ServiceCourse {
  return { direction, label: `${stationIds.at(-1)}行き`, stationIds, end: stationIds.at(-1) === "b" ? "service-boundary" : "terminus" };
}

export function branchedService(id: string, courses: [ServiceCourse, ...ServiceCourse[]]): ServicePattern {
  const stationIds = [...new Set(courses.flatMap((each) => each.stationIds))];
  return {
    id, name: id, operator: "test", kind: "local", lineIds: [id], color: "#654321", circular: false, stationIds, courses,
    platformCoordinates: Object.fromEntries(stationIds.map((stop, index) => [stop, [139.9 + index / 1000, 35.9 - index / 1000]])),
  };
}

export function branchedInput(): RailwayNetworkInput {
  const input = multiServiceInput();
  const services = [
    branchedService(M_FORK, [
      course(FORK.toW, ["b", "q", "r", "s", "w"]), course(FORK.toT, ["b", "q", "r", "t"]),
      course(FORK.fromW, ["w", "s", "r", "q", "b"]), course(FORK.fromT, ["t", "r", "q", "b"]),
      course(FORK.delta, ["t", "r", "s", "w"]),
    ]),
    branchedService(M_SIX, [
      course(SIX.roundToM, ["h", "e", "k", "h", "l", "m"]), course(SIX.straightToM, ["h", "l", "m"]),
      course(SIX.fromM, ["m", "l", "h", "k", "e", "h"]),
    ]),
  ];
  const known = new Set(input.stations.map(({ id }) => id));
  const added = [...new Set(services.flatMap(({ stationIds }) => stationIds))].filter((id) => !known.has(id));
  return {
    ...input,
    stations: [...input.stations, ...added.map((id): Station => ({ id, name: `駅${id}`, coordinates: COORDINATES }))],
    services: [...input.services, ...services],
    segments: [
      ...input.segments,
      ...bothWays(M_FORK, ["b", "q", "r", "s", "w"]), ...bothWays(M_FORK, ["r", "t"]),
      ...bothWays(M_SIX, ["h", "e", "k", "h", "l", "m"]),
    ],
  };
}
