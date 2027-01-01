import { describe, expect, it } from "vitest";
import {
  beginItemTurn, buildRailwayNetwork, checkGoal, coverageOutlook, coverageSections, createGame, createItemGame,
  deadheadDestination, directionHint, isItemSave, itemLandingOptions, landingOptions, moveByRoll, openCoverageSections,
  playItemTurn, rapidHeadsTowardTarget, restoreGame, routeTicketOptions, serializeGame, validateConfig,
  type LandingFilters, type LandingPosition,
} from "../../src/features/game/engine";
import { advance } from "../../src/features/game/engine/movement";
import { ITEM_GAME_CONFIG } from "../../src/features/game/gameConfig";
import { networkFromData } from "../../src/features/game/networkFromData";
import { createItemSession, itemSessionView } from "../../src/features/game/itemSession";
import type { Direction, GameConfig, GameState, ItemGameState, ItemInstance } from "../../src/types/network";
import { loadBundle } from "../e2e/fixtures/bundle";
import { expressInput, M_EXPRESS, M_LINE, M_LOOP, M_SPUR, M_START, multiConfig, multiServiceInput } from "./fixtures/multiService";
import { deepFreeze } from "./fixtures/yamanote";

const network = buildRailwayNetwork(multiServiceInput(), { bothDirections: true });
const noEffects: LandingFilters = { turn: 1, suspensions: [] };
const id = (serviceId: string, from: string, to: string): string => `${serviceId}:${from}:${to}`;
const INVALID = expect.objectContaining({ code: "INVALID_CONFIG" });
const LINE_DONE = [id(M_LINE, "x", "b"), id(M_LINE, "b", "y"), id(M_LINE, "y", "d"), id(M_LINE, "d", "z")];
const SPUR_DONE = [id(M_SPUR, "b", "s1"), id(M_SPUR, "s1", "s2")];

/** Cover the line and the spur, starting at the line's x end. */
function coverageConfig(overrides: Partial<GameConfig> = {}): GameConfig {
  return {
    ...multiConfig("pass-through"), rulesetVersion: "coverage-1",
    targetServiceId: M_LINE, startStationId: "x", coverServiceIds: [M_LINE, M_SPUR],
    serviceLottery: { kindWeights: { local: 1, rapid: 1 }, target: { kind: "share", numerator: 1, denominator: 2 } },
    directionLottery: { towardTargetWeight: 3, awayFromTargetWeight: 2 },
    ...overrides,
  };
}

function at(
  stationId: string, serviceId: string, direction: Direction = 1, completedSegmentIds: string[] = [], config = coverageConfig(),
): GameState {
  return { ...createGame(config, "coverage", network), currentStationId: stationId, currentServiceId: serviceId, direction, completedSegmentIds };
}

function itemConfig(): ItemGameState["config"] {
  return { ...coverageConfig(), itemPolicy: structuredClone(ITEM_GAME_CONFIG.itemPolicy!) };
}

function holding(kind: ItemInstance["kind"], position: Partial<ItemGameState>): ItemGameState {
  return { ...createItemGame(itemConfig(), "coverage-items", network), inventory: [{ id: "held", kind }], ...position };
}

describe("both-direction network", () => {
  it("adds the missing opposite of each loop segment on the reversed geometry", () => {
    const input = multiServiceInput();
    const [first, ...others] = input.segments;
    const chained = { ...input, segments: [{ ...first!, geometryFeatureIds: ["g1", "g2"] as [string, ...string[]] }, ...others] };
    const both = buildRailwayNetwork(deepFreeze(chained), { bothDirections: true });
    expect(both.segmentsById.get(id(M_LOOP, "a", M_START))).toEqual({
      id: id(M_LOOP, "a", M_START), serviceId: M_LOOP, from: "a", to: M_START, geometryFeatureIds: ["g2", "g1"],
    });
    // Six loop segments gain an opposite; the two-way services gain nothing.
    expect(both.segmentsById.size).toBe(input.segments.length + 6);
  });

  it("leaves the network of a loop goal as the data has it", () => {
    expect(buildRailwayNetwork(multiServiceInput()).segmentsById.has(id(M_LOOP, "a", M_START))).toBe(false);
  });
});

