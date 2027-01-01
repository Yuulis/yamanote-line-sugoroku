// The goals about a line or two (Issue #238) against the shipped data: a lap of the Osaka Loop, both loops, 新快速.
import { beforeAll, describe, expect, it } from "vitest";
import { LINE_GOALS, OSAKA_LOOP_GOAL_ID } from "../../src/features/editions/lineGoals";
import { EDITIONS, goalTrackOf, selectedGoal, editionForGoal } from "../../src/features/editions/registry";
import { createItemGame, playItemTurn, type RailwayNetwork } from "../../src/features/game/engine";
import { createGoalModel, type GoalModel, goalMapBadge } from "../../src/features/game/goalModel";
import { networkFromData } from "../../src/features/game/networkFromData";
import { mainStationName } from "../../src/features/game/presentation";
import { createPresentationResolver, type PresentationResolver } from "../../src/features/game/presentationResolver";
import { buildRulesGuide } from "../../src/features/game/rulesGuide";
import type { GameConfig } from "../../src/types/network";
import { loadBundle } from "../e2e/fixtures/bundle";

const MAP_BUTTON_MAX_LETTERS = 4;
const TURN_CAP = 2000;
const YAMANOTE_SECTIONS = 30;
const edition = EDITIONS[0];
const goalOf = (id: string) => LINE_GOALS.find((goal) => goal.id === id)!;
const played = new Map<string, { network: RailwayNetwork; presentation: PresentationResolver; goal: GoalModel }>();

beforeAll(async () => {
  const { data } = await loadBundle("real");
  const metadata = data.manifest.ok ? data.manifest.value.uiPresentation : undefined;
  for (const { id, config } of LINE_GOALS) {
    const built = networkFromData(data, config, edition.expectedStationCounts);
    if (!built.ok) throw new Error(`${id}: ${built.reason}`);
    const presentation = createPresentationResolver(built.network, metadata);
    played.set(id, { network: built.network, presentation, goal: createGoalModel(config, built.network, presentation) });
  }
});

/** One game without items, with the station of every turn. */
function play(config: GameConfig, network: RailwayNetwork, seed = "line-goals") {
  let game = createItemGame({ ...config, itemPolicy: { ...config.itemPolicy!, dropChancePerMille: 0 } }, seed, network);
  while (game.status === "playing" && game.turn < TURN_CAP) game = playItemTurn(game, {}, network).state;
  return game;
}

