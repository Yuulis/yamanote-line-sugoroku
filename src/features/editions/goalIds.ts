// Apart from the registry, which only a Vite build can load: the browser tests read records too.
import type { EditionId, GoalId } from "./types";

const GOAL_SEPARATOR = ":";

/** The edition's own goal: a lap of the Yamanote Line. It keeps the edition's save key and records. */
export const LOOP_GOAL_ID: GoalId = "yamanote-loop";

/** Records of the edition's own goal are under its id, as before there were others. */
export function recordsIdForGoal(editionId: EditionId, goalId: GoalId = LOOP_GOAL_ID): string {
  return goalId === LOOP_GOAL_ID ? editionId : `${editionId}${GOAL_SEPARATOR}${goalId}`;
}

/** Whether a records id belongs to an edition's own goal, the lap. */
export function isLoopRecordsId(recordsId: string): boolean {
  return !recordsId.includes(GOAL_SEPARATOR);
}