describe("coverage goal config", () => {

  it("accepts a linear starting service and copies the service list into the game", () => {
    const config = coverageConfig();
    const game = createGame(config, "copy", network);
    expect(game.config).toEqual(config);
    expect(game.config.coverServiceIds).not.toBe(config.coverServiceIds);
  });

  it.each<[string, Partial<GameConfig>]>([
    ["an empty list", { coverServiceIds: [] }],
    ["a repeated service", { coverServiceIds: [M_LINE, M_LINE] }],
    ["an unknown service", { coverServiceIds: [M_LINE, "missing"] }],
    ["a start outside the goal", { coverServiceIds: [M_SPUR] }],
    ["a loop-goal arrival policy", { goalArrivalPolicy: "truncate-on-target-service" }],
    ["a start that faces the end of its line", { targetDirection: -1 }],
  ])("rejects %s", (_label, overrides) => {
    expect(() => validateConfig(coverageConfig(overrides), network)).toThrowError(INVALID);
  });

  it("rejects a network in which a service runs one way only", () => {
    expect(() => validateConfig(coverageConfig(), buildRailwayNetwork(multiServiceInput())))
      .toThrowError(INVALID);
  });
});

describe("covering sections", () => {
  it("counts a section once whichever way it is ridden", () => {
    const sections = coverageSections(coverageConfig(), network);
    expect(sections.map(({ serviceId, from, to }) => [serviceId, from, to])).toEqual([
      [M_LINE, "x", "b"], [M_LINE, "b", "y"], [M_LINE, "y", "d"], [M_LINE, "d", "z"], [M_SPUR, "b", "s1"], [M_SPUR, "s1", "s2"],
    ]);
    const backwards = at("x", M_LINE, 1, [id(M_LINE, "b", "x"), id(M_LINE, "x", "b"), id(M_SPUR, "s1", "b")]);
    expect(openCoverageSections(backwards, network).map(({ from, to }) => `${from}-${to}`)).toEqual(["b-y", "y-d", "d-z", "s1-s2"]);
  });

  it("counts the closing section of a circular service", () => {
    const config = coverageConfig({ targetServiceId: M_LOOP, startStationId: M_START, coverServiceIds: [M_LOOP] });
    expect(coverageSections(config, network)).toHaveLength(6);
    expect(coverageSections(config, network).at(-1)).toMatchObject({ from: "e", to: M_START });
  });

  it("clears in the middle of a move, on the hop that covers the last section", () => {
    const before = at("b", M_LINE, 1, [...LINE_DONE.filter((item) => item !== id(M_LINE, "y", "d")), ...SPUR_DONE]);
    const { state, events } = moveByRoll(before, 6, network);
    expect(state).toMatchObject({ status: "completed", currentStationId: "d" });
    expect(checkGoal(state, network)).toBe(true);
    expect(state.movementHistory.at(-1)).toMatchObject({ stopReason: "goal", landing: null });
    expect(events.at(-1)).toMatchObject({ type: "goal-reached" });
  });

  it("clears by riding the last section backwards", () => {
    const before = at("b", M_LINE, -1, [...LINE_DONE.slice(1), ...SPUR_DONE]);
    expect(moveByRoll(before, 1, network).state).toMatchObject({ status: "completed", currentStationId: "x" });
  });

  it("does not clear at the start station while a section is open", () => {
    const before = at("b", M_LINE, -1, [...LINE_DONE.slice(1), SPUR_DONE[0]!]);
    expect(moveByRoll(before, 1, network).state).toMatchObject({ status: "playing", currentStationId: "x" });
  });
});

