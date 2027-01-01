import { describe, expect, it } from "vitest";
import {
  advanceWithMode, beginItemTurn, buildRailwayNetwork, coverageSections, createGame, createItemGame, directionHint,
  itemLandingOptions, landingOptions, movableDirections, nextStationId, openCoverageSections, playItemTurn, playTurn,
  resolveItemDiscard, restoreGame, serializeGame, stopsAhead, validateConfig,
} from "../../src/features/game/engine";
import { advance, type GamePosition } from "../../src/features/game/engine/movement";
import { isServicePattern } from "../../src/data/guards";
import { ITEM_GAME_CONFIG } from "../../src/features/game/gameConfig";
import { endpointKindAt } from "../../src/features/game/gameSummary";
import { displayedHeading } from "../../src/features/game/mapGuidance";
import { directionLabel } from "../../src/features/game/presentation";
import { deriveRouteRail } from "../../src/features/game/routeRail";
import { deriveTargetProximity } from "../../src/features/game/targetProximity";
import type { GameConfig, ItemGameState, ServiceCourse, ServicePattern } from "../../src/types/network";
import { branchedInput, FORK, M_FORK, M_SIX, SIX } from "./fixtures/branched";
import { loadBundle } from "../e2e/fixtures/bundle";
import { bothWays, LOOP_SEGMENT_IDS, M_LOOP, M_START, multiConfig, multiServiceInput } from "./fixtures/multiService";

const network = buildRailwayNetwork(branchedInput(), { bothDirections: true });
const INVALID_NETWORK = expect.objectContaining({ code: "INVALID_NETWORK" });
const INVALID_CONFIG = expect.objectContaining({ code: "INVALID_CONFIG" });
const INVALID_STATE = expect.objectContaining({ code: "INVALID_STATE" });

function at(stationId: string, serviceId: string, direction: number, completedSegmentIds: string[] = [], config = multiConfig()): GamePosition {
  return { ...createGame(config, "courses", network), currentStationId: stationId, currentServiceId: serviceId, direction, completedSegmentIds };
}

function weighted(overrides: Partial<GameConfig> = {}): GameConfig {
  return { ...multiConfig(), directionLottery: { towardTargetWeight: 3, awayFromTargetWeight: 2 }, ...overrides };
}

function drawAt(stationId: string, serviceId: string, config = weighted()): [direction: number, weight: number][] {
  const options = landingOptions(at(stationId, serviceId, nextDirection(serviceId, stationId), [], config), network);
  const weights = options.directionWeightsByService.get(serviceId)!;
  return options.directionsByService.get(serviceId)!.map((direction, index) => [direction, weights[index]!]);
}

function nextDirection(serviceId: string, stationId: string): number {
  return movableDirections(network, serviceId, stationId)[0]!;
}

