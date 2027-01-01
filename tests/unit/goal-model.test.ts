import { describe, expect, it } from "vitest";
import { buildRailwayNetwork, type MoveEvent } from "../../src/features/game/engine";
import { buildGuideCopy } from "../../src/features/game/firstPlayGuide";
import { ITEM_GAME_CONFIG } from "../../src/features/game/gameConfig";
import { coverageGoalCopy } from "../../src/features/game/goalCopy";
import { createGoalModel, goalLineProgress, newGoalSegmentEvents } from "../../src/features/game/goalModel";
import { itemEffect, itemEffectText, itemHint, itemUnavailableLabel } from "../../src/features/game/itemPresentation";
import { createPresentationResolver } from "../../src/features/game/presentationResolver";
import { coverageMilestones, deriveProgressCrossings } from "../../src/features/game/progressMilestones";
import { buildRulesGuide } from "../../src/features/game/rulesGuide";
import { deriveGoalProximity } from "../../src/features/game/targetProximity";
import { progressMilestoneToast } from "../../src/features/game/toastQueue";
import { replayTurnResultHistory } from "../../src/features/game/turnResultCard";
import type { GameConfig, ItemKind } from "../../src/types/network";
import { loadBundle } from "../e2e/fixtures/bundle";
import { operatorGoalConfig } from "./fixtures/coverageGoal";
import { expressInput, M_EXPRESS, M_LINE, M_LOOP, M_SPUR, multiConfig, multiServiceInput } from "./fixtures/multiService";

const network = buildRailwayNetwork(multiServiceInput(), { bothDirections: true });
const presentation = createPresentationResolver(network);
const id = (serviceId: string, from: string, to: string): string => `${serviceId}:${from}:${to}`;
const coverage: GameConfig = {
  ...multiConfig("pass-through"), targetServiceId: M_LINE, startStationId: "x", coverServiceIds: [M_LINE, M_SPUR],
};
const goal = createGoalModel(coverage, network, presentation);
const loop = createGoalModel(multiConfig(), network, presentation);

function traversed(segmentId: string, newlyCompleted = true): MoveEvent {
  const [serviceId, from, to] = segmentId.split(":") as [string, string, string];
  return { type: "segment-traversed", step: 1, serviceId, direction: 1, segmentId, fromStationId: from, toStationId: to, newlyCompleted };
}

describe("goal progress", () => {
  it("counts a section once whichever way it is ridden, and ignores other lines", () => {
    expect(goal.requiredCount).toBe(6);
    expect(goal.completedCount([id(M_LINE, "x", "b"), id(M_LINE, "b", "x"), id(M_LINE, "y", "b"), id(M_LOOP, "a", "b")])).toBe(2);
    expect(goal.returnStationId).toBeNull();
  });

  it("counts only the target direction of the loop goal", () => {
    expect(loop.requiredCount).toBe(6);
    expect(loop.completedCount([id(M_LOOP, "a", "b"), id(M_LOOP, "b", "a"), id(M_LINE, "x", "b")])).toBe(1);
    expect(loop.returnStationId).toBe("start");
  });

  it("keeps the events that covered a section, not the way back over it or another line", () => {
    const events = [
      traversed(id(M_LINE, "b", "x")), traversed(id(M_LINE, "b", "y")), traversed(id(M_LINE, "y", "b")),
      traversed(id(M_LOOP, "b", "c")), traversed(id(M_LINE, "y", "d"), false),
    ];
    const before = [id(M_LINE, "x", "b"), id(M_LINE, "y", "d")];
    const covering = [traversed(id(M_LINE, "b", "y"))];
    expect(newGoalSegmentEvents(goal, events, before)).toEqual(covering);
    // The committed position already holds the move's own segments.
    expect(newGoalSegmentEvents(goal, events, [...before, id(M_LINE, "b", "x"), id(M_LINE, "b", "y"), id(M_LINE, "y", "b")]))
      .toEqual(covering);
    expect(newGoalSegmentEvents(loop, [traversed(id(M_LOOP, "a", "b")), traversed(id(M_LINE, "x", "b"))], []))
      .toEqual([traversed(id(M_LOOP, "a", "b"))]);
  });

  it("does not count the way back in the turn result", () => {
    const ride = (turn: number, segmentId: string) => ({ turn, serviceId: M_LINE, traversedSegmentIds: [segmentId] }) as never;
    const records = [ride(1, id(M_LINE, "x", "b")), ride(2, id(M_LINE, "b", "x")), ride(3, id(M_LINE, "y", "b"))];
    const added = (turn: number) =>
      replayTurnResultHistory(records, turn, goal.sectionIds, M_LINE, presentation, goal.toSectionIds).newTargetSegmentCount;
    expect([1, 2, 3].map(added)).toEqual([1, 0, 1]);
  });

  it("counts every section a goal line runs through without stopping", () => {
    const express = buildRailwayNetwork(expressInput(), { bothDirections: true });
    const skipping = createGoalModel({ ...coverage, targetServiceId: M_EXPRESS, coverServiceIds: [M_EXPRESS], sectionServiceIds: [M_LINE] },
      express, createPresentationResolver(express));
    expect(skipping).toMatchObject({ requiredCount: 4, serviceIds: [M_EXPRESS, M_LINE], sectionLineNames: [M_LINE] });
    expect(skipping.completedCount([id(M_EXPRESS, "z", "y")])).toBe(2);
    const hop = traversed(id(M_EXPRESS, "x", "y"));
    const line = [id(M_LINE, "x", "b"), id(M_LINE, "b", "y")];
    expect(newGoalSegmentEvents(skipping, [hop], []).map((event) => event.type === "segment-traversed" && event.segmentId)).toEqual(line);
    expect(newGoalSegmentEvents(skipping, [hop], [id(M_LINE, "b", "x")])).toHaveLength(1);
    const records = [{ turn: 1, serviceId: M_EXPRESS, traversedSegmentIds: [id(M_EXPRESS, "x", "y")] }] as never[];
    expect(replayTurnResultHistory(records, 1, skipping.sectionIds, M_EXPRESS, presentation, skipping.toSectionIds).newTargetSegmentCount).toBe(2);
    const [only] = goalLineProgress(skipping, [id(M_EXPRESS, "x", "y")], express, createPresentationResolver(express));
    expect(only!.remaining.map(({ from, to, sectionCount }) => [from, to, sectionCount])).toEqual([["駅y", "駅z", 2]]);
  });

  it("groups what is left by line and joins neighbouring sections", () => {
    const [line, spur] = goalLineProgress(goal, [id(M_LINE, "y", "b"), id(M_SPUR, "s1", "b"), id(M_SPUR, "s1", "s2")], network, presentation);
    expect(line).toMatchObject({ groupId: M_LINE, completed: 1, total: 4 });
    expect(line!.remaining.map(({ from, to, sectionCount }) => [from, to, sectionCount])).toEqual([["駅x", "駅b", 1], ["駅y", "駅z", 2]]);
    expect(spur).toMatchObject({ groupId: M_SPUR, completed: 2, total: 2, remaining: [] });
  });

  it("keeps the loop section by section", () => {
    const [line] = goalLineProgress(loop, [id(M_LOOP, "a", "b")], network, presentation);
    expect(line!.remaining).toHaveLength(5);
  });
});

