// @vitest-environment jsdom
import { act, createElement, StrictMode } from "react";
import { afterEach, describe, expect, it } from "vitest";
import type { SavedGameState } from "../../src/features/game/engine";
import type { StorageLike } from "../../src/features/game/store/persistence";
import { buildRailwayNetwork } from "../../src/features/game/engine";
import { ITEM_GAME_CONFIG } from "../../src/features/game/gameConfig";
import { recordsIdForGoal } from "../../src/features/editions/goalIds";
import { createPresentationResolver } from "../../src/features/game/presentationResolver";
import {
  cumulativeRecords, EMPTY_RECORDS, eraseRecords, personalBest, personalBestKey, type PlayerRecords, recordClear as recordClearIn,
} from "../../src/features/records/playerRecords";
import { parseRecords, readRecords, RECORDS_STORAGE_KEY, writeRecords } from "../../src/features/records/recordsStore";
import { clearRecordText } from "../../src/features/records/recordsText";
import { type PlayerRecordsControls, usePlayerRecords } from "../../src/features/records/usePlayerRecords";
import { multiServiceInput } from "./fixtures/multiService";
import { mountReact, type MountedReact } from "./helpers/reactDom";

const KEY = personalBestKey("tokyo", "rules-1");
const DATE = "2026-12-27";
const network = buildRailwayNetwork(multiServiceInput());
const presentation = createPresentationResolver(network);

function recordClear(records: PlayerRecords, key: string, cleared: SavedGameState, date = DATE): PlayerRecords {
  return recordClearIn(records, key, cleared, { network, presentation, date });
}

function game(rngSeed: string, turn: number, status: "playing" | "completed" = "completed", moves: string[][] = []): SavedGameState {
  return { config: ITEM_GAME_CONFIG, rngSeed, turn, status, movementHistory: moves.map((traversedSegmentIds) => ({ traversedSegmentIds })) } as unknown as SavedGameState;
}

function memoryStorage(initial?: string): StorageLike & { data: Map<string, string>; writes: number; fail: boolean } {
  const data = new Map(initial === undefined ? [] : [[RECORDS_STORAGE_KEY, initial]]);
  return {
    data, writes: 0, fail: false,
    getItem: (key) => data.get(key) ?? null,
    setItem(key, value) {
      if (this.fail) throw new Error("quota");
      this.writes += 1;
      data.set(key, value);
    },
    removeItem: (key) => { data.delete(key); },
  };
}