describe("courses of a branched service", () => {
  it("runs through the junction to the destination of the course", () => {
    expect([...stopsAhead(network, M_FORK, "b", FORK.toW)]).toEqual(["q", "r", "s", "w"]);
    expect([...stopsAhead(network, M_FORK, "b", FORK.toT)]).toEqual(["q", "r", "t"]);
    expect([...stopsAhead(network, M_FORK, "t", FORK.delta)]).toEqual(["r", "s", "w"]);
    expect(advance(at("q", M_FORK, FORK.toT), 6, network)).toMatchObject({
      stationId: "t", stopReason: "endpoint", unusedPips: 4, traversedSegmentIds: [`${M_FORK}:q:r`, `${M_FORK}:r:t`],
    });
  });

  it("offers one direction per ride that is left, not per course", () => {
    expect(movableDirections(network, M_FORK, "q")).toEqual([FORK.toW, FORK.toT, FORK.fromW]);
    expect(movableDirections(network, M_FORK, "r")).toEqual([FORK.toW, FORK.toT, FORK.fromW]);
    expect(movableDirections(network, M_FORK, "s")).toEqual([FORK.toW, FORK.fromW]);
    expect(movableDirections(network, M_FORK, "t")).toEqual([FORK.fromT, FORK.delta]);
    expect(movableDirections(network, M_FORK, "w")).toEqual([FORK.fromW]);
  });

  it("boards at the first call and passes the second one", () => {
    expect(movableDirections(network, M_SIX, "h")).toEqual([SIX.roundToM, SIX.straightToM, SIX.fromM]);
    expect(["e", "l", "k"]).toEqual([1, 2, 3].map((direction) => nextStationId(network, M_SIX, "h", direction)));
    const passing = advance(at("e", M_SIX, SIX.roundToM), 4, network);
    expect(passing).toMatchObject({ stationId: "m", stopReason: "roll" });
    expect(passing.traversedSegmentIds).toEqual([`${M_SIX}:e:k`, `${M_SIX}:k:h`, `${M_SIX}:h:l`, `${M_SIX}:l:m`]);
    expect(advance(at("l", M_SIX, SIX.fromM), 6, network)).toMatchObject({ stationId: "h", stopReason: "endpoint", unusedPips: 2 });
    expect([...stopsAhead(network, M_SIX, "h", SIX.roundToM, "k")]).toEqual(["l", "m"]);
  });

  it("follows the course in item movement", () => {
    // Only e is a transfer stop, so one rapid pip from m runs up to it.
    expect(advanceWithMode(at("m", M_SIX, SIX.fromM), { mode: "rapid", pips: 1 }, network)).toMatchObject({ stationId: "e", physicalHops: 4 });
    expect(advanceWithMode(at("b", M_FORK, FORK.toT), { mode: "oversleep" }, network))
      .toMatchObject({ stationId: "t", physicalHops: 3 });
  });

  it("rejects a direction the service does not have", () => {
    expect(() => advanceWithMode(at("q", M_FORK, -1), { mode: "local" }, network)).toThrowError(INVALID_STATE);
  });

  it("copies the courses, so later edits of the input change nothing", () => {
    const input = branchedInput();
    const built = buildRailwayNetwork(input);
    input.services.at(-1)!.courses![0].stationIds.reverse();
    expect(built.servicesById.get(M_SIX)!.courses![0].stationIds[1]).toBe("e");
  });
});

describe("the direction lottery", () => {
  it("weighs next stops first and shares each one's weight among its courses", () => {
    // b is on the loop: q is one hop off it, r two, s and t three.
    expect(drawAt("q", M_FORK)).toEqual([[FORK.toW, 2], [FORK.toT, 2], [FORK.fromW, 6]]);
    expect(drawAt("r", M_FORK)).toEqual([[FORK.toW, 2], [FORK.toT, 2], [FORK.fromW, 3]]);
    expect(drawAt("t", M_FORK)).toEqual([[FORK.fromT, 1], [FORK.delta, 1]]);
    // h is next to e, which is on the loop.
    expect(drawAt("h", M_SIX)).toEqual([[SIX.roundToM, 3], [SIX.straightToM, 2], [SIX.fromM, 2]]);
  });

  it("without a pull towards the goal still gives each next stop the same chance", () => {
    expect(drawAt("q", M_FORK, multiConfig())).toEqual([[FORK.toW, 1], [FORK.toT, 1], [FORK.fromW, 2]]);
  });

  it("names every direction that is favoured in the hint", () => {
    const hint = directionHint(at("q", M_FORK, FORK.toW), network);
    expect(hint.directions.map(({ direction, nextStationId: next }) => [direction, next])).toEqual([[1, "r"], [2, "r"], [3, "b"]]);
    expect(hint.closerDirections).toEqual([FORK.fromW]);
    expect(directionHint(at("t", M_FORK, FORK.fromT), network).closerDirections).toEqual([]);
  });
});

