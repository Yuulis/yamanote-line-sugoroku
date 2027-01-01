import type { StorageLike } from "../game/store/persistence";
import type { StationId } from "../../types/network";
import type { EditionId, GoalId } from "./types";

/** The goal shown last, so a game in progress is on the title screen after a reload. No "save" in the key: see notices.ts. */
export function goalChoiceKey(editionId: EditionId): string {
  return `yamanote-line-sugoroku:goal:v1:${encodeURIComponent(editionId)}`;
}

function read(storage: StorageLike | null, key: string): string | null {
  try {
    return storage?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

export function readGoalChoice(storage: StorageLike | null, editionId: EditionId): GoalId | null {
  return read(storage, goalChoiceKey(editionId));
}

export function readStartChoice(storage: StorageLike | null, editionId: EditionId): StationId | null {
  return read(storage, startChoiceKey(editionId));
}

/** The start station chosen last, for the goals that offer several. */
export function startChoiceKey(editionId: EditionId): string {
  return `yamanote-line-sugoroku:goal-start:v1:${encodeURIComponent(editionId)}`;
}

/** A choice that cannot be stored lasts until the page closes. */
function write(storage: StorageLike | null, key: string, value: string): void {
  try {
    storage?.setItem(key, value);
  } catch {
    // The goal on screen does not depend on it.
  }
}

export function writeGoalChoice(storage: StorageLike | null, editionId: EditionId, goalId: GoalId): void {
  write(storage, goalChoiceKey(editionId), goalId);
}

export function writeStartChoice(storage: StorageLike | null, editionId: EditionId, stationId: StationId): void {
  write(storage, startChoiceKey(editionId), stationId);
}