describe("goal distance", () => {
  const at = (stationId: string, serviceId: string, direction: 1 | -1, completedSegmentIds: string[], config = coverage) =>
    deriveGoalProximity({ stationId, ride: { serviceId, direction }, config, completedSegmentIds,
      goal: createGoalModel(config, network, presentation) }, network);
  const LINE_DONE = [id(M_LINE, "x", "b"), id(M_LINE, "b", "y"), id(M_LINE, "y", "d"), id(M_LINE, "d", "z")];

  it("points at the nearest section still to be covered", () => {
    expect(at("a", M_LOOP, 1, [])).toEqual({ hops: 1, trend: "closer", text: "未踏破まで あと1駅（近づく）" });
    expect(at("d", M_LINE, -1, LINE_DONE)).toMatchObject({ hops: 2, trend: "closer" });
    expect(at("d", M_LINE, 1, LINE_DONE)).toMatchObject({ hops: 2, trend: "farther" });
  });

  it("is hidden beside an open section and once nothing is left", () => {
    expect(at("b", M_LINE, 1, [])).toBeNull();
    expect(at("a", M_LOOP, 1, [...LINE_DONE, id(M_SPUR, "b", "s1"), id(M_SPUR, "s1", "s2")])).toBeNull();
  });

  it("names the loop of a loop goal", () => {
    expect(at("y", M_LINE, 1, [], multiConfig())).toEqual({ hops: 1, trend: "closer", text: `${loop.copy.name}まで あと1駅（近づく）` });
  });
});

describe("goal milestones", () => {
  it.each([
    [19, [5, 9, 14, 18]],
    [26, [7, 13, 16, 21, 25]],
    [40, [10, 20, 30, 35, 39]],
    [176, [44, 88, 132, 166, 171, 175]],
  ])("spreads the notices of a %i-section goal", (required, counts) => {
    expect(coverageMilestones(required).map(({ count }) => count)).toEqual(counts);
  });

  it("words shares and the countdown with what is left", () => {
    expect(coverageMilestones(176).map(({ text }) => text)).toEqual([
      "4分の1を踏破！あと132区間", "半分を踏破！あと88区間", "4分の3を踏破！あと44区間", "あと10区間！", "あと5区間！", "あと1区間！",
    ]);
  });

  it("offers no notice below one section on a tiny goal", () => {
    expect(coverageMilestones(6).map(({ count }) => count)).toEqual([1, 5]);
  });

  it("builds the toast of a crossed threshold ahead of the turn's item events", () => {
    const milestones = coverageMilestones(26);
    const ids = Array.from({ length: 26 }, (_value, index) => `s${index}`);
    const [crossing] = deriveProgressCrossings([{ turn: 4, traversedSegmentIds: ids.slice(0, 14) }], ids, milestones.map(({ count }) => count));
    expect(crossing).toEqual({ turn: 4, threshold: 13 });
    const toast = progressMilestoneToast(1, crossing!, milestones);
    expect(toast).toMatchObject({ text: "半分を踏破！あと13区間", turn: 4 });
    expect(toast.eventIndex).toBeLessThan(0);
    expect(() => progressMilestoneToast(1, { turn: 4, threshold: 26 }, milestones)).toThrow(RangeError);
  });
});

