// The operator goals against the shipped data (Issue #239): their tables are written by hand.
import { beforeAll, describe, expect, it } from "vitest";
import { goalChoiceKey, readGoalChoice, writeGoalChoice } from "../../src/features/editions/goalChoice";
import { LINE_GOALS } from "../../src/features/editions/lineGoals";
import { OPERATOR_GOALS } from "../../src/features/editions/operatorGoals";
import { isLoopRecordsId, LOOP_GOAL_ID, recordsIdForGoal } from "../../src/features/editions/goalIds";
import { EDITIONS, editionForGoal, loopServiceId, selectedGoal } from "../../src/features/editions/registry";
import { coverageSections, createItemGame, type RailwayNetwork, validateConfig } from "../../src/features/game/engine";
import { completedGoalFeatureIds, createGoalModel, goalMapBadge } from "../../src/features/game/goalModel";
import { networkFromData } from "../../src/features/game/networkFromData";
import { createPresentationResolver } from "../../src/features/game/presentationResolver";
import type { StorageLike } from "../../src/features/game/store/persistence";
import type { RailwayData } from "../../src/data/loaders";
import type { GameConfig } from "../../src/types/network";
import { loadBundle } from "../e2e/fixtures/bundle";
import { LINES_OUTSIDE_OPERATOR_GOALS } from "./fixtures/coverageGoal";

const edition = EDITIONS[0];
const goals = edition.goals!;
const MAP_BUTTON_MAX_LETTERS = 4;
let data: RailwayData;
let loopNetwork: RailwayNetwork;
beforeAll(async () => {
  ({ data, network: loopNetwork } = await loadBundle("real"));
});

function networkFor(config: GameConfig): RailwayNetwork {
  const built = networkFromData(data, config, edition.expectedStationCounts);
  if (!built.ok) throw new Error(built.reason);
  return built.network;
}

function goalFor(id: string) {
  const { config } = OPERATOR_GOALS.find((goal) => goal.id === id)!;
  const network = networkFor(config);
  return { network, goal: createGoalModel(config, network, createPresentationResolver(network)) };
}

describe("operator goals", () => {
  it.each(OPERATOR_GOALS)("$label covers every line of its operator and prints its size", ({ label, config, ticket }) => {
    const network = networkFor(config);
    const services = config.coverServiceIds!.map((id) => network.servicesById.get(id));
    const operators = new Set(services.map((service) => service?.operator));
    expect(operators.size).toBe(1);
    const all = [...network.servicesById.values()].filter(({ id, operator }) =>
      operators.has(operator) && !LINES_OUTSIDE_OPERATOR_GOALS.has(id)).map(({ id }) => id);
    expect([...config.coverServiceIds!].sort()).toEqual(all.sort());

    const sections = coverageSections(config, network);
    expect(ticket.distance).toBe(`全${sections.length}区間`);
    expect(network.stationsById.get(config.startStationId)?.name).toBe(ticket.start);
    expect(createGoalModel(config, network, createPresentationResolver(network)).badge.name).toBe(label);
  });

  it.each(OPERATOR_GOALS)("$label starts a game on one of its own lines", ({ config }) => {
    const network = networkFor(config);
    expect(() => validateConfig(config, network)).not.toThrow();
    const game = createItemGame(config, "seed", network);
    expect(game).toMatchObject({ status: "playing", currentStationId: config.startStationId });
    expect(config.coverServiceIds).toContain(game.currentServiceId);
  });

  it("names each goal on the map's button in letters that fit", () => {
    for (const { config } of OPERATOR_GOALS) {
      const network = networkFor(config);
      const { name } = goalMapBadge(createGoalModel(config, network, createPresentationResolver(network)));
      expect(name.length).toBeLessThanOrEqual(MAP_BUTTON_MAX_LETTERS);
    }
  });
});

