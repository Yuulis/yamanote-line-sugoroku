/**
 * The rules of a room, as pure functions over the stored record. Who is
 * connected is passed in: it follows from the open sockets and is never stored.
 */
import {
  MAX_PLAYERS, MIN_PLAYERS, normalizePlayerName, sameVersions,
  type RoomError, type RoomPhase, type RoomView, type Versions,
} from "../../src/features/multiplayer/protocol";
import type { Match } from "./match";

/** Raise when the stored shape changes; older rooms are then treated as gone. */
export const ROOM_SCHEMA = 2;

export interface Player {
  id: number;
  name: string;
  /** Secret that returns this player to their seat. Never send it to others. */
  key: string;
}

export interface RoomRecord {
  schema: typeof ROOM_SCHEMA;
  versions: Versions;
  code: string;
  createdAt: number;
  phase: RoomPhase;
  nextPlayerId: number;
  /** In the order they joined. */
  players: Player[];
  /** Set from the start on, and kept for the result once the game is over. */
  match: Match | null;
}

export type Connected = ReadonlySet<number>;
export type Result<T> = ({ ok: true } & T) | { ok: false; error: RoomError };

function refuse(error: RoomError): { ok: false; error: RoomError } {
  return { ok: false, error };
}

export function createRoom(code: string, now: number, versions: Versions): RoomRecord {
  return { schema: ROOM_SCHEMA, versions, code, createdAt: now, phase: "lobby", nextPlayerId: 1, players: [], match: null };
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
  const player: Player = { id: record.nextPlayerId, name, key };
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

/** Give up a seat before the start. Leaving a running game is Issue #228. */
export function leaveRoom(record: RoomRecord, playerId: number): Result<{ record: RoomRecord }> {
  if (record.phase !== "lobby") return refuse("already-started");
  return { ok: true, record: { ...record, players: record.players.filter((player) => player.id !== playerId) } };
}

/** The host is whoever joined first among the connected players. */
export function hostOf(record: RoomRecord, connected: Connected): number | null {
  return record.players.find((player) => connected.has(player.id))?.id ?? null;
}

/** Start with the connected players; the others lose their seats. */
export function startGame(record: RoomRecord, playerId: number, connected: Connected): Result<{ record: RoomRecord }> {
  if (record.phase !== "lobby") return refuse("already-started");
  if (hostOf(record, connected) !== playerId) return refuse("not-host");
  const players = record.players.filter((player) => connected.has(player.id));
  if (players.length < MIN_PLAYERS) return refuse("not-enough-players");
  return { ok: true, record: { ...record, phase: "playing", players } };
}

export function viewRoom(record: RoomRecord, connected: Connected): RoomView {
  return {
    code: record.code, phase: record.phase, hostId: hostOf(record, connected),
    players: record.players.map(({ id, name }) => ({ id, name, connected: connected.has(id) })),
  };
}
