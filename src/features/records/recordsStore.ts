import type { SaveWriteResult, StorageLike } from "../game/store/persistence";
import { type ClearReceipt, EMPTY_RECORDS, type PersonalBest, type PlayerRecords } from "./playerRecords";

/** Apart from the save, so neither a new game nor a deleted save touches the records. */
export const RECORDS_STORAGE_KEY = "yamanote-line-sugoroku:records:v1";
const RECORDS_VERSION = 1;
const LOCAL_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** `newer`: written by a later app version; it is left alone instead of being overwritten. */
export type RecordsReadStatus = "loaded" | "missing" | "invalid" | "newer" | "unavailable";

export interface RecordsReadResult {
  readonly records: PlayerRecords;
  readonly status: RecordsReadStatus;
}

type UnknownRecord = Record<string, unknown>;

function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isCount(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function isBestTurns(value: unknown): value is number | null {
  return value === null || (isCount(value) && value > 0);
}

function stringsIn(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === "string") : [];
}

function parseReceipt(value: unknown): ClearReceipt | null {
  if (!isRecord(value) || typeof value.seed !== "string" || !isCount(value.turns) || !isBestTurns(value.previousBest)
    || !isCount(value.newSegments)) {
    return null;
  }
  return { seed: value.seed, turns: value.turns, previousBest: value.previousBest, newSegments: value.newSegments,
    achievements: stringsIn(value.achievements) };
}

function parseBest(value: unknown): PersonalBest | null {
  if (!isRecord(value) || !isCount(value.clears) || !isBestTurns(value.bestTurns)) return null;
  return { clears: value.clears, bestTurns: value.bestTurns, lastClear: parseReceipt(value.lastClear) };
}

/** Damaged entries are dropped one by one, so the rest of the records survives. */
export function parseRecords(json: string): RecordsReadResult {
  let payload: unknown;
  try {
    payload = JSON.parse(json);
  } catch {
    return { records: EMPTY_RECORDS, status: "invalid" };
  }
  if (!isRecord(payload) || !isCount(payload.version)) return { records: EMPTY_RECORDS, status: "invalid" };
  if (payload.version > RECORDS_VERSION) return { records: EMPTY_RECORDS, status: "newer" };
  if (payload.version !== RECORDS_VERSION) return { records: EMPTY_RECORDS, status: "invalid" };
  const bests = Object.entries(isRecord(payload.bests) ? payload.bests : {}).flatMap(([key, value]) => {
    const best = parseBest(value);
    return best ? [[key, best] as const] : [];
  });
  const segmentIds = [...new Set(stringsIn(payload.segmentIds))].sort();
  const achievements = Object.entries(isRecord(payload.achievements) ? payload.achievements : {})
    .filter((entry): entry is [string, string] => typeof entry[1] === "string" && LOCAL_DATE.test(entry[1]));
  return { records: { bests: Object.fromEntries(bests), segmentIds, achievements: Object.fromEntries(achievements) }, status: "loaded" };
}

export function readRecords(storage: StorageLike | null): RecordsReadResult {
  if (!storage) return { records: EMPTY_RECORDS, status: "unavailable" };
  let json: string | null;
  try {
    json = storage.getItem(RECORDS_STORAGE_KEY);
  } catch {
    return { records: EMPTY_RECORDS, status: "unavailable" };
  }
  return json === null ? { records: EMPTY_RECORDS, status: "missing" } : parseRecords(json);
}

export function writeRecords(storage: StorageLike | null, records: PlayerRecords): SaveWriteResult {
  if (!storage) return "unavailable";
  try {
    storage.setItem(RECORDS_STORAGE_KEY, JSON.stringify({ version: RECORDS_VERSION, ...records }));
    return "saved";
  } catch {
    return "failed";
  }
}
