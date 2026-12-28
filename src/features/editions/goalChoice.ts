import type { StorageLike } from "../game/store/persistence";
import type { EditionId, GoalId } from "./types";

/** The goal shown last, so a game in progress is on the title screen after a reload. No "save" in the key: see notices.ts. */
export function goalChoiceKey(editionId: EditionId): string {
  return `yamanote-line-sugoroku:goal:v1:${encodeURIComponent(editionId)}`;
}

export function readGoalChoice(storage: StorageLike | null, editionId: EditionId): GoalId | null {
  try {
    return storage?.getItem(goalChoiceKey(editionId)) ?? null;
  } catch {
    return null;
  }
}

/** A choice that cannot be stored lasts until the page closes. */
export function writeGoalChoice(storage: StorageLike | null, editionId: EditionId, goalId: GoalId): void {
  try {
    storage?.setItem(goalChoiceKey(editionId), goalId);
  } catch {
    // The goal on screen does not depend on it.
  }
}
