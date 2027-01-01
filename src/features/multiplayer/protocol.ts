/**
 * Message format shared by the app and the room server (`server/`).
 * Keep this module free of DOM, React and Workers imports: both sides load it.
 *
 * Raise PROTOCOL_VERSION whenever an older app or server could misread a
 * message. A client whose versions differ from the server's is refused and
 * asked to reload.
 */
import type { GoalId } from "../editions/types";
import { parseDecision, parseGameMessage, type Decision, type GameMessage } from "./gameProtocol";
import { isRaceGoalId } from "./raceGoals";

export const PROTOCOL_VERSION = 2;

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 4;
export const MAX_NAME_LENGTH = 12;
export const ROOM_CODE_LENGTH = 6;
/** No 0/O or 1/I, which look alike, and no vowels, so that no words appear. */
export const ROOM_CODE_ALPHABET = "23456789BCDFGHJKLMNPQRSTVWXYZ";
/** Client messages are tiny; anything longer is refused before parsing. */
export const MAX_CLIENT_MESSAGE_LENGTH = 2048;
/** The server refused or ended this connection for good: do not reconnect. */
export const CLOSE_REFUSED = 4000;
/** The player left on purpose. */
export const CLOSE_LEFT = 1000;
/** Plain text, not JSON: the runtime answers it for the room, so it must match exactly. */
export const PING = "ping";
export const PONG = "pong";

/** Bounds the combining marks a single visible character can carry. */
const MAX_NAME_CODE_UNITS = 64;
const MAX_KEY_LENGTH = 64;
const ROOM_CODE_PATTERN = new RegExp(`^[${ROOM_CODE_ALPHABET}]{${ROOM_CODE_LENGTH}}$`);
/** Control, format, private-use and unassigned characters; joined emoji need U+200D. */
const FORBIDDEN_IN_NAME = /(?!\u200D)\p{C}/u;
const VISIBLE_CHARACTER = /[\p{L}\p{N}\p{P}\p{S}]/u;

export interface Versions {
  protocol: number;
  ruleset: string;
  dataVersion: string;
}

export const ROOM_ERRORS = [
  "bad-message", "version-mismatch", "room-not-found", "room-full", "already-started", "seat-lost",
  "invalid-name", "not-host", "stale-decision", "illegal-decision", "not-enough-players", "too-many-messages", "too-many-requests",
  "replaced", "room-closed", "unavailable", "suspended",
] as const;
export type RoomError = (typeof ROOM_ERRORS)[number];

/**
 * The first message of a connection. `tab` tells two tabs on the same seat
 * apart; the app picks it at random and keeps it for all its connections to a room.
 */
export type EntryMessage =
  | { type: "join"; versions: Versions; tab: string; name: string }
  /** `key` is the secret from `joined`; it returns the player to their seat. */
  | { type: "resume"; versions: Versions; tab: string; key: string }
  /** Give the seat up without returning to it, unless another tab sits on it. */
  | { type: "farewell"; versions: Versions; tab: string; key: string };

export type ClientMessage =
  | EntryMessage
  | { type: "leave" }
  | { type: "start" }
  /** The host chooses what the next game is played for. */
  | { type: "goal"; goal: GoalId }
  /** Go from the result back to the lobby, for another game. */
  | { type: "again" }
  /** Still there after some turns without an answer: the game waits for this player again. */
  | { type: "back" }
  /** Everybody else has left the game: end it here. */
  | { type: "finish" }
  | Decision;

/** Messages without any content. */
const BARE_MESSAGES = ["leave", "start", "again", "back", "finish"] as const;

export type RoomPhase = "lobby" | "playing" | "over";

export interface PlayerView {
  id: number;
  name: string;
  connected: boolean;
  /** Has not come back to the lobby since the last game. */
  atResult: boolean;
}

/** What every player may see. Reconnection keys never appear here. */
export interface RoomView {
  code: string;
  phase: RoomPhase;
  hostId: number | null;
  /** What the next game is played for, or the running one. */
  goal: GoalId;
  /** In the order they joined. */
  players: PlayerView[];
}