describe("recordClear", () => {
  it("counts clears and keeps the fewest turns", () => {
    const records = [game("a", 60), game("b", 41), game("c", 90)]
      .reduce((all, cleared) => recordClear(all, KEY, cleared), EMPTY_RECORDS);
    expect(personalBest(records, KEY)).toEqual({
      clears: 3, bestTurns: 41, lastClear: { seed: "c", turns: 90, previousBest: 41, newSegments: 0, achievements: [] },
    });
  });

  it("ignores an unfinished game and a clear it already counted", () => {
    expect(recordClear(EMPTY_RECORDS, KEY, game("a", 10, "playing"))).toBe(EMPTY_RECORDS);
    const once = recordClear(EMPTY_RECORDS, KEY, game("a", 60));
    expect(recordClear(once, KEY, game("a", 60))).toBe(once);
  });

  it("keeps the best of every goal but counts only laps as clears", () => {
    const metroKey = personalBestKey(recordsIdForGoal("tokyo", "tokyo-metro"), "operators-1");
    const metro = (seed: string): SavedGameState => (
      { ...game(seed, 210), config: { ...ITEM_GAME_CONFIG, coverServiceIds: ["metro-ginza"] } } as SavedGameState);
    const covered = recordClear(recordClear(EMPTY_RECORDS, metroKey, metro("a")), metroKey, metro("b"));
    expect(personalBest(covered, metroKey)).toMatchObject({ clears: 2, bestTurns: 210 });
    expect(cumulativeRecords(covered).clears).toBe(0);
    expect(covered.achievements).toEqual({});

    const lap = recordClear(covered, KEY, game("c", 210));
    expect(cumulativeRecords(lap).clears).toBe(1);
    expect(Object.keys(lap.achievements)).toEqual(expect.arrayContaining(["first-clear", "over-200-turns"]));
  });

  it("keeps the bests of other rulesets apart", () => {
    const other = personalBestKey("tokyo", "rules-2");
    const records = recordClear(recordClear(EMPTY_RECORDS, KEY, game("a", 20)), other, game("b", 70));
    expect(personalBest(records, KEY).bestTurns).toBe(20);
    expect(personalBest(records, other)).toMatchObject({ clears: 1, bestTurns: 70 });
  });

  it("adds the ridden segments of every edition, either direction once", () => {
    const first = recordClear(EMPTY_RECORDS, KEY, game("a", 9, "completed", [["loop:b:c", "loop:c:b"], [], ["line:x:y"]]));
    expect(first.segmentIds).toEqual(["line:x:y", "loop:b:c"]);
    const second = recordClear(first, personalBestKey("kansai", "rules-1"), game("b", 9, "completed", [["line:y:x", "line:y:z"]]));
    expect(second.segmentIds).toEqual(["line:x:y", "line:y:z", "loop:b:c"]);
    expect(personalBest(second, personalBestKey("kansai", "rules-1")).lastClear?.newSegments).toBe(1);
    expect(eraseRecords(second).segmentIds).toEqual([]);
  });

  it("dates an achievement at the clear that confirmed it, and erases it with the rest", () => {
    const first = recordClear(EMPTY_RECORDS, KEY, game("a", 60));
    expect(first.achievements).toEqual({ "first-clear": DATE, "no-items-used": DATE });
    const second = recordClear(first, KEY, game("b", 45), "2026-12-31");
    expect(second.achievements).toEqual({ ...first.achievements, "within-50-turns": "2026-12-31" });
    expect(personalBest(second, KEY).lastClear?.achievements).toEqual(["within-50-turns"]);
    expect(eraseRecords(second).achievements).toEqual({});
  });

  it("counts the clears of every ruleset towards an achievement", () => {
    const records = Array.from({ length: 10 }, (_, index) => index)
      .reduce((all, index) => recordClear(all, index % 2 ? KEY : personalBestKey("tokyo", "rules-2"), game(`g${index}`, 60)), EMPTY_RECORDS);
    expect(records.achievements).toHaveProperty("clears-10");
  });

  it("does not count the clear on the title screen again after the records were erased", () => {
    const erased = eraseRecords(recordClear(EMPTY_RECORDS, KEY, game("a", 60)));
    expect(personalBest(erased, KEY)).toMatchObject({ clears: 0, bestTurns: null });
    expect(recordClear(erased, KEY, game("a", 60))).toBe(erased);
    expect(personalBest(recordClear(erased, KEY, game("b", 80)), KEY))
      .toEqual({ clears: 1, bestTurns: 80, lastClear: { seed: "b", turns: 80, previousBest: null, newSegments: 0,
        achievements: ["first-clear", "no-items-used"] } });
  });
});

describe("records storage", () => {
  it("round-trips through storage", () => {
    const storage = memoryStorage();
    const records = recordClear(EMPTY_RECORDS, KEY, game("a", 60));
    expect(writeRecords(storage, records)).toBe("saved");
    expect(readRecords(storage)).toEqual({ records, status: "loaded" });
  });

  it.each([
    ["not json", "invalid"],
    ["[]", "invalid"],
    ['{"bests":{}}', "invalid"],
    ['{"version":2,"bests":{}}', "newer"],
  ])("reads %s as %s with empty records", (json, status) => {
    expect(parseRecords(json)).toEqual({ records: EMPTY_RECORDS, status });
  });

  it("sorts the segments and drops duplicates and values that are not ids", () => {
    const json = JSON.stringify({ version: 1, bests: {}, segmentIds: ["b:1:2", 3, "a:1:2", "b:1:2", null] });
    expect(parseRecords(json).records.segmentIds).toEqual(["a:1:2", "b:1:2"]);
  });

  it("drops achievements without a date and keeps those this version does not know", () => {
    const json = JSON.stringify({ version: 1, achievements: { "first-clear": DATE, later: DATE, bad: 3, worse: "soon" } });
    expect(parseRecords(json).records.achievements).toEqual({ "first-clear": DATE, later: DATE });
  });

  it("drops a damaged entry and keeps the others", () => {
    const good = { clears: 2, bestTurns: 30, lastClear: null };
    const json = JSON.stringify({ version: 1, bests: { good, bad: { clears: -1, bestTurns: 3 }, worse: null } });
    expect(parseRecords(json)).toEqual({ records: { bests: { good }, segmentIds: [], achievements: {} }, status: "loaded" });
  });

  it("reports storage that is absent, blocked or full", () => {
    const blocked = { getItem: () => { throw new Error("blocked"); }, setItem: () => undefined, removeItem: () => undefined };
    expect(readRecords(null).status).toBe("unavailable");
    expect(readRecords(blocked).status).toBe("unavailable");
    expect(writeRecords(null, EMPTY_RECORDS)).toBe("unavailable");
    expect(writeRecords(Object.assign(memoryStorage(), { fail: true }), EMPTY_RECORDS)).toBe("failed");
  });
});

