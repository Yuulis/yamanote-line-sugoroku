import type { StorageLike } from "./persistence";
import { FIRST_PLAY_HINT_IDS, type GuideHintId } from "../firstPlayGuide";

export const GUIDE_HINTS_DISABLED_KEY = "yamanote-line-sugoroku:guide:hints-disabled:v1";

const DISABLED_VALUE = "1";

export function guideHintStorageKey(hintId: GuideHintId): string {
  return `yamanote-line-sugoroku:guide:hint:${hintId}:v1`;
}

/** A storage that cannot be read counts as unset; what this launch showed is kept in memory. */
function hasValue(storage: StorageLike | null, key: string, value: string): boolean {
  try {
    return storage?.getItem(key) === value;
  } catch {
    return false;
  }
}

function writeValue(storage: StorageLike | null, key: string, value: string): boolean {
  if (!storage) return false;
  try {
    storage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

/** 「もう表示しない」 holds across versions. */
export function readGuideHintsDisabled(storage: StorageLike | null): boolean {
  return hasValue(storage, GUIDE_HINTS_DISABLED_KEY, DISABLED_VALUE);
}

export function writeGuideHintsDisabled(storage: StorageLike | null): boolean {
  return writeValue(storage, GUIDE_HINTS_DISABLED_KEY, DISABLED_VALUE);
}

/** A seen hint stores the app version that showed it, so every new version shows each hint once more. */
export function readGuideHintSeen(storage: StorageLike | null, hintId: GuideHintId): boolean {
  return hasValue(storage, guideHintStorageKey(hintId), __APP_VERSION__);
}

export function writeGuideHintSeen(storage: StorageLike | null, hintId: GuideHintId): boolean {
  return writeValue(storage, guideHintStorageKey(hintId), __APP_VERSION__);
}

/** Expose the immutable ids here for storage-only consumers. */
export { FIRST_PLAY_HINT_IDS };
