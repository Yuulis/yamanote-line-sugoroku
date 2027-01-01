import type { GameConfig } from "../../types/network";
import { ITEM_GAME_CONFIG } from "../game/gameConfig";
import { coverageGoalConfig } from "./operatorGoals";
import type { GoalDefinition } from "./types";

/** Seeded semantics of the goals below. Bump one with any rule it plays by, the shared item policy included. */
const OSAKA_LOOP_RULESET_VERSION = "osaka-loop-1";
const LINE_COVERAGE_RULESET_VERSION = "line-coverage-1";

/** Ids are part of the save and record keys: never rename or reuse one. */
export const OSAKA_LOOP_GOAL_ID = "osaka-loop";

const OSAKA_LOOP_CONFIG: GameConfig = {
  ...ITEM_GAME_CONFIG,
  rulesetVersion: OSAKA_LOOP_RULESET_VERSION,
  targetServiceId: "jrw-osaka-loop",
  startStationId: "osaka",
};

/** Goals about a line or two rather than an operator. `typicalTurns` as in operatorGoals.ts. */
export const LINE_GOALS: readonly GoalDefinition[] = [
  {
    id: "both-loops",
    label: "山手線・大阪環状線",
    typicalTurns: 110,
    config: coverageGoalConfig({
      rulesetVersion: LINE_COVERAGE_RULESET_VERSION,
      start: "osaka", startService: "jrw-osaka-loop", services: ["jr-yamanote", "jrw-osaka-loop"],
    }),
    ticket: {
      start: "大阪", goal: "全線", direction: "どちら向きも", distance: "全49区間",
      invitation: ["東西2つの環状線の全区間に乗ればクリア。", "東海道新幹線で東京へ向かう、大旅行きっぷ。"],
    },
  },
  {
    id: OSAKA_LOOP_GOAL_ID,
    label: "大阪環状線一周",
    typicalTurns: 40,
    config: OSAKA_LOOP_CONFIG,
    ticket: {
      start: "大阪", goal: "大阪", direction: "外回り", distance: "全19区間",
      invitation: ["乗る路線はサイコロと抽選まかせ。", "大阪をめぐる、より道だらけの一周きっぷ。"],
    },
  },
  {
    id: "special-rapid",
    label: "新快速",
    typicalTurns: 30,
    config: coverageGoalConfig({
      rulesetVersion: LINE_COVERAGE_RULESET_VERSION,
      start: "maibara", startService: "jrw-special-rapid", services: ["jrw-special-rapid"],
    }),
    ticket: {
      start: "米原", goal: "全線", direction: "どちら向きも", distance: "全22区間",
      invitation: ["米原〜姫路の全区間に乗ればクリア。", "ほかの路線も使える、湖と海のきっぷ。"],
    },
  },
];