describe("items on a branched service", () => {
  const config: ItemGameState["config"] = { ...weighted(), rulesetVersion: "courses-items", itemPolicy: structuredClone(ITEM_GAME_CONFIG.itemPolicy!) };
  const holding = (stationId: string, serviceId: string, direction: number): ItemGameState => ({
    ...createItemGame(config, "courses-items", network), currentStationId: stationId, currentServiceId: serviceId, direction,
    inventory: [{ id: "held", kind: "direction-ticket" }],
  });
  const ticket = (direction: number) => ({ items: [{ kind: "direction-ticket" as const, instanceId: "held", direction }] });

  it("lets a direction ticket choose any destination still ahead", () => {
    expect(playItemTurn(holding("q", M_FORK, FORK.toW), { command: ticket(FORK.toT) }, network).record)
      .toMatchObject({ resolvedRide: { serviceId: M_FORK, direction: FORK.toT } });
  });

  it("refuses a duplicate ride, an unknown one, and a ticket without a choice", () => {
    expect(() => beginItemTurn(holding("q", M_FORK, FORK.toW), ticket(FORK.fromT), network)).toThrowError(INVALID_STATE);
    expect(() => beginItemTurn(holding("q", M_FORK, FORK.toW), ticket(9), network)).toThrowError(INVALID_STATE);
    expect(() => beginItemTurn(holding("w", M_FORK, FORK.fromW), ticket(FORK.fromW), network)).toThrowError(INVALID_STATE);
  });

  it("suspends the line as one service", () => {
    const suspended = { turn: 1, suspensions: [{ serviceId: M_FORK, expiresTurn: 3 }] };
    const { options } = itemLandingOptions(at("b", M_FORK, FORK.toW), suspended, network);
    expect(options.services).not.toContain(M_FORK);
  });

  it("restores seeded games that rode the branches", () => {
    const ridden = new Set<string>();
    for (let seed = 0; seed < 10; seed += 1) {
      let state = createItemGame(config, `courses-${seed}`, network);
      for (let turn = 0; turn < 60 && state.status === "playing"; turn += 1) {
        state = playItemTurn(state, { command: { items: [] } }, network).state;
        if (state.pending?.kind === "discard") state = resolveItemDiscard(state, state.inventory[0]!.id).state;
      }
      for (const record of state.movementHistory) {
        if (record.kind === "item-ride") ridden.add(`${record.resolvedRide.serviceId}:${record.resolvedRide.direction}`);
      }
      expect(restoreGame(serializeGame(state), network, { expectedConfig: config, requireSeededRolls: true })).toEqual(state);
    }
    expect(ridden).toContain(`${M_FORK}:${FORK.toT}`);
    expect(ridden).toContain(`${M_SIX}:${SIX.fromM}`);
  });
});

describe("saves", () => {
  it("replays a seeded game over every course", () => {
    const directions = new Set<string>();
    for (const seed of Array.from({ length: 40 }, (_, index) => index)) {
      let state = createGame(weighted(), `courses-${seed}`, network);
      for (let turn = 0; turn < 200 && state.status === "playing"; turn += 1) state = playTurn(state, network).state;
      for (const { serviceId, direction } of state.movementHistory) directions.add(`${serviceId}:${direction}`);
      expect(restoreGame(serializeGame(state), network, { expectedConfig: state.config, requireSeededRolls: true })).toEqual(state);
    }
    for (const { id, courses } of [network.servicesById.get(M_FORK)!, network.servicesById.get(M_SIX)!]) {
      for (const { direction } of courses!) expect(directions).toContain(`${id}:${direction}`);
    }
  });

  it.each([0, 1.5, 9])("rejects the direction %s", (direction) => {
    const state = createGame(weighted(), "courses-a", network);
    expect(() => restoreGame(serializeGame({ ...state, direction }), network, { expectedConfig: state.config })).toThrowError();
  });
});

