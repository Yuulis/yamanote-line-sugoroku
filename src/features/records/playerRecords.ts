// Records that outlive a game. Only a cleared game changes them (Issue #236),
// so everything here derives from the finished game, once per game.

import { isLoopRecordsId } from "../editions/goalIds";
import { isCoverageGoal, type RailwayNetwork, type SavedGameState } from "../game/engine";
import type { PresentationResolver } from "../game/presentationResolver";
import { addRiddenSegments, type CumulativeRecords, metAchievementIds } from "./achievements";
import { deriveCoverage } from "./coverage";

/** What the latest clear changed; the clear screen shows it again after a reload. */
export interface ClearReceipt {
  /** `rngSeed` of the cleared game: the same clear is never counted twice. */
  readonly seed: string;
  readonly turns: number;
  /** Best turns before this clear; null when it was the first one. */
  readonly previousBest: number | null;
  /** Segments ridden for the first time in any cleared game. */
  readonly newSegments: number;
  /** Achievements this clear confirmed. */
  readonly achievements: readonly string[];
}

/** Bests under one goal of an edition and ruleset; turns under other rules are not comparable. */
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
  /** Local date (YYYY-MM-DD) each achievement was confirmed; kept even if new lines raise its condition later. */
  readonly achievements: Readonly<Record<string, string>>;
}

/** What a clear is judged with besides the game itself. */
export interface ClearContext {
  readonly network: RailwayNetwork;
  readonly presentation: PresentationResolver;
  /** Local date of the clear (YYYY-MM-DD). */
  readonly date: string;
}

export const EMPTY_PERSONAL_BEST: PersonalBest = { clears: 0, bestTurns: null, lastClear: null };
export const EMPTY_RECORDS: PlayerRecords = { bests: {}, segmentIds: [], achievements: {} };

const RULESET_SEPARATOR = "/";

export function personalBestKey(recordsId: string, rulesetVersion: string): string {
  return `${recordsId}${RULESET_SEPARATOR}${rulesetVersion}`;
}

export function personalBest(records: PlayerRecords, key: string): PersonalBest {
  return Object.hasOwn(records.bests, key) ? records.bests[key]! : EMPTY_PERSONAL_BEST;
}

/** The records an achievement adds up over: every edition and ruleset together. Clears are laps only. */
export function cumulativeRecords({ bests, segmentIds, achievements }: PlayerRecords): CumulativeRecords {
  return {
    clears: Object.entries(bests)
      .filter(([key]) => isLoopRecordsId(key.split(RULESET_SEPARATOR)[0]!))
      .reduce((sum, [, { clears }]) => sum + clears, 0),
    segmentIds,
    achievedIds: new Set(Object.keys(achievements)),
  };
}

export function isRecorded(records: PlayerRecords, key: string, game: SavedGameState): boolean {
  return personalBest(records, key).lastClear?.seed === game.rngSeed;
}

/** Add a finished game. An unfinished game, or one already counted, returns the same records. */
export function recordClear(
  records: PlayerRecords,
  key: string,
  game: SavedGameState,
  { network, presentation, date }: ClearContext,
): PlayerRecords {
  if (game.status !== "completed" || isRecorded(records, key, game)) return records;
  const before = personalBest(records, key);
  const segmentIds = addRiddenSegments(records.segmentIds, game);
  const { clears, achievedIds } = cumulativeRecords(records);
  const achievements = metAchievementIds({
    clears: clears + (isCoverageGoal(game.config) ? 0 : 1), network, game, coverage: deriveCoverage(segmentIds, network, presentation),
  }).filter((id) => !achievedIds.has(id));
  const next: PersonalBest = {
    clears: before.clears + 1,
    bestTurns: before.bestTurns === null ? game.turn : Math.min(before.bestTurns, game.turn),
    lastClear: { seed: game.rngSeed, turns: game.turn, previousBest: before.bestTurns,
      newSegments: segmentIds.length - records.segmentIds.length, achievements },
  };
  return {
    bests: { ...records.bests, [key]: next },
    segmentIds,
    achievements: { ...records.achievements, ...Object.fromEntries(achievements.map((id) => [id, date])) },
  };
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