describe("goal wording", () => {
  const copy = coverageGoalCopy("東京メトロ", 176);
  const LOOP_WORDS = /山手線|外回り|目標路線/;

  it("never names the loop in item texts", () => {
    const kinds: readonly ItemKind[] = [...ITEM_GAME_CONFIG.itemPolicy!.beneficialKinds, ...ITEM_GAME_CONFIG.itemPolicy!.harmfulKinds];
    for (const kind of kinds) {
      expect(itemEffect(kind, copy)).not.toMatch(LOOP_WORDS);
      expect(itemEffectText(kind, ITEM_GAME_CONFIG.itemPolicy!, copy)).not.toMatch(LOOP_WORDS);
      for (const toward of [true, false]) {
        for (const transferGuide of ["reachable", "out-of-reach", "suspended"] as const) {
          const hint = itemHint(kind, { rapidHeadsTowardTarget: toward, deadheadRecommended: toward, transferGuide }, undefined, copy);
          expect(hint?.text ?? "").not.toMatch(LOOP_WORDS);
        }
      }
    }
    expect(itemUnavailableLabel("fixed-direction", copy)).not.toMatch(LOOP_WORDS);
  });

  it("explains the coverage rules without the return or a fixed direction", () => {
    const guide = buildRulesGuide({ ...ITEM_GAME_CONFIG, coverServiceIds: [M_LINE] },
      { targetServiceName: "東京メトロ", startStationName: "渋谷", targetSegmentCount: 176 });
    const words = JSON.stringify(guide);
    expect(words).not.toMatch(LOOP_WORDS);
    expect(guide.sections[0]!.paragraphs.at(-1)).toBe("東京メトロの全176区間を踏破するとクリアです。同じ区間なら、どちら向きに乗っても踏破になります。");
    expect(words).toContain("出発した駅に戻る必要もありません");
    expect(words).toContain("乗換駅に未踏破の区間が残る東京メトロの路線があるときは、2分の1の確率で、そのどれかが選ばれます。");
  });

  it("gives the first-play hints a goal without a return and without one special line", () => {
    expect(buildGuideCopy({ kind: "start", targetName: "東京メトロ", targetSegmentCount: 176, returnName: null })?.text)
      .toBe("出た目の数だけ駅を進みます。東京メトロの全176区間を踏破するとクリアです。");
    const hint = buildGuideCopy({ kind: "off-target", resultPublished: true, targetName: null,
      config: { targetServiceId: M_LINE, directionLottery: { towardTargetWeight: 3, awayFromTargetWeight: 2 } },
      landing: { serviceId: M_LINE, directionDistancesToTarget: [0, 4] } });
    expect(hint?.text).toBe("進む向きは、未踏破の区間に近づく向きが出やすくなっています。");
  });
});

describe("operator goals on the shipped network", async () => {
  const { network: shipped } = await loadBundle("real");
  const shippedPresentation = createPresentationResolver(shipped);

  it.each([
    ["東京地下鉄", "shibuya", "東京メトロ", 176],
    ["東京都交通局", "shinjuku", "都営地下鉄", 103],
    ["東急電鉄", "shibuya", "東急", 108],
    ["京王電鉄", "shinjuku", "京王", 68],
    ["小田急電鉄", "shinjuku", "小田急", 69],
    ["京浜急行電鉄", "shinagawa", "京急", 72],
    ["京成電鉄", "ueno", "京成", 89],
    ["相模鉄道", "yokohama", "相鉄", 26],
    ["横浜市交通局", "yokohama", "横浜市営地下鉄", 40],
  ])("names %s as players do and counts its sections", (operator, start, name, required) => {
    const model = createGoalModel(operatorGoalConfig(shipped, operator, start), shipped, shippedPresentation);
    expect(model.copy.name).toBe(name);
    expect(model.requiredCount).toBe(required);
    expect(model.badge).toMatchObject({ code: null, name });
    expect(goalLineProgress(model, [], shipped, shippedPresentation).reduce((sum, line) => sum + line.total, 0)).toBe(required);
  });
});