describe("goals", () => {
  it("covers each section of a branched service once, whichever course ran it", () => {
    const config: GameConfig = { ...multiConfig("pass-through"), targetServiceId: M_FORK, startStationId: "b", coverServiceIds: [M_FORK, M_SIX] };
    const sections = coverageSections(config, network);
    expect(sections.map(({ from, to }) => `${from}${to}`)).toEqual(["bq", "qr", "rs", "sw", "rt", "he", "ek", "kh", "hl", "lm"]);
    const completedSegmentIds = [`${M_FORK}:r:q`, `${M_FORK}:t:r`];
    expect(openCoverageSections({ config, completedSegmentIds }, network)).toHaveLength(sections.length - 2);
  });

  it("clears where a line ends at the start with pips to spare", () => {
    const base = branchedInput();
    const stub = { ...base.services[1]!, id: "stub", stationIds: ["x", M_START] } as ServicePattern;
    const ending = buildRailwayNetwork({ ...base, services: [...base.services, stub], segments: [...base.segments, ...bothWays("stub", ["x", M_START])] });
    const position = { ...at("x", "stub", 1, LOOP_SEGMENT_IDS), config: weighted() };
    expect(() => validateConfig(weighted(), ending)).not.toThrow();
    expect(advance(position, 5, ending)).toMatchObject({ stopReason: "goal", stationId: M_START, unusedPips: 4 });
    expect(advance({ ...position, completedSegmentIds: [] }, 5, ending)).toMatchObject({ stopReason: "endpoint" });
    expect(() => validateConfig(multiConfig("exact-stop"), ending)).toThrowError(INVALID_CONFIG);
  });

  it("needs track data for every course", () => {
    const input = branchedInput();
    const gap = buildRailwayNetwork({ ...input, segments: input.segments.filter(({ id }) => id !== `${M_FORK}:t:r`) });
    expect(() => validateConfig(weighted(), gap)).toThrowError(INVALID_CONFIG);
  });
});

describe("network validation", () => {
  const withCourses = (change: (courses: ServiceCourse[]) => void) => {
    const input = branchedInput();
    change(input.services.find(({ id }) => id === M_FORK)!.courses as ServiceCourse[]);
    return () => buildRailwayNetwork(input);
  };

  it.each<[string, (courses: ServiceCourse[]) => void]>([
    ["two courses with one number", (courses) => { courses[1]!.direction = 1; }],
    ["course number 0", (courses) => { courses[1]!.direction = 0; }],
    ["a stop the service does not have", (courses) => { courses[1]!.stationIds.push("elsewhere"); }],
    ["a stop twice in a row", (courses) => { courses[1]!.stationIds.push("t"); }],
    ["a course of one stop", (courses) => { courses[1]!.stationIds = ["b"]; }],
    ["a stop no train leaves", (courses) => { courses.splice(2, 1); }],
    ["no course", (courses) => { courses.length = 0; }],
  ])("rejects %s", (_label, change) => {
    expect(withCourses(change)).toThrowError(INVALID_NETWORK);
  });

  it("rejects a segment that no course runs", () => {
    const input = branchedInput();
    expect(() => buildRailwayNetwork({ ...input, segments: [...input.segments, ...bothWays(M_FORK, ["s", "t"])] })).toThrowError(INVALID_NETWORK);
  });
});

describe("the data guard", () => {
  const branched = branchedInput().services.at(-1)!;
  const plain = multiServiceInput().services[1]!;

  it("accepts courses in place of two directions", () => {
    expect(isServicePattern(branched)).toBe(true);
    expect(isServicePattern(plain)).toBe(true);
  });

  it.each<[string, unknown]>([
    ["no courses", { ...branched, courses: [] }],
    ["a course without a label", { ...branched, courses: [{ ...branched.courses![0], label: "" }] }],
    ["a course number 0", { ...branched, courses: [{ ...branched.courses![0], direction: 0 }] }],
    ["an unknown end", { ...branched, courses: [{ ...branched.courses![0], end: "somewhere" }] }],
    ["courses on a loop", { ...branched, circular: true }],
    ["courses and direction labels", { ...branched, directionLabels: { forward: "f", backward: "b" } }],
    ["neither courses nor direction labels", { ...plain, directionLabels: undefined }],
  ])("rejects %s", (_label, value) => {
    expect(isServicePattern(value)).toBe(false);
  });
});