export type ServerMessage =
  | { type: "joined"; playerId: number; key: string; room: RoomView }
  | { type: "room"; room: RoomView }
  | { type: "error"; error: RoomError }
  | GameMessage;

type UnknownRecord = Record<string, unknown>;

function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isToken(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= MAX_KEY_LENGTH;
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/** A code as a person may type it: any case, full width, with spaces or hyphens. */
export function normalizeRoomCode(input: string): string | null {
  const code = input.normalize("NFKC").replace(/[\s-]/g, "").toUpperCase();
  return ROOM_CODE_PATTERN.test(code) ? code : null;
}

export function isRoomCode(value: string): boolean {
  return ROOM_CODE_PATTERN.test(value);
}

/** The name to show, or null when it is empty, too long or has hidden characters. */
export function normalizePlayerName(input: string): string | null {
  if (input.length > MAX_CLIENT_MESSAGE_LENGTH) return null;
  const name = input.normalize("NFC").trim().replace(/\s+/g, " ");
  if (name.length > MAX_NAME_CODE_UNITS || FORBIDDEN_IN_NAME.test(name) || !VISIBLE_CHARACTER.test(name)) return null;
  const characters = [...new Intl.Segmenter("ja", { granularity: "grapheme" }).segment(name)].length;
  return characters <= MAX_NAME_LENGTH ? name : null;
}

export function sameVersions(value: unknown, expected: Versions): boolean {
  return isRecord(value) && value.protocol === expected.protocol &&
    value.ruleset === expected.ruleset && value.dataVersion === expected.dataVersion;
}

/**
 * Validate a message from a client. Versions are compared before the rest of
 * the shape, so an app speaking another version is told to reload instead of
 * being reported as broken.
 */
export function parseClientMessage(
  text: string, expected: Versions,
): ClientMessage | Extract<RoomError, "bad-message" | "version-mismatch"> {
  if (text.length > MAX_CLIENT_MESSAGE_LENGTH) return "bad-message";
  const value = parseJson(text);
  if (!isRecord(value)) return "bad-message";
  const bare = BARE_MESSAGES.find((type) => type === value.type);
  if (bare) return { type: bare };
  if (value.type === "goal") return isRaceGoalId(value.goal) ? { type: value.type, goal: value.goal } : "bad-message";
  if (value.type !== "join" && value.type !== "resume" && value.type !== "farewell") return parseDecision(value) ?? "bad-message";
  if (!isRecord(value.versions)) return "bad-message";
  if (!sameVersions(value.versions, expected)) return "version-mismatch";
  const { type, tab, name, key } = value;
  if (!isToken(tab)) return "bad-message";
  if (type === "join") return typeof name === "string" ? { type, versions: expected, tab, name } : "bad-message";
  return isToken(key) ? { type, versions: expected, tab, key } : "bad-message";
}

function isPlayerView(value: unknown): value is PlayerView {
  return isRecord(value) && Number.isSafeInteger(value.id) && typeof value.name === "string" &&
    typeof value.connected === "boolean" && typeof value.atResult === "boolean";
}

function isRoomView(value: unknown): value is RoomView {
  return isRecord(value) && typeof value.code === "string" && isRoomCode(value.code) &&
    (value.phase === "lobby" || value.phase === "playing" || value.phase === "over") &&
    (value.hostId === null || Number.isSafeInteger(value.hostId)) && isRaceGoalId(value.goal) &&
    Array.isArray(value.players) && value.players.length <= MAX_PLAYERS && value.players.every(isPlayerView);
}

/** Validate a message from the server, or null when this app cannot read it. */
export function parseServerMessage(text: string): ServerMessage | null {
  const value = parseJson(text);
  if (!isRecord(value)) return null;
  if (value.type === "error") {
    const error = ROOM_ERRORS.find((known) => known === value.error);
    return error ? { type: "error", error } : null;
  }
  if (value.type !== "room" && value.type !== "joined") return parseGameMessage(value);
  if (!isRoomView(value.room)) return null;
  if (value.type === "room") return { type: "room", room: value.room };
  if (!Number.isSafeInteger(value.playerId) || typeof value.key !== "string") return null;
  return { type: "joined", playerId: value.playerId as number, key: value.key, room: value.room };
}