describe("coverage lottery", () => {
  const position = (stationId: string, serviceId: string, completedSegmentIds: string[] = [], config = coverageConfig()): LandingPosition =>
    ({ config, currentStationId: stationId, currentServiceId: serviceId, direction: 1, completedSegmentIds });

  it("splits the target share between the goal lines that still have open sections", () => {
    const options = landingOptions(position("b", M_LINE), network);
    expect(options.services).toEqual([M_LOOP, M_LINE, M_SPUR]);
    expect([...options.goalServices].sort()).toEqual([M_LINE, M_SPUR]);
    // Half for the two goal lines together, half for the loop.
    expect(options.serviceWeights).toEqual([2, 1, 1]);
  });

  it("stops favouring a line once it is fully covered", () => {
    const share = { kind: "share" as const, numerator: 3, denominator: 4 };
    const config = coverageConfig({ serviceLottery: { kindWeights: { local: 1, rapid: 1 }, target: share } });
    const options = landingOptions(position("b", M_LINE, SPUR_DONE, config), network);
    expect([...options.goalServices]).toEqual([M_LINE]);
    // The line keeps 3/4 (6 of 8); the loop and the finished spur share the rest.
    expect(options.serviceWeights).toEqual([1, 6, 1]);
  });

  it("uses the base weights when no candidate, or every candidate, has open sections", () => {
    expect(landingOptions(position("d", M_LINE, LINE_DONE), network).serviceWeights).toEqual([1, 1]);
    const all = coverageConfig({ coverServiceIds: [M_LINE, M_SPUR, M_LOOP] });
    expect(landingOptions(position("b", M_LINE, [], all), network).serviceWeights).toEqual([1, 1, 1]);
  });

  it("draws every line's direction, favouring the nearer open section", () => {
    const options = landingOptions(position("d", M_LINE, [...LINE_DONE.slice(0, 3), ...SPUR_DONE]), network);
    // Only d-z is open: +1 covers it at once.
    expect(options.directionsByService.get(M_LINE)).toEqual([1, -1]);
    expect(options.directionWeightsByService.get(M_LINE)).toEqual([3, 2]);
    expect(options.directionsByService.get(M_LOOP)).toEqual([1, -1]);
  });

  it("weighs the arriving move, not the state before it", () => {
    // One stop from y finishes the line, so at d it no longer gets the 3/4 share.
    const state = holding("local", {
      currentStationId: "y", completedSegmentIds: [LINE_DONE[0]!, LINE_DONE[1]!, LINE_DONE[3]!, SPUR_DONE[0]!],
    });
    state.config.serviceLottery.target = { kind: "share", numerator: 3, denominator: 4 };
    const { record } = playItemTurn(state, { command: { items: [{ kind: "local", instanceId: "held" }] } }, network);
    expect(record).toMatchObject({ toStationId: "d", stopReason: "roll" });
    expect(record!.landingSnapshot!.services.map(({ serviceId, weight }) => [serviceId, weight])).toEqual([[M_LOOP, 1], [M_LINE, 1]]);
  });

  it("boards any line with open sections when a transfer guide is in use", () => {
    const options = (completed: string[]) =>
      itemLandingOptions(position("b", M_LINE, completed), { ...noEffects, boardTarget: true }, network).options.services;
    expect(options([])).toEqual([M_LINE, M_SPUR]);
    expect(options(LINE_DONE)).toEqual([M_SPUR]);
  });
});

