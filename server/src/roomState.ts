/**
 * The rules of a room, as pure functions over the stored record. Who is
 * connected is passed in: it follows from the open sockets and is never stored.
 */
import type { GoalId } from "../../src/features/editions/types";
import {
  MAX_PLAYERS, MIN_PLAYERS, normalizePlayerName, sameVersions,
  type RoomError, type RoomPhase, type RoomView, type Versions,
} from "../../src/features/multiplayer/protocol";
import { FIRST_RACE_GOAL_ID } from "../../src/features/multiplayer/raceGoals";
import type { Match } from "./match";

/** Raise when the stored shape changes; older rooms are then treated as gone. */
export const ROOM_SCHEMA = 5;

export interface Player {
  id: number;
  name: string;
  /** Secret that returns this player to their seat. Never send it to others. */
  key: string;
  /** Has not come back to the lobby since the last game. */
  atResult: boolean;
}

export interface RoomRecord {
  schema: typeof ROOM_SCHEMA;
  versions: Versions;
  code: string;
  /** Also the time of the first return to the lobby: the room's age starts anew. */
  createdAt: number;
  phase: RoomPhase;
  /** For the next game; a match keeps its own. */
  goal: GoalId;
  nextPlayerId: number;
  /** In the order they joined. */
  players: Player[];
  /** Set from the start on, and kept until the next one for those who still look at the result. */
  match: Match | null;
}

export type Connected = ReadonlySet<number>;
export type Result<T> = ({ ok: true } & T) | { ok: false; error: RoomError };

function refuse(error: RoomError): { ok: false; error: RoomError } {
  return { ok: false, error };
}

export function createRoom(code: string, now: number, versions: Versions): RoomRecord {
  return { schema: ROOM_SCHEMA, versions, code, createdAt: now, phase: "lobby", goal: FIRST_RACE_GOAL_ID, nextPlayerId: 1, players: [], match: null };
}

/**
 * The stored room, or null when there is none this server can continue: it was
 * written in another shape, or played under other rules or data.
 */
export function readRoom(stored: unknown, versions: Versions): RoomRecord | null {
  if (typeof stored !== "object" || stored === null) return null;
  const record = stored as RoomRecord;
  return record.schema === ROOM_SCHEMA && sameVersions(record.versions, versions) ? record : null;
}

/**
 * Seat a new player. In a full room they take the seat of the last player who
 * joined and is not connected, so somebody who left silently blocks nobody.
 */
export function joinRoom(
  record: RoomRecord, rawName: string, key: string, connected: Connected,
): Result<{ record: RoomRecord; player: Player }> {
  if (record.phase !== "lobby") return refuse("already-started");
  const name = normalizePlayerName(rawName);
  if (name === null) return refuse("invalid-name");
  let players = record.players;
  if (players.length >= MAX_PLAYERS) {
    const absent = players.findLast((player) => !connected.has(player.id));
    if (!absent) return refuse("room-full");
    players = players.filter((player) => player !== absent);
  }
  const player: Player = { id: record.nextPlayerId, name, key, atResult: false };
  return {
    ok: true, player,
    record: { ...record, nextPlayerId: player.id + 1, players: [...players, player] },
  };
}

export function resumeSeat(record: RoomRecord, key: string): Result<{ player: Player }> {
  const player = record.players.find((candidate) => candidate.key === key);
  if (player) return { ok: true, player };
  return refuse(record.phase === "lobby" ? "seat-lost" : "already-started");
}

/** Give up a seat for good. What it means for a running game is up to `giveUp` in match.ts. */
export function leaveRoom(record: RoomRecord, playerId: number): RoomRecord {
  return { ...record, players: record.players.filter((player) => player.id !== playerId) };
}

/** The game has ended: everybody looks at the result, and nobody is in the lobby yet. */
export function endGame(record: RoomRecord, match: Match): RoomRecord {
  return { ...record, match, phase: "over", players: record.players.map((player) => ({ ...player, atResult: true })) };
}

/**
 * Back to the lobby from the result. The first one opens the lobby; the result
 * stays for the others. Returns the same record when nothing changes.
 */
export function returnToLobby(record: RoomRecord, playerId: number, now: number): Result<{ record: RoomRecord }> {
  if (record.phase === "playing") return refuse("already-started");
  if (!record.players.some((player) => player.id === playerId && player.atResult)) return { ok: true, record };
  return { ok: true, record: {
    ...record, phase: "lobby", createdAt: record.phase === "over" ? now : record.createdAt,
    players: record.players.map((player) => player.id === playerId ? { ...player, atResult: false } : player),
  } };
}

/** Whom the next game can start with. */
function inLobby(record: RoomRecord, connected: Connected): Player[] {
  return record.players.filter((player) => connected.has(player.id) && !player.atResult);
}

/** The host is whoever joined first among those in the lobby, or among the connected players while it is empty. */
export function hostOf(record: RoomRecord, connected: Connected): number | null {
  return (inLobby(record, connected)[0] ?? record.players.find((player) => connected.has(player.id)))?.id ?? null;
}

/** The same record when nothing changes: also for a choice that crossed the start or a new host on its way. */
export function chooseGoal(record: RoomRecord, playerId: number, goal: GoalId, connected: Connected): RoomRecord {
  if (record.phase !== "lobby" || record.goal === goal || hostOf(record, connected) !== playerId) return record;
  return { ...record, goal };
}

/** Start with the connected players in the lobby; the others lose their seats. */
export function startGame(record: RoomRecord, playerId: number, connected: Connected): Result<{ record: RoomRecord }> {
  if (record.phase !== "lobby") return refuse("already-started");
  if (hostOf(record, connected) !== playerId) return refuse("not-host");
  const players = inLobby(record, connected);
  if (players.length < MIN_PLAYERS) return refuse("not-enough-players");
  return { ok: true, record: { ...record, phase: "playing", players } };
}

export function viewRoom(record: RoomRecord, connected: Connected): RoomView {
  return {
    code: record.code, phase: record.phase, hostId: hostOf(record, connected), goal: record.goal,
    players: record.players.map(({ id, name, atResult }) => ({ id, name, connected: connected.has(id), atResult })),
  };
}
