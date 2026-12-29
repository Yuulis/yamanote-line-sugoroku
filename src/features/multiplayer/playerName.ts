import type { StorageLike } from "../game/store/persistence";

export const PLAYER_NAME_STORAGE_KEY = "yamanote-line-sugoroku:player-name:v1";

/** The name used last on this device, to fill in the next time. The server checks every name anyway. */
export function readPlayerName(storage: StorageLike | null): string {
  try {
    return storage?.getItem(PLAYER_NAME_STORAGE_KEY) ?? "";
  } catch {
    return "";
  }
}

export function writePlayerName(storage: StorageLike | null, name: string): void {
  try {
    storage?.setItem(PLAYER_NAME_STORAGE_KEY, name);
  } catch {
    // It has to be typed again next time.
  }
}
