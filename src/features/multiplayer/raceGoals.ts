/** The goals a room can race for. The app and the server load it: keep it free of DOM, React and Workers imports. */
import { LINE_GOALS, LOOP_GOAL, OSAKA_LOOP_GOAL_ID, SPECIAL_RAPID_GOAL_ID } from "../editions/lineGoals";
import type { GoalDefinition, GoalId } from "../editions/types";

/** With three players, from simulated games. A race ends with the first to clear, so it is shorter than playing alone. */
const RACE_TURNS: Readonly<Record<GoalId, number>> = { [LOOP_GOAL.id]: 60, [OSAKA_LOOP_GOAL_ID]: 30, [SPECIAL_RAPID_GOAL_ID]: 65 };

/** In the order the host chooses from; a new room starts with the first. */
export const RACE_GOALS: readonly GoalDefinition[] = [LOOP_GOAL, ...LINE_GOALS].flatMap((goal) => {
  const typicalTurns = RACE_TURNS[goal.id];
  return typicalTurns === undefined ? [] : [{ ...goal, typicalTurns }];
});

export const FIRST_RACE_GOAL_ID: GoalId = LOOP_GOAL.id;

/** Names the rules of every race goal: the app and the server must agree on all of them. */
export const RACE_RULESET = [...new Set(RACE_GOALS.map(({ config }) => config.rulesetVersion))].join("+");

export function isRaceGoalId(value: unknown): value is GoalId {
  return RACE_GOALS.some(({ id }) => id === value);
}

export function raceGoal(id: GoalId): GoalDefinition {
  const goal = RACE_GOALS.find((candidate) => candidate.id === id);
  if (!goal) throw new Error("not a goal of a race");
  return goal;
}
