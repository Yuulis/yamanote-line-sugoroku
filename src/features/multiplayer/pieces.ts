/** Where everybody's piece is: at a station, or on the way to one. Pure. */
import type { Position } from "../../types/data";
import type { ItemTurnRecord } from "../../types/network";
import { type GeometryIndex, type StepPath, stepPath } from "../game/animation/movePath";
import { hopDurationMs, MAX_MOVE_DURATION_MS } from "../game/animation/timeline";
import { platformPosition, type RailwayNetwork, relocationHops } from "../game/engine";
import type { GameView, PlayerRecord, PublicPlayer } from "./gameProtocol";

type Place = Pick<PublicPlayer, "id" | "stationId" | "serviceId" | "coveredSections" | "transfers">;

/** The pieces as the screen is to show them, with the moves that led there. */
export interface Board {
  readonly players: readonly Place[];
  /** Where they stood before the moves. */
  readonly before: readonly Place[];
  /** The moves still to be shown; empty after coming back to a running game. */
  readonly moves: readonly PlayerRecord[];
}

const placesOf = ({ players }: GameView): Place[] => players.map(({ id, stationId, serviceId, coveredSections, transfers }) => ({ id, stationId, serviceId, coveredSections, transfers }));

export function restingBoard(view: GameView): Board {
  const players = placesOf(view);
  return { players, before: players, moves: [] };
}

export function movedBoard(from: Board, view: GameView, moves: readonly PlayerRecord[]): Board {
  return { players: placesOf(view), before: from.players, moves };
}

/** The others arrive before the own piece, which the player is watching. */
const SHARE_OF_OWN_MOVE = 0.9;
/** For a turn in which the own piece stays where it is. */
const UNACCOMPANIED_MS = 1000;

/** The ride of a recorded turn along the tracks. */
export function ridePath(record: ItemTurnRecord, network: RailwayNetwork, geometry: GeometryIndex): StepPath[] {
  if (record.kind === "deadhead") {
    const hops = relocationHops(network, record.fromStationId, record.traversedSegmentIds);
    if (!hops) throw new Error(`broken route in turn ${record.turn}`);
    return hops.map((hop) => stepPath(hop, network, geometry));
  }
  const { serviceId, direction } = record.resolvedRide;
  let fromStationId = record.fromStationId;
  return record.traversedSegmentIds.map((segmentId, index) => {
    const segment = network.segmentsById.get(segmentId);
    if (!segment) throw new Error(`unknown segment ${segmentId}`);
    const toStationId = segment.from === fromStationId ? segment.to : segment.from;
    const path = stepPath({ type: "segment-traversed", step: index + 1, serviceId, direction, segmentId, fromStationId, toStationId, newlyCompleted: false },
      network, geometry);
    fromStationId = toStationId;
    return path;
  });
}

/** How long the others may take while the own piece rides `ownPath`. */
export function companionDurationMs(ownPath: readonly StepPath[], stepMs: number, ownMaxMs = MAX_MOVE_DURATION_MS): number {
  if (ownPath.length === 0) return UNACCOMPANIED_MS;
  const own = ownPath.reduce((sum, step) => sum + hopDurationMs(step, stepMs), 0);
  return Math.min(own, MAX_MOVE_DURATION_MS, ownMaxMs) * SHARE_OF_OWN_MOVE;
}

export interface Piece {
  readonly playerId: number;
  /** Null while riding. */
  readonly stationId: string | null;
  readonly position: Position;
}

/** `departed`: the ride has begun. `arrived`: those who are at their destination already. */
export function placePieces(
  board: Board, playerIds: readonly number[], departed: boolean, arrived: (playerId: number) => boolean,
  paths: ReadonlyMap<number, readonly StepPath[]>, network: RailwayNetwork,
): Piece[] {
  return playerIds.flatMap((playerId): Piece[] => {
    const player = (departed ? board.players : board.before).find(({ id }) => id === playerId);
    if (!player) return [];
    const start = paths.get(playerId)?.[0]?.points[0];
    if (departed && start && !arrived(playerId)) return [{ playerId, stationId: null, position: start }];
    const position = stationPosition(network, player.stationId, player.serviceId);
    return position ? [{ playerId, stationId: player.stationId, position }] : [];
  });
}

/** The platform of the service if it calls there, or the station itself. */
function stationPosition(network: RailwayNetwork, stationId: string, serviceId: string): Position | null {
  return platformPosition(network, serviceId, stationId) ?? network.stationsById.get(stationId)?.coordinates ?? null;
}

/** Those who share one tag on the map. */
export interface PieceGroup {
  readonly key: string;
  readonly stationId: string | null;
  readonly position: Position;
  readonly playerIds: readonly number[];
}

/** One tag per station; whoever is riding has a tag to themselves. */
export function groupPieces(pieces: readonly Piece[]): PieceGroup[] {
  const groups = new Map<string, PieceGroup>();
  for (const { playerId, stationId, position } of pieces) {
    const key = stationId === null ? `player:${playerId}` : `station:${stationId}`;
    const group = groups.get(key);
    groups.set(key, group ? { ...group, playerIds: [...group.playerIds, playerId] } : { key, stationId, position, playerIds: [playerId] });
  }
  return [...groups.values()];
}
