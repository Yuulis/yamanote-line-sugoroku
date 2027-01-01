import type { GameConfig } from "../../types/network";
import { ITEM_GAME_CONFIG } from "../game/gameConfig";
import { LOOP_GOAL_ID } from "./goalIds";
import { coverageGoalConfig } from "./operatorGoals";
import type { GoalDefinition, GoalStart } from "./types";

/** Seeded semantics of the goals below. Bump one with any rule it plays by, the shared item policy included. */
const OSAKA_LOOP_RULESET_VERSION = "osaka-loop-1";
const LINE_COVERAGE_RULESET_VERSION = "line-coverage-1";

/** Ids are part of the save and record keys: never rename or reuse one. */
export const OSAKA_LOOP_GOAL_ID = "osaka-loop";
export const SPECIAL_RAPID_GOAL_ID = "special-rapid";

/** The edition's own goal. */
export const LOOP_GOAL: GoalDefinition = {
  id: LOOP_GOAL_ID,
  label: "山手線一周",
  typicalTurns: 100,
  config: ITEM_GAME_CONFIG,
  ticket: {
    start: "新橋", goal: "新橋", line: "山手線", direction: "外回り", distance: "全30区間",
    invitation: ["乗る路線はサイコロと抽選まかせ。", "より道だらけの一周きっぷ。"],
  },
};

const OSAKA_LOOP_CONFIG: GameConfig = {
  ...ITEM_GAME_CONFIG,
  rulesetVersion: OSAKA_LOOP_RULESET_VERSION,
  targetServiceId: "jrw-osaka-loop",
  startStationId: "osaka",
  // The loop is short: with one half, as on the Yamanote line, many games never left it (Issue #313).
  serviceLottery: { ...ITEM_GAME_CONFIG.serviceLottery, target: { kind: "share", numerator: 1, denominator: 3 } },
};

const BOTH_LOOPS = ["jr-yamanote", "jrw-osaka-loop"];

/** Both loops, from a station of either. */
function bothLoopsFrom(start: string, startService: string, name: string, invitation: string): GoalStart {
  return {
    config: coverageGoalConfig({ rulesetVersion: LINE_COVERAGE_RULESET_VERSION, start, startService, services: BOTH_LOOPS }),
    ticket: {
      start: name, goal: "全線", direction: "どちら向きも", distance: "全49区間",
      invitation: ["山手線と大阪環状線の全区間に乗ればクリア。", invitation],
    },
  };
}

const FROM_OSAKA = bothLoopsFrom("osaka", "jrw-osaka-loop", "大阪", "新幹線で東京をめざす、大旅行。");
const FROM_SHIMBASHI = bothLoopsFrom("shimbashi", "jr-yamanote", "新橋", "新幹線で大阪をめざす、大旅行。");

/** Goals about a line or two rather than an operator. `typicalTurns` as in operatorGoals.ts. */
export const LINE_GOALS: readonly GoalDefinition[] = [
  {
    id: "both-loops",
    label: "東西の環状線",
    typicalTurns: 110,
    ...FROM_OSAKA,
    starts: [FROM_OSAKA, FROM_SHIMBASHI],
  },
  {
    id: OSAKA_LOOP_GOAL_ID,
    label: "大阪環状線一周",
    typicalTurns: 80,
    config: OSAKA_LOOP_CONFIG,
    ticket: {
      start: "大阪", goal: "大阪", direction: "外回り", distance: "全19区間",
      invitation: ["乗る路線はサイコロと抽選まかせ。", "大阪をめぐる、より道だらけの一周きっぷ。"],
    },
  },
  {
    id: SPECIAL_RAPID_GOAL_ID,
    label: "新快速",
    typicalTurns: 110,
    config: {
      ...coverageGoalConfig({
        rulesetVersion: LINE_COVERAGE_RULESET_VERSION,
        start: "maibara", startService: "jrw-special-rapid", services: ["jrw-special-rapid"],
        sectionServices: ["jrw-kyoto-kobe", "jrw-hokuriku", "jrw-sanyo", "jrw-ako", "jrw-kosei"],
      }),
      // One half, as on the Yamanote line: at most of its stops the only other line is the local one on its track.
      serviceLottery: ITEM_GAME_CONFIG.serviceLottery,
    },
    ticket: {
      start: "米原", goal: "全線", direction: "どちら向きも", distance: "全114区間",
      invitation: ["敦賀〜播州赤穂・上郡の全区間に乗ればクリア。", "ほかの路線も使える、湖と海のきっぷ。"],
    },
  },
];
