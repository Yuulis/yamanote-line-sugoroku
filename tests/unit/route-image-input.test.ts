import { describe, expect, it } from "vitest";
import { EDITIONS } from "../../src/features/editions/registry";
import type { ClearResult, ClearRoute } from "../../src/features/game/clearResult";
import { buildRailwayNetwork } from "../../src/features/game/engine";
import { createPresentationResolver } from "../../src/features/game/presentationResolver";
import { buildRouteImageInput } from "../../src/features/game/routeImageInput";
import type { GameState } from "../../src/types/network";
import { M_START, multiServiceInput } from "./fixtures/multiService";

const network = buildRailwayNetwork(multiServiceInput());
const presentation = createPresentationResolver(network);
const display = EDITIONS[0]!.display;
const railwayCredit = { source: "鉄道データ", licenseName: "CC BY 4.0", licenseUrl: null };
const firstSegment = network.segmentsById.get("m-loop:start:a")!;

function leg(serviceId: string, color: string): ClearRoute["legs"][number] {
  return { firstStepIndex: 0, endStepIndexExclusive: 1, serviceId, lineGroupId: presentation.lineGroupId(serviceId), color };
}

function build(route: ClearRoute | null, movementHistory: readonly object[]) {
  const game = { movementHistory, config: { startStationId: M_START, targetServiceId: "m-loop" , targetDirection: 1 } } as unknown as GameState;
  const result = { route, summary: { turns: 3, moves: 2, transfers: 1 } } as unknown as ClearResult;
  return buildRouteImageInput({ game, result, network, presentation, display, railwayCredit });
}

function routeOf(legs: ClearRoute["legs"]): ClearRoute {
  return { steps: [], legs, turnSpans: [], bounds: [[139, 35], [140, 36]] };
}

describe("buildRouteImageInput", () => {
  it("returns null when the route cannot be drawn", () => {
    expect(build(null, [])).toBeNull();
  });

  it("lists each ridden line once, in the order of the first ride, in the colour of the route", () => {
    const other = [...network.servicesById.keys()].find((id) => presentation.lineGroupId(id) !== presentation.lineGroupId("m-loop"))!;
    const input = build(routeOf([leg(other, "#112233"), leg("m-loop", "#445566"), leg(other, "#112233")]), [])!;
    expect(input.riddenLines.map(({ groupId, color }) => [groupId, color])).toEqual([
      [presentation.lineGroupId(other), "#112233"], [presentation.lineGroupId("m-loop"), "#445566"],
    ]);
  });

  it("counts ridden stations and the destination of a deadhead", () => {
    const elsewhere = [...network.stationsById.keys()].find((id) => id !== firstSegment.from && id !== firstSegment.to)!;
    const input = build(routeOf([]), [
      { traversedSegmentIds: [firstSegment.id] },
      { kind: "deadhead", traversedSegmentIds: [], toStationId: elsewhere },
    ])!;
    expect(input.collection).toMatchObject({ visitedStations: 3, riddenLines: 1 });
  });

  it("names the target line, the goal, the edition and the site", () => {
    const input = build(routeOf([]), [])!;
    expect(input.targetLine.groupId).toBe(presentation.lineGroupId("m-loop"));
    expect(input.goalName).toBe(network.stationsById.get(M_START)!.name);
    expect(input).toMatchObject({
      title: display.title, editionName: display.subtitle, siteLabel: "yamanote-line-sugoroku.vercel.app",
      logoUrl: expect.stringMatching(/logo\.png$/),
    });
  });
});