describe("what the screen shows of a course", () => {
  const ride = { serviceId: M_SIX, direction: SIX.roundToM };

  it("names the destination", () => {
    expect(directionLabel(network, M_FORK, FORK.toT)).toBe("t行き");
    expect(directionLabel(network, M_FORK, 9)).toBe("9");
  });

  it("says how the train ends only where it does", () => {
    const hops = (count: number) => ({ traversedSegmentIds: Array<string>(count).fill("hop") });
    expect(endpointKindAt(network, { serviceId: M_FORK, direction: FORK.toT }, { fromStationId: "q", ...hops(2) })).toBe("terminus");
    expect(endpointKindAt(network, { serviceId: M_FORK, direction: FORK.fromW }, { fromStationId: "q", ...hops(1) })).toBe("service-boundary");
    expect(endpointKindAt(network, ride, { fromStationId: "k", ...hops(1) })).toBeNull();
    expect(endpointKindAt(network, { serviceId: M_SIX, direction: SIX.fromM }, { fromStationId: "k", ...hops(2) })).toBe("terminus");
  });

  it("draws the rail around the call the train is at", () => {
    const boarding = deriveRouteRail({ ...ride, stationId: "h" }, network)!;
    expect(boarding.stops[0]).toMatchObject({ current: true, end: true });
    const passing = deriveRouteRail({ ...ride, stationId: "h", previousStationId: "k" }, network)!;
    expect(passing.stops.map(({ current, end }) => [current, end])).toEqual([[false, false], [true, false], [false, false], [false, true]]);
    expect(deriveRouteRail({ ...ride, direction: 9, stationId: "h" }, network)).toBeNull();
  });

  it("points the marker on from the second call, and as it came at the end", () => {
    const boarding = displayedHeading({ stationId: "h" }, ride, network);
    const passing = displayedHeading({ stationId: "h", previousStationId: "k" }, ride, network);
    expect(passing).toBe(displayedHeading({ stationId: "h" }, { serviceId: M_SIX, direction: SIX.straightToM }, network));
    expect(passing).not.toBe(boarding);
    const arrived = displayedHeading({ stationId: "h", previousStationId: "e" }, { serviceId: M_SIX, direction: SIX.fromM }, network);
    expect(arrived).toBe(displayedHeading({ stationId: "e" }, { serviceId: M_SIX, direction: SIX.fromM }, network));
  });

  it("tells nearer from farther by the stop that comes next", () => {
    const input = { stationId: "h", ride, targetServiceId: M_LOOP, targetComplete: false };
    expect(deriveTargetProximity(input, network)).toMatchObject({ hops: 1, trend: "closer" });
    expect(deriveTargetProximity({ ...input, previousStationId: "k" }, network)).toMatchObject({ hops: 1, trend: "farther" });
  });
});

describe("the loop of ユーカリが丘線 on the shipped network", async () => {
  const { network: shipped } = await loadBundle("real");
  const LINE = "yukarigaoka";
  const TERMINUS = "keisei-yukarigaoka";
  const ride = (from: string, direction: number): string[] => [...stopsAhead(shipped, LINE, from, direction)];

  it("is ridden one way only, and leads back to the terminus", () => {
    expect(ride(TERMINUS, 1)).toEqual([
      "yukarigaoka-chiku-center", "yukarigaoka-koen", "yukarigaoka-joshidai", "yukarigaoka-chugakko", "yukarigaoka-ino",
      "yukarigaoka-koen", "yukarigaoka-chiku-center", TERMINUS,
    ]);
    for (const station of ["yukarigaoka-joshidai", "yukarigaoka-chugakko", "yukarigaoka-ino"]) {
      expect(movableDirections(shipped, LINE, station)).toEqual([-1]);
      expect(ride(station, -1).at(-1)).toBe(TERMINUS);
    }
    expect(directionLabel(shipped, LINE, -1)).toBe("ユーカリが丘方面");
  });

  it("offers both ways where two trains part, and one at the terminus", () => {
    expect(movableDirections(shipped, LINE, "yukarigaoka-koen")).toEqual([-1, 1]);
    expect(movableDirections(shipped, LINE, TERMINUS)).toEqual([1]);
  });
});
