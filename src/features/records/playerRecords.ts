// Records that outlive a game. Only a cleared game changes them (Issue #236),
// so everything here derives from the finished game, once per game.

import type { SavedGameState } from "../game/engine";
import { coverageId } from "./coverage";

/** What the latest clear changed; the clear screen shows it again after a reload. */
export interface ClearReceipt {
  /** `rngSeed` of the cleared game: the same clear is never counted twice. */
  readonly seed: string;
  readonly turns: number;
  /** Best turns before this clear; null when it was the first one. */
  readonly previousBest: number | null;
  /** Segments ridden for the first time in any cleared game. */
  readonly newSegments: number;
}

/** Bests under one edition and ruleset; turns under other rules are not comparable. */
export interface PersonalBest {
  readonly clears: number;
  /** Null after the records were erased, until the next clear. */
  readonly bestTurns: number | null;
  readonly lastClear: ClearReceipt | null;
}

export interface PlayerRecords {
  readonly bests: Readonly<Record<string, PersonalBest>>;
  /** Every segment ridden in a cleared game, as sorted `coverageId`s; shared by all editions. */
  readonly segmentIds: readonly string[];
}

export const EMPTY_PERSONAL_BEST: PersonalBest = { clears: 0, bestTurns: null, lastClear: null };
export const EMPTY_RECORDS: PlayerRecords = { bests: {}, segmentIds: [] };

export function personalBestKey(editionId: string, rulesetVersion: string): string {
  return `${editionId}/${rulesetVersion}`;
}

export function personalBest(records: PlayerRecords, key: string): PersonalBest {
  return Object.hasOwn(records.bests, key) ? records.bests[key]! : EMPTY_PERSONAL_BEST;
}

export function isRecorded(records: PlayerRecords, key: string, game: SavedGameState): boolean {
  return personalBest(records, key).lastClear?.seed === game.rngSeed;
}

/** Add a finished game. An unfinished game, or one already counted, returns the same records. */
export function recordClear(records: PlayerRecords, key: string, game: SavedGameState): PlayerRecords {
  if (game.status !== "completed" || isRecorded(records, key, game)) return records;
  const before = personalBest(records, key);
  const segmentIds = [...new Set([...records.segmentIds,
    ...game.movementHistory.flatMap((move) => move.traversedSegmentIds.map(coverageId))])].sort();
  const next: PersonalBest = {
    clears: before.clears + 1,
    bestTurns: before.bestTurns === null ? game.turn : Math.min(before.bestTurns, game.turn),
    lastClear: { seed: game.rngSeed, turns: game.turn, previousBest: before.bestTurns,
      newSegments: segmentIds.length - records.segmentIds.length },
  };
  return { bests: { ...records.bests, [key]: next }, segmentIds };
}

/**
 * Erase the records but remember which clear each edition counted last: its
 * save may still be on the title screen and must not come back as a record.
 */
export function eraseRecords(records: PlayerRecords): PlayerRecords {
  return {
    ...EMPTY_RECORDS,
    bests: Object.fromEntries(Object.entries(records.bests).map(
      ([key, { lastClear }]) => [key, { ...EMPTY_PERSONAL_BEST, lastClear }],
    )),
  };
}