describe("coverage item hints", () => {
  it("counts the hops before a ride covers something", () => {
    // Only the spur is open. From y, b is one hop back and three hops ahead through the loop.
    const hint = directionHint(at("y", M_LINE, 1, LINE_DONE), network);
    expect(hint.directions).toEqual([
      { direction: 1, nextStationId: "d", targetHops: 3 }, { direction: -1, nextStationId: "b", targetHops: 1 },
    ]);
    expect(hint.closerDirections).toEqual([-1]);
    expect(rapidHeadsTowardTarget(at("y", M_LINE, -1, LINE_DONE), network)).toBe(true);
    expect(rapidHeadsTowardTarget(at("y", M_LINE, 1, LINE_DONE), network)).toBe(false);
  });

  it("marks the lines with open sections among the route-ticket candidates", () => {
    expect(routeTicketOptions(at("b", M_LINE, 1, LINE_DONE), noEffects, network).candidates).toEqual([
      { serviceId: M_LOOP, isTarget: false }, { serviceId: M_LINE, isTarget: false }, { serviceId: M_SPUR, isTarget: true },
    ]);
  });

  it("deadheads to the nearest open section and boards the ride that covers it", () => {
    const onlySpurEnd = [...LINE_DONE, SPUR_DONE[0]!];
    expect(deadheadDestination(at("y", M_LINE, 1, onlySpurEnd), network))
      .toEqual({ fromStationId: "y", toStationId: "s1", serviceId: M_SPUR, direction: 1, distance: 2 });
    expect(deadheadDestination(at("s2", M_SPUR, -1, onlySpurEnd), network))
      .toEqual({ fromStationId: "s2", toStationId: "s2", serviceId: M_SPUR, direction: -1, distance: 0 });
  });

  it("allows a direction ticket on the starting line, which a loop goal forbids", () => {
    const state = holding("direction-ticket", { currentStationId: "y" });
    const command = { items: [{ kind: "direction-ticket" as const, instanceId: "held", direction: -1 as const }] };
    const { pending } = beginItemTurn(state, command, network).state;
    expect(pending).toMatchObject({ kind: "roll", resolvedRide: { serviceId: M_LINE, direction: -1 } });
  });

  it("offers the same choices in the session view", () => {
    const viewOf = (state: ItemGameState) => itemSessionView(createItemSession(state.config, "coverage-items", network, 1, state), network)!;
    expect(viewOf(holding("direction-ticket", { currentStationId: "y" })).usableItems[0]).toMatchObject({ usable: true, reason: null });
    // At y with only the spur left, one stop back is a stop of the spur; ahead there is none.
    const guide = (direction: Direction, effects?: Partial<ItemGameState["effects"]>) => {
      const state = holding("transfer-guide", { currentStationId: "y", direction, completedSegmentIds: [...LINE_DONE] });
      return viewOf({ ...state, effects: { ...state.effects, ...effects } }).hints.transferGuide;
    };
    expect(guide(-1)).toBe("reachable");
    expect(guide(1)).toBe("out-of-reach");
    expect(guide(-1, { suspensions: [{ serviceId: M_SPUR, expiresTurn: 9 }] })).toBe("suspended");
  });
});