describe("clearRecordText", () => {
  it.each([
    [{ seed: "a", turns: 60, previousBest: null }, "はじめての記録です！"],
    [{ seed: "a", turns: 40, previousBest: 60 }, "最短記録を更新！（これまで 60ターン）"],
    [{ seed: "a", turns: 60, previousBest: 60 }, "最短記録とタイ！"],
    [{ seed: "a", turns: 80, previousBest: 60 }, "最短記録は 60ターンです。"],
  ])("compares %o", (receipt, text) => {
    expect(clearRecordText({ ...receipt, newSegments: 0, achievements: [] })).toBe(text);
    expect(clearRecordText({ ...receipt, newSegments: 0, achievements: ["first-clear", "within-50-turns"] })).toBe(`${text}実績を2個達成！`);
  });
});

describe("usePlayerRecords", () => {
  const mounted: MountedReact[] = [];
  afterEach(() => { mounted.splice(0).forEach((mount) => mount.cleanup()); });

  function mountHook(storage: StorageLike | null, initial: SavedGameState | null) {
    let controls: PlayerRecordsControls;
    const Harness = ({ current }: { current: SavedGameState | null }): null => {
      controls = usePlayerRecords(storage, KEY, current, network, presentation);
      return null;
    };
    const node = (current: SavedGameState | null) => createElement(StrictMode, null, createElement(Harness, { current }));
    const mount = mountReact(node(initial));
    mounted.push(mount);
    return {
      controls: () => controls,
      best: () => personalBest(controls.records, KEY),
      play: (current: SavedGameState | null) => act(() => mount.root.render(node(current))),
    };
  }

  it("writes nothing until the game is cleared, then writes once", () => {
    const storage = memoryStorage();
    const hook = mountHook(storage, game("a", 59, "playing"));
    expect(storage.writes).toBe(0);
    hook.play(game("a", 60));
    hook.play(game("a", 60));
    expect(storage.writes).toBe(1);
    expect(hook.best()).toMatchObject({ clears: 1, bestTurns: 60 });
    // A reload resumes the same finished save.
    expect(mountHook(storage, game("a", 60)).best().clears).toBe(1);
    expect(storage.writes).toBe(1);
  });

  it("adds to what another tab recorded meanwhile", () => {
    const storage = memoryStorage();
    const hook = mountHook(storage, null);
    writeRecords(storage, recordClear(EMPTY_RECORDS, KEY, game("other", 30)));
    hook.play(game("a", 60));
    expect(hook.best()).toMatchObject({ clears: 2, bestTurns: 30 });
  });

  it("keeps the records on the page when a write fails, and stores them at the next clear", () => {
    const storage = memoryStorage();
    const hook = mountHook(storage, null);
    storage.fail = true;
    hook.play(game("a", 60));
    expect(hook.controls().kept).toBe(false);
    expect(hook.best().clears).toBe(1);
    storage.fail = false;
    hook.play(game("b", 70));
    expect(hook.controls().kept).toBe(true);
    expect(personalBest(readRecords(storage).records, KEY)).toMatchObject({ clears: 2, bestTurns: 60 });
  });

  it("counts for this page only without storage or with records of a later version", () => {
    const newer = '{"version":2,"future":true}';
    const storage = memoryStorage(newer);
    for (const target of [null, storage]) {
      const hook = mountHook(target, game("a", 60));
      expect(hook.controls().kept).toBe(false);
      expect(hook.best().clears).toBe(1);
    }
    expect(storage.data.get(RECORDS_STORAGE_KEY)).toBe(newer);
  });

  it("erases on request and reports a refusal without losing what is shown", () => {
    const storage = memoryStorage();
    const hook = mountHook(storage, game("a", 60));
    storage.fail = true;
    act(() => { expect(hook.controls().erase()).toBe(false); });
    expect(hook.best().clears).toBe(1);
    storage.fail = false;
    act(() => { expect(hook.controls().erase()).toBe(true); });
    expect(hook.best().clears).toBe(0);
    expect(personalBest(readRecords(storage).records, KEY).clears).toBe(0);
  });
});
