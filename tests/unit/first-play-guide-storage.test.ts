import { describe, expect, it } from "vitest";
import {
  GUIDE_HINTS_DISABLED_KEY,
  FIRST_PLAY_HINT_IDS,
  guideHintStorageKey,
  readGuideHintSeen,
  readGuideHintsDisabled,
  writeGuideHintSeen,
  writeGuideHintsDisabled,
} from "../../src/features/game/store/guide";
import type { StorageLike } from "../../src/features/game/store/persistence";

function memoryStorage(initial: Record<string, string> = {}): StorageLike & { values: Map<string, string> } {
  const values = new Map(Object.entries(initial));
  return {
    values,
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => { values.set(key, value); },
    removeItem: (key) => { values.delete(key); },
  };
}

describe("first-play guide storage adapter", () => {
  it("uses the exact keys and no key contains save", () => {
    expect(GUIDE_HINTS_DISABLED_KEY).toBe("yamanote-line-sugoroku:guide:hints-disabled:v1");
    expect(FIRST_PLAY_HINT_IDS.map(guideHintStorageKey)).toEqual([
      "yamanote-line-sugoroku:guide:hint:start:v1",
      "yamanote-line-sugoroku:guide:hint:lottery:v1",
      "yamanote-line-sugoroku:guide:hint:off-target:v1",
      "yamanote-line-sugoroku:guide:hint:item:v1",
      "yamanote-line-sugoroku:guide:hint:harmful-item:v1",
      "yamanote-line-sugoroku:guide:hint:terminus:v1",
    ]);
    expect([GUIDE_HINTS_DISABLED_KEY, ...FIRST_PLAY_HINT_IDS.map(guideHintStorageKey)]
      .every((key) => !key.includes("save"))).toBe(true);
  });

  it("stores the app version with a seen hint", () => {
    const storage = memoryStorage();
    expect(__APP_VERSION__).toMatch(/^\d+\.\d+\.\d+/);
    expect(writeGuideHintSeen(storage, "harmful-item")).toBe(true);
    expect([...storage.values.entries()]).toEqual([[guideHintStorageKey("harmful-item"), __APP_VERSION__]]);
    expect(readGuideHintSeen(storage, "harmful-item")).toBe(true);
    expect(readGuideHintSeen(storage, "item")).toBe(false);
  });

  it.each([["an earlier version", "0.0.1"], ["the flag of the versions before 0.28.0", "1"]])(
    "counts a hint seen in %s as unseen", (_name, value) => {
      expect(readGuideHintSeen(memoryStorage({ [guideHintStorageKey("item")]: value }), "item")).toBe(false);
    });

  it("keeps the choice to hide hints whatever the version", () => {
    const storage = memoryStorage();
    expect(readGuideHintsDisabled(storage)).toBe(false);
    expect(writeGuideHintsDisabled(storage)).toBe(true);
    expect(storage.values.get(GUIDE_HINTS_DISABLED_KEY)).toBe("1");
    expect(readGuideHintsDisabled(storage)).toBe(true);
    expect(readGuideHintsDisabled(memoryStorage({ [GUIDE_HINTS_DISABLED_KEY]: "0" }))).toBe(false);
  });

  it("contains a missing storage and every read and write failure", () => {
    const throwingStorage: StorageLike = {
      getItem: () => { throw new Error("SecurityError"); },
      setItem: () => { throw new Error("QuotaExceededError"); },
      removeItem: () => { throw new Error("SecurityError"); },
    };
    for (const storage of [throwingStorage, null]) {
      expect(readGuideHintsDisabled(storage)).toBe(false);
      expect(readGuideHintSeen(storage, "terminus")).toBe(false);
      expect(writeGuideHintsDisabled(storage)).toBe(false);
      expect(writeGuideHintSeen(storage, "terminus")).toBe(false);
    }
  });
});