describe("a goal line that skips stations", () => {
  const express = buildRailwayNetwork(expressInput(), { bothDirections: true });
  const config = coverageConfig({ targetServiceId: M_EXPRESS, coverServiceIds: [M_EXPRESS], sectionServiceIds: [M_LINE] });
  const names = (state: GameState) => openCoverageSections(state, express).map(({ from, to }) => `${from}-${to}`);
  const there = (stationId: string, serviceId: string, completedSegmentIds: string[] = [], direction: Direction = 1): GameState =>
    ({ ...createGame(config, "express", express), currentStationId: stationId, currentServiceId: serviceId, direction, completedSegmentIds });

  it("counts the sections of the line with every station", () => {
    expect(coverageSections(config, express)).toMatchObject([
      { serviceId: M_EXPRESS, from: "x", to: "b", segmentIds: [id(M_LINE, "x", "b"), id(M_LINE, "b", "x"), id(M_EXPRESS, "x", "y"), id(M_EXPRESS, "y", "x")] },
      { from: "b", to: "y" }, { from: "y", to: "d" }, { from: "d", to: "z" },
    ]);
  });

  it("covers what it runs through, as the other line does station by station", () => {
    expect(names(there("x", M_EXPRESS, [id(M_EXPRESS, "y", "x")]))).toEqual(["y-d", "d-z"]);
    expect(names(there("x", M_EXPRESS, [id(M_LINE, "b", "y")]))).toEqual(["x-b", "y-d", "d-z"]);
  });

  it("clears on one hop that covers the last two sections", () => {
    const { state, events } = moveByRoll(there("x", M_EXPRESS, [id(M_LINE, "y", "d"), id(M_LINE, "d", "z")]), 2, express);
    expect(state).toMatchObject({ status: "completed", currentStationId: "y" });
    expect(events.at(-1)).toMatchObject({ type: "goal-reached", step: 1 });
  });

  it("does not clear on a hop that covers nothing new", () => {
    const before = there("x", M_EXPRESS, [id(M_EXPRESS, "x", "y")]);
    expect(advance(before, 1, express)).toMatchObject({ cleared: false, stationId: "y", stopReason: "roll" });
  });

  it("sends the deadhead train to a stop of the goal line, even when a station between is nearer", () => {
    const open = [id(M_EXPRESS, "y", "z")];
    expect(deadheadDestination(there("s1", M_SPUR, open), express)).toMatchObject({ toStationId: "x", serviceId: M_EXPRESS, direction: 1, distance: 2 });
    expect(deadheadDestination(there("b", M_LINE, open), express).serviceId).toBe(M_EXPRESS);
  });

  it("saves and restores a game, but not for a goal with other sections", () => {
    const items = { ...config, itemPolicy: structuredClone(ITEM_GAME_CONFIG.itemPolicy!) };
    let state = createItemGame({ ...items, itemPolicy: { ...items.itemPolicy, dropChancePerMille: 0 } }, "express", express);
    for (let turn = 0; turn < 300 && state.status === "playing"; turn += 1) state = playItemTurn(state, {}, express).state;
    expect(state.status).toBe("completed");
    const save = serializeGame(state);
    expect(restoreGame(save, express, { expectedConfig: state.config, requireSeededRolls: true })).toEqual(state);
    const { sectionServiceIds: _sections, ...own } = state.config;
    expect(() => restoreGame(save, express, { expectedConfig: own })).toThrowError(expect.objectContaining({ code: "CONFIG_MISMATCH" }));
  });

  it("never makes the player oversleep on the goal line, in play or in a save", () => {
    const itemPolicy = { ...structuredClone(ITEM_GAME_CONFIG.itemPolicy!), dropChancePerMille: 1000, harmfulChancePercent: 100 };
    const asleepOn = new Set<string>();
    let forged = 0;
    for (let seed = 0; seed < 40; seed += 1) {
      let state = createItemGame({ ...config, itemPolicy }, `sleep-${seed}`, express);
      while (state.status === "playing" && state.turn < 100) {
        const before = state;
        state = playItemTurn(before, {}, express).state;
        if (state.effects.oversleepPending) asleepOn.add(state.currentServiceId);
        const last = state.movementHistory.at(-1)!;
        const drop = last.itemEvents.at(-1);
        if (before.effects.detourPending || drop?.type !== "harmful-scheduled" || drop.effect !== "detour") continue;
        // The same turn with another harmful item: only the seed speaks against it, except on the goal line.
        const fake: ItemGameState = {
          ...state, effects: { ...state.effects, detourPending: false, oversleepPending: true },
          movementHistory: [...state.movementHistory.slice(0, -1), {
            ...last, itemEvents: [...last.itemEvents.slice(0, -1), { type: "harmful-scheduled", item: "oversleep", effect: "oversleep" }],
          }],
        };
        const restore = () => restoreGame(serializeGame(fake), express, { expectedConfig: fake.config });
        const onGoalLine = state.currentServiceId === M_EXPRESS;
        if (onGoalLine) forged += 1;
        expect(restore).toThrowError(expect.objectContaining({ code: onGoalLine ? "INVALID_SAVE" : "RNG_MISMATCH" }));
      }
      expect(restoreGame(serializeGame(state), express, { expectedConfig: state.config, requireSeededRolls: true })).toEqual(state);
    }
    expect(asleepOn.size).toBeGreaterThan(0);
    expect(asleepOn).not.toContain(M_EXPRESS);
    expect(forged).toBeGreaterThan(0);
  });

  it.each([
    ["no lines", { sectionServiceIds: [] }],
    ["an unknown line", { sectionServiceIds: ["missing"] }],
    ["the goal line itself", { sectionServiceIds: [M_EXPRESS] }],
    ["a loop goal", { targetServiceId: M_LOOP, startStationId: M_START, coverServiceIds: undefined }],
  ])("rejects %s", (_case, overrides) => {
    const { coverServiceIds, ...rest } = { ...config, ...overrides } as GameConfig;
    expect(() => validateConfig(coverServiceIds ? { ...rest, coverServiceIds } : rest, express)).toThrowError(INVALID);
  });

  it("needs a line along every hop of the goal line", () => {
    expect(() => coverageSections({ ...config, sectionServiceIds: [M_SPUR] }, express)).toThrowError(expect.objectContaining({ code: "INVALID_NETWORK" }));
  });
});

