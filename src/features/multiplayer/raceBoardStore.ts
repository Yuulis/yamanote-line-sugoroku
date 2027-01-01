import type { StorageLike } from "../game/store/persistence";

const RACE_BOARD_STORAGE_KEY = "yamanote-line-sugoroku:race-board:v1";
const FOLDED = "folded";

/** Whether the player keeps the race board folded on large screens. */
export function readBoardFolded(storage: StorageLike | null): boolean {
  try {
    return storage?.getItem(RACE_BOARD_STORAGE_KEY) === FOLDED;
  } catch {
    return false;
  }
}

export function writeBoardFolded(storage: StorageLike | null, folded: boolean): void {
  try {
    storage?.setItem(RACE_BOARD_STORAGE_KEY, folded ? FOLDED : "open");
  } catch {
    // It opens again next time.
  }
}