describe("line goals", () => {
  it.each(LINE_GOALS)("$label prints its size and start, and can be played to the end", ({ id, config, ticket }) => {
    const { network, goal, presentation } = played.get(id)!;
    expect(ticket.distance).toBe(`全${goal.requiredCount}区間`);
    expect(mainStationName(network, config.startStationId, presentation)).toBe(ticket.start);
    const game = play(config, network);
    expect(game.status).toBe("completed");
    expect(goal.completedCount(game.completedSegmentIds)).toBe(goal.requiredCount);
    if (goal.returnStationId !== null) expect(game.currentStationId).toBe(goal.returnStationId);
  });

  it("starts the game of both loops on either of them, for the same sections and rules", () => {
    const { network, goal, presentation } = played.get("both-loops")!;
    const { starts, config: own, ticket: ownTicket } = goalOf("both-loops");
    expect(starts!.map(({ ticket }) => ticket.start)).toEqual(["大阪", "新橋"]);
    expect(starts![0]).toEqual({ config: own, ticket: ownTicket });
    for (const { config, ticket } of starts!) {
      expect(mainStationName(network, config.startStationId, presentation)).toBe(ticket.start);
      expect({ ...config, startStationId: "", targetServiceId: "" }).toEqual({ ...own, startStationId: "", targetServiceId: "" });
      // The map draws the same array again only when it is the same.
      expect(config.coverServiceIds).toBe(own.coverServiceIds);
      const game = play(config, network, "a");
      expect(game).toMatchObject({ status: "completed", config: { startStationId: config.startStationId } });
      expect(goal.completedCount(game.completedSegmentIds)).toBe(goal.requiredCount);
    }
    expect(LINE_GOALS.filter((candidate) => candidate.starts).map(({ id }) => id)).toEqual(["both-loops"]);
  });

  it("names lines, not the railway company, and fits the map's button", () => {
    const names = Object.fromEntries([...played].map(([id, { goal }]) => [id, [goal.copy.name, goal.badge.code]]));
    expect(names).toEqual({ "both-loops": ["山手線・大阪環状線", null], "osaka-loop": ["大阪環状線", "O"], "special-rapid": ["新快速", "A"] });
    for (const { goal } of played.values()) expect(goalMapBadge(goal).name.length).toBeLessThanOrEqual(MAP_BUTTON_MAX_LETTERS);
  });

  it("speaks of the Osaka Loop wherever the lap speaks of the Yamanote Line", () => {
    const { goal: { copy, milestones }, network, presentation } = played.get(OSAKA_LOOP_GOAL_ID)!;
    const { config } = goalOf(OSAKA_LOOP_GOAL_ID);
    expect(copy.clearSummary("大阪")).toBe("大阪環状線の外回り全19区間を踏破し、大阪に戻りました。");
    expect(copy.shareHeadline("山手線すごろく")).toBe("山手線すごろくを大阪環状線一周でクリア！");
    expect(milestones.map(({ count }) => count)).toEqual([5, 9, 14, 18]);
    const rules = buildRulesGuide(config, { targetServiceName: copy.name, targetDirectionLabel: "外回り", startStationName: "大阪", targetSegmentCount: 19 });
    const words = JSON.stringify([copy, copy.directionDistance(3), copy.directionDistance(Infinity), rules.items, rules.sections.filter(({ id }) => id !== "together")]);
    expect(words).not.toMatch(/山手線|新橋|全30/);
    expect(network.servicesById.get(config.targetServiceId)?.circular).toBe(true);
    expect(presentation.stationName("osaka")).toContain("梅田");
  });

  it("counts the special rapid station by station over its whole range", () => {
    const { goal, network } = played.get("special-rapid")!;
    const ends = new Set(goal.sections.flatMap(({ from, to }) => [from, to]));
    for (const id of ["tsuruga", "banshu-ako", "kamigori", "seta", "ogoto-onsen"]) expect(ends).toContain(id);
    const special = network.servicesById.get("jrw-special-rapid")!;
    expect(special.stationIds).not.toContain("seta");
    expect(goal.completedCount(["jrw-special-rapid:ishiyama:minami-kusatsu"])).toBe(2);
    // The lines drawn as the goal are the ones with every station; both run between Kyoto and Yamashina.
    expect(goal.completedCount(["jrw-kosei:kyoto:yamashina", "jrw-kyoto-kobe:yamashina:kyoto"])).toBe(1);
    expect(goalTrackOf(editionForGoal(edition, selectedGoal(edition, "special-rapid")))).toBe(goalOf("special-rapid").config.sectionServiceIds);
    const rules = buildRulesGuide(goalOf("special-rapid").config, { targetServiceName: "新快速", sectionLineNames: goal.sectionLineNames });
    expect(JSON.stringify(rules)).toContain("琵琶湖・京都・神戸線、北陸線、山陽線、赤穂線、湖西線に乗っても踏破");
  });

  it("draws the Osaka Loop less often than the Yamanote Line", () => {
    const rules = (config: GameConfig) => JSON.stringify(buildRulesGuide(config, { targetServiceName: "環状線" }));
    expect(rules(goalOf(OSAKA_LOOP_GOAL_ID).config)).toContain("環状線があるときは、3分の1の確率");
    expect(rules(edition.config)).toContain("環状線があるときは、2分の1の確率");
  });

  it("draws the special rapid as often as the other lines together, and both loops more often", () => {
    const rules = (id: string) => JSON.stringify(buildRulesGuide(goalOf(id).config, { targetServiceName: "目標", targetLinesName: "目標の線" }));
    expect(rules("special-rapid")).toContain("目標の線があるときは、2分の1の確率");
    expect(rules("both-loops")).toContain("目標の線があるときは、4分の3の確率");
  });

  it("promises no oversleeping on the line of a goal about a single line only", () => {
    const promise = "次に乗る路線が新快速のときは、寝過ごしは出ません。";
    const told = LINE_GOALS.filter(({ config }) => JSON.stringify(buildRulesGuide(config, { targetServiceName: "新快速" })).includes(promise));
    expect(told.map(({ id }) => id)).toEqual(["special-rapid"]);
  });

  it("calls a single line by its name alone", () => {
    const { goal: { copy } } = played.get("special-rapid")!;
    expect(copy.itemEffects["transfer-guide"]).toBe("着いた駅に、未踏破の区間が残る新快速があれば、次は必ずその路線に乗れる");
    const rules = buildRulesGuide(goalOf("special-rapid").config, { targetServiceName: copy.name, targetLinesName: copy.linesName });
    expect(JSON.stringify(rules)).not.toContain("新快速の路線");
  });

  it("runs the Yamanote Line both ways unless a lap of it is the goal", () => {
    const sections = (network: RailwayNetwork) => [...network.segmentsById.values()].filter(({ serviceId }) => serviceId === "jr-yamanote").length;
    for (const { network } of played.values()) expect(sections(network)).toBe(2 * YAMANOTE_SECTIONS);
  });

  it("draws the edition's own loop apart and every other goal as a set of lines", () => {
    const track = (id: string) => goalTrackOf(editionForGoal(edition, selectedGoal(edition, id)));
    expect(track("yamanote-loop")).toBe("jr-yamanote");
    expect(track(OSAKA_LOOP_GOAL_ID)).toEqual(["jrw-osaka-loop"]);
    expect(track("both-loops")).toBe(goalOf("both-loops").config.coverServiceIds);
  });
});