describe("goals of the edition", () => {
  it("has the lap first, unchanged, and keeps ids, saves and records apart", () => {
    expect(goals[0]).toMatchObject({ id: LOOP_GOAL_ID, config: edition.config, saveKey: edition.saveKey, ticket: edition.display.ticket });
    expect(goals).toHaveLength(1 + LINE_GOALS.length + OPERATOR_GOALS.length);
    for (const key of ["id", "label", "saveKey"] as const) expect(new Set(goals.map((goal) => goal[key])).size).toBe(goals.length);
    // Tests and support instructions find saves by this word.
    expect(goals.every(({ saveKey }) => saveKey.includes("save"))).toBe(true);
    expect(recordsIdForGoal(edition.id, LOOP_GOAL_ID)).toBe(edition.id);
    expect(goals.map(({ id }) => isLoopRecordsId(recordsIdForGoal(edition.id, id)))).toEqual(goals.map(({ id }) => id === LOOP_GOAL_ID));
  });

  it("plays the edition toward the chosen goal on the same map", () => {
    const metro = selectedGoal(edition, "tokyo-metro")!;
    const played = editionForGoal(edition, metro);
    expect(played).toMatchObject({ id: edition.id, goalId: "tokyo-metro", config: metro.config, saveKey: metro.saveKey });
    expect(played.display).toEqual({ ...edition.display, ticket: metro.ticket });
    expect(loopServiceId(played)).toBe(edition.config.targetServiceId);
  });

  it("falls back to the lap for an unknown goal and leaves an edition without goals alone", () => {
    expect(selectedGoal(edition, "gone")?.id).toBe(LOOP_GOAL_ID);
    expect(selectedGoal(edition, null)?.id).toBe(LOOP_GOAL_ID);
    const single = { ...edition, goals: undefined };
    expect(selectedGoal(single, "tokyo-metro")).toBeNull();
    expect(editionForGoal(single, null)).toBe(single);
  });
});

describe("goal choice", () => {
  it("is remembered per edition, apart from the saves", () => {
    const stored = new Map<string, string>();
    const storage: StorageLike = { getItem: (key) => stored.get(key) ?? null,
      setItem: (key, value) => { stored.set(key, value); }, removeItem: (key) => { stored.delete(key); } };
    writeGoalChoice(storage, "a", "keio");
    expect(readGoalChoice(storage, "a")).toBe("keio");
    expect(readGoalChoice(storage, "b")).toBeNull();
    expect(goalChoiceKey("a")).not.toContain("save");
  });

  it("does without storage", () => {
    const refuse = (): never => { throw new Error("blocked"); };
    const storage: StorageLike = { getItem: refuse, setItem: refuse, removeItem: refuse };
    expect(readGoalChoice(storage, "a")).toBeNull();
    expect(readGoalChoice(null, "a")).toBeNull();
    expect(() => writeGoalChoice(storage, "a", "keio")).not.toThrow();
  });
});

describe("completedGoalFeatureIds", () => {
  it("draws the sections of the lap as they are ridden", () => {
    const { config } = goals[0];
    const lap = createGoalModel(config, loopNetwork, createPresentationResolver(loopNetwork));
    const [first, second] = lap.sectionIds as [string, string];
    const features = [first, second].flatMap((id) => loopNetwork.segmentsById.get(id)!.geometryFeatureIds);
    expect(completedGoalFeatureIds(lap, [first, second, "elsewhere"], loopNetwork)).toEqual(features);
  });

  it("keeps shared track open until every section on it is ridden, whichever way", () => {
    const { goal, network } = goalFor("tokyo-metro");
    const featuresOf = (id: string) => network.segmentsById.get(id)!.geometryFeatureIds;
    const users = new Map<string, string[]>();
    for (const { id } of goal.sections) for (const feature of featuresOf(id)) users.set(feature, [...users.get(feature) ?? [], id]);
    const [feature, sections] = [...users].find(([, ids]) => ids.length > 1)!;
    expect(completedGoalFeatureIds(goal, sections.slice(1), network)).not.toContain(feature);
    const back = goal.sections.filter(({ id }) => sections.includes(id)).map(({ segmentIds }) => segmentIds.at(-1)!);
    expect(completedGoalFeatureIds(goal, back, network)).toContain(feature);
    expect(completedGoalFeatureIds(goal, goal.sectionIds, network)).toHaveLength(users.size);
  });
});
