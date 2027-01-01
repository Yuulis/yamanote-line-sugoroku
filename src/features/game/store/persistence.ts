// localStorage save / resume / delete (spec 3.4, 5, 7, 11). Storage is
// injected so the logic runs in tests; every storage call is guarded, and a
// failure only changes the reported status: the game itself keeps going.

import type { GameConfig, GameState } from "../../../types/network";
import {
  type GameEngineErrorCode,
  isGameEngineError,
  type RailwayNetwork,
  restoreGame,
  serializeGame,
  type SavedGameState,
  type RestoreOptions,
} from "../engine";

/**
 * The `v1` names the storage layout (one key holding one serialised game).
 * The game format has its own `saveVersion` inside the payload, so a save in
 * an unknown format is still found and reported instead of silently ignored.
 */
export const SAVE_STORAGE_KEY = "yamanote-line-sugoroku:save:v1";

/** The subset of the Web Storage API the app uses. */
export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export type SaveProblem =
  | "corrupt"
  | "unsupported-version"
  | "rules-changed"
  | "data-version"
  | "rules"
  | "rng-mismatch";

export type SaveLookup<G extends SavedGameState = GameState> =
  | { kind: "none" }
  | { kind: "valid"; game: G }
  | { kind: "invalid"; problem: SaveProblem }
  /** Storage could not be read at all (disabled, blocked, or throwing). */
  | { kind: "unavailable" };

export type SaveWriteResult = "saved" | "unavailable" | "failed";

const PROBLEM_BY_CODE: Partial<Record<GameEngineErrorCode, SaveProblem>> = {
  UNSUPPORTED_SAVE_VERSION: "unsupported-version",
  RULES_VERSION_MISMATCH: "rules-changed",
  DATA_VERSION_MISMATCH: "data-version",
  CONFIG_MISMATCH: "rules",
  RNG_MISMATCH: "rng-mismatch",
};

const PROBLEM_MESSAGES: Record<SaveProblem, string> = {
  corrupt: "セーブデータが壊れているため読み込めません。",
  "unsupported-version": "このバージョンでは読み込めない形式のセーブデータです。",
  "rules-changed": "ゲームのルールが変わったため、このセーブデータは続きから遊べません。",
  "data-version": "路線データが更新されたため、このセーブデータは使えません。",
  rules: "ルールが異なるセーブデータのため読み込めません。",
  "rng-mismatch": "サイコロの記録が一致しないため、このセーブデータは使えません。",
};

export function saveProblemMessage(problem: SaveProblem): string {
  return PROBLEM_MESSAGES[problem];
}

const WRITE_RESULT_MESSAGES: Record<SaveWriteResult, string> = {
  saved: "自動保存済み",
  unavailable: "この環境では保存できません（プレイは続けられます）",
  failed: "保存に失敗しました（この進行は未保存です）",
};

/** Panel text for the latest save attempt; null before the first one. */
export function saveStatusMessage(result: SaveWriteResult | null): string {
  return result === null ? "未保存" : WRITE_RESULT_MESSAGES[result];
}

/**
 * Validate a stored payload with the production rules: same railway data,
 * same game rules, and every roll reproduced from the saved seed.
 * `otherConfigs` are rules that are as good: those of the goal's other starts.
 */
export function parseSave(
  json: string,
  network: RailwayNetwork,
  config: GameConfig,
  otherConfigs: readonly GameConfig[] = [],
): Extract<SaveLookup<SavedGameState>, { kind: "valid" | "invalid" }> {
  try {
    const options: RestoreOptions = {
      expectedConfig: config,
      requireSeededRolls: true,
    };
    const game = restoreGame(json, network, options);
    return { kind: "valid", game };
  } catch (error) {
    // Anything unexpected is still a bad save, never a crash of the title screen.
    const problem = isGameEngineError(error) ? PROBLEM_BY_CODE[error.code] : undefined;
    const [next, ...rest] = otherConfigs;
    if (problem === "rules" && next) return parseSave(json, network, next, rest);
    return { kind: "invalid", problem: problem ?? "corrupt" };
  }
}

export function readSave(
  storage: StorageLike | null,
  network: RailwayNetwork,
  config: GameConfig,
  saveKey = SAVE_STORAGE_KEY,
  otherConfigs: readonly GameConfig[] = [],
): SaveLookup<SavedGameState> {
  if (!storage) return { kind: "unavailable" };
  let json: string | null;
  try {
    json = storage.getItem(saveKey);
  } catch {
    return { kind: "unavailable" };
  }
  if (json === null) return { kind: "none" };
  return parseSave(json, network, config, otherConfigs);
}

/** A finished game only repeats its result; its record is kept apart. Unreadable saves stay. */
function isFinishedSave(json: string | null): boolean {
  try {
    return json !== null && (JSON.parse(json) as { status?: unknown } | null)?.status === "completed";
  } catch {
    return false;
  }
}

/**
 * Save a committed game state; failures (quota, blocked storage) are reported.
 * When storage refuses, finished games under `otherKeys` make room one by one:
 * the saves of every goal together can outgrow the browser's limit. One that
 * made no difference is put back.
 */
export function writeSave(
  storage: StorageLike | null,
  game: SavedGameState,
  saveKey = SAVE_STORAGE_KEY,
  otherKeys: readonly string[] = [],
): SaveWriteResult {
  if (!storage) return "unavailable";
  const json = serializeGame(game);
  const write = (key: string, value: string): boolean => {
    try {
      storage.setItem(key, value);
      return true;
    } catch {
      return false;
    }
  };
  if (write(saveKey, json)) return "saved";
  const removed: [string, string][] = [];
  try {
    for (const key of otherKeys) {
      const other = storage.getItem(key);
      if (other === null || !isFinishedSave(other)) continue;
      storage.removeItem(key);
      removed.push([key, other]);
      if (write(saveKey, json)) return "saved";
    }
  } catch {
    // Storage that cannot be read has no room to make.
  }
  for (const [key, value] of removed) write(key, value);
  return "failed";
}

/** Remove the save; false when storage refused, so the UI never claims success. */
export function deleteSave(storage: StorageLike | null, saveKey = SAVE_STORAGE_KEY): boolean {
  if (!storage) return false;
  try {
    storage.removeItem(saveKey);
    return true;
  } catch {
    return false;
  }
}
