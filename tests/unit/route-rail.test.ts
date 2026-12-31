import { describe, expect, it } from "vitest";
import type { ServicePattern } from "../../src/types/network";
import type { RailwayNetwork } from "../../src/features/game/engine";
import { deriveRouteRail } from "../../src/features/game/routeRail";

const directionLabels = { forward: "forward", backward: "backward" };
const LINEAR = { id: "linear", stationIds: ["a", "b", "c", "d", "e", "f", "g"], circular: false, directionLabels };
const LOOP = { id: "loop", stationIds: ["a", "b", "c", "d", "e", "f"], circular: true, directionLabels };
const network = {
  servicesById: new Map([LINEAR, LOOP].map((service) => [service.id, service as unknown as ServicePattern])),
} as unknown as RailwayNetwork;

function rail(serviceId: string, stationId: string, direction: 1 | -1) {
  const model = deriveRouteRail({ serviceId, stationId, direction }, network);
  return model && { ...model, stops: model.stops.map((stop) => `${stop.x}${stop.current ? "*" : ""}${stop.end ? "|" : ""}`) };
}

describe("route rail", () => {
  it("runs through both edges in the middle of a service", () => {
    expect(rail("linear", "c", 1)).toEqual({ lineFrom: 0, lineTo: 276, arrow: true, stops: ["18", "76*", "134", "192", "250"] });
    expect(rail("linear", "b", 1)).toEqual({ lineFrom: 18, lineTo: 276, arrow: true, stops: ["18|", "76*", "134", "192", "250"] });
  });

  it("stops at a service end inside the drawn stretch", () => {
    expect(rail("linear", "d", 1)).toEqual({ lineFrom: 0, lineTo: 250, arrow: false, stops: ["18", "76*", "134", "192", "250|"] });
    expect(rail("linear", "f", 1)).toEqual({ lineFrom: 0, lineTo: 134, arrow: false, stops: ["18", "76*", "134|"] });
    expect(rail("linear", "g", 1)).toEqual({ lineFrom: 0, lineTo: 76, arrow: false, stops: ["18", "76*|"] });
  });

  it("starts at the current station when it leaves from a service end", () => {
    expect(rail("linear", "a", 1)).toEqual({ lineFrom: 76, lineTo: 276, arrow: true, stops: ["76*|", "134", "192", "250"] });
    expect(rail("linear", "g", -1)).toEqual({ lineFrom: 76, lineTo: 276, arrow: true, stops: ["76*|", "134", "192", "250"] });
  });

  it("wraps a circular service over its seam in both directions", () => {
    for (const [station, direction] of [["a", 1], ["f", 1], ["a", -1], ["f", -1]] as const) {
      expect(rail("loop", station, direction)).toEqual({
        lineFrom: 0, lineTo: 276, arrow: true, stops: ["18", "76*", "134", "192", "250"],
      });
    }
  });

  it("draws nothing for a station that is not on the service", () => {
    expect(rail("linear", "elsewhere", 1)).toBeNull();
    expect(rail("missing", "a", 1)).toBeNull();
  });
});