describe("coverage games and saves", () => {
  function play(seed: string): ItemGameState[] {
    const states = [createItemGame(itemConfig(), seed, network)];
    while (states.at(-1)!.status === "playing" && states.length < 500) {
      let { state } = playItemTurn(states.at(-1)!, {}, network);
      if (state.pending?.kind === "discard") {
        state = playItemTurn(states.at(-1)!, { discardedInstanceId: state.pending.item.id }, network).state;
      }
      states.push(state);
    }
    return states;
  }

  it.each(["coverage-a", "coverage-b", "coverage-c"])("plays %s to the end and restores every turn", (seed) => {
    const states = play(seed);
    const last = states.at(-1)!;
    expect(last.status).toBe("completed");
    expect(coverageOutlook(last, network).openSections).toEqual([]);
    for (const state of states.slice(0, -1)) expect(openCoverageSections(state, network)).not.toEqual([]);
    for (const state of states) {
      const restored = restoreGame(serializeGame(state), network, { expectedConfig: state.config, requireSeededRolls: true });
      expect(isItemSave(restored)).toBe(true);
      expect(restored).toEqual(state);
    }
    // The clear screen still asks for the item view of a finished game.
    expect(itemSessionView(createItemSession(last.config, seed, network, 1, last), network)!.hints.deadheadRecommended).toBe(false);
  });

  it("rejects a save made for another goal", () => {
    const save = serializeGame(play("coverage-a")[2]!);
    const restore = (expectedConfig: GameConfig) => restoreGame(save, network, { expectedConfig, requireSeededRolls: true });
    const MISMATCH = expect.objectContaining({ code: "CONFIG_MISMATCH" });
    expect(() => restore({ ...itemConfig(), coverServiceIds: [M_LINE] })).toThrowError(MISMATCH);
    const { coverServiceIds: _goal, ...loop } = itemConfig();
    expect(() => restore(loop)).toThrowError(MISMATCH);
  });

  it("rejects a save that claims a clear it did not reach", () => {
    const state = { ...play("coverage-a")[2]!, status: "completed" as const };
    expect(() => restoreGame(serializeGame(state), network, { expectedConfig: state.config })).toThrowError(
      expect.objectContaining({ code: "INVALID_SAVE" }),
    );
  });
});

describe("coverage goals on the shipped network", () => {
  it("runs the Yamanote line both ways and accepts every operator as a goal", async () => {
    const { data, network: loopNetwork } = await loadBundle("real");
    const allServices = [...loopNetwork.servicesById.values()];
    const operators = new Set(allServices.map((service) => service.operator));
    expect(operators.size).toBeGreaterThanOrEqual(10);
    for (const operator of operators) {
      const services = allServices.filter((service) => service.operator === operator);
      const [first] = services;
      const config: GameConfig = {
        ...ITEM_GAME_CONFIG, goalArrivalPolicy: "pass-through", coverServiceIds: services.map((service) => service.id),
        targetServiceId: first!.id, startStationId: first!.stationIds[0]!, targetDirection: 1,
      };
      // Checks the derived segments against the published geometry as well.
      const result = networkFromData(data, config);
      if (!result.ok) throw new Error(`${operator}: ${result.reason}`);
      expect(result.network.segmentsById.size).toBe(loopNetwork.segmentsById.size + 30);
      expect(result.network.segmentsById.has("jr-yamanote:shinagawa:takanawa-gateway")).toBe(true);
      expect(result.network.segmentsById.has("jr-yamanote:takanawa-gateway:shinagawa")).toBe(true);
    }
  }, 20_000); // One network per operator: 46 of them.
});
