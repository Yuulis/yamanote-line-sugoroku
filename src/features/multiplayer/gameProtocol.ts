/** The game part of the message format: decisions going in, public states coming out. */
import type { GoalId } from "../editions/types";
import type {
  Direction, ItemEffectsState, ItemInstance, ItemRollDecision, ItemTurnCommand, ItemTurnRecord, LandingChoice,
  PreRollItemCommand, SegmentId, ServiceId, StationId,
} from "../../types/network";
import { isRaceGoalId } from "./raceGoals";

export const GAME_STEPS = ["choose", "adjust", "discard", "over"] as const;
/** What the game waits for. Everybody chooses; only some adjust or discard. */
export type GameStepName = (typeof GAME_STEPS)[number];

/** `turn` is the turn being played, from 1. It keeps late answers from hitting the next turn. */
export type Decision =
  | { type: "choose"; turn: number; command: ItemTurnCommand }
  | { type: "adjust"; turn: number; decision: ItemRollDecision | null }
  | { type: "discard"; turn: number; instanceId: string };

/** A die that was rolled and may still be changed. */
export interface RevealedRoll {
  command: ItemTurnCommand;
  ride: LandingChoice;
  rawRoll: number;
}

/** What everybody may see of a player: never a seed or a generator state. */
export interface PublicPlayer {
  id: number;
  /** Kept with the game: whoever left the room is still in its result. */
  name: string;
  stationId: StationId;
  serviceId: ServiceId;
  direction: Direction;
  inventory: ItemInstance[];
  effects: ItemEffectsState;
  /** Covered sections of the goal; the ranking counts these. */
  coveredSections: number;
  /** Changes of line, as the clear screen counts them; fewer win at a draw. */
  transfers: number;
  roll: RevealedRoll | null;
  /** The ticket just picked up with a full inventory. */
  overflow: ItemInstance | null;
}

export interface RankedPlayer {
  playerId: number;
  rank: number;
  cleared: boolean;
  /** Left the game before its end, and ranks below everybody who stayed. */
  gone: boolean;
  coveredSections: number;
  transfers: number;
}

/** What can change without a move. */
export interface Attendance {
  /** Still to answer. The game waits for them only while they are here and not idle. */
  waiting: number[];
  /** Connected, but without an answer for some turns: the game goes on without waiting for them. */
  idle: number[];
  /** Left for good; their pieces stay where they are. */
  gone: number[];
  /**
   * Time left when the message was sent, not a clock time: clocks differ. After
   * a move it includes the time to show the move. Null once the game is over,
   * and while it stands still because nobody is there to play.
   */
  remainingMs: number | null;
}

export interface GameView extends Attendance {
  /** Tells the games of a room apart: the server's clock at the start. Not to be compared with other clocks. */
  startedAt: number;
  /** What this game is played for; the room may already have chosen another for the next one. */
  goal: GoalId;
  turn: number;
  step: GameStepName;
  /** In the order of the room at the start, which picks their signs. */
  players: PublicPlayer[];
  /** Best first; null until the game is over. */
  ranking: RankedPlayer[] | null;
}

export interface PlayerRecord {
  playerId: number;
  record: ItemTurnRecord;
}

export interface PlayerDiscard {
  playerId: number;
  instanceId: string;
}

export type GameMessage =
  /** Everything a client needs to continue; sent at the start and on every return. */
  | { type: "game"; game: GameView; completedSegmentIds: SegmentId[]; history: ItemTurnRecord[] }
  /**
   * The game moved on. `records` holds the moves to show, once each. A ticket
   * given up after its move was sent arrives in `discarded`.
   */
  | { type: "step"; game: GameView; records: PlayerRecord[]; discarded: PlayerDiscard[] }
  | ({ type: "waiting"; turn: number; step: GameStepName } & Attendance);

const MAX_ID_LENGTH = 64;
const SIMPLE_KINDS = ["double", "rapid", "deadhead", "transfer-guide", "local"] as const;
const ROLL_DELTAS = [-3, -2, -1, 1, 2, 3] as const;

type UnknownRecord = Record<string, unknown>;

function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isId(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= MAX_ID_LENGTH;
}

function parseItem(value: unknown): PreRollItemCommand | null {
  if (!isRecord(value) || !isId(value.instanceId)) return null;
  const { instanceId } = value;
  if (value.kind === "route-ticket") return isId(value.serviceId) ? { kind: value.kind, instanceId, serviceId: value.serviceId } : null;
  if (value.kind === "direction-ticket") {
    // Any course number; the engine refuses one the service does not have.
    return typeof value.direction === "number" && Number.isSafeInteger(value.direction) && value.direction !== 0
      ? { kind: value.kind, instanceId, direction: value.direction } : null;
  }
  const kind = SIMPLE_KINDS.find((known) => known === value.kind);
  return kind ? { kind, instanceId } : null;
}

function parseCommand(value: unknown): ItemTurnCommand | null {
  if (!isRecord(value) || !Array.isArray(value.items) || value.items.length > 1) return null;
  if (value.items.length === 0) return { items: [] };
  const item = parseItem(value.items[0]);
  return item && { items: [item] };
}

function parseRollDecision(value: unknown): ItemRollDecision | null {
  if (!isRecord(value) || !isId(value.instanceId)) return null;
  const { instanceId } = value;
  if (value.reroll === true) return value.delta === undefined ? { instanceId, reroll: true } : null;
  const delta = ROLL_DELTAS.find((known) => known === value.delta);
  return delta === undefined ? null : { instanceId, delta };
}

/**
 * Read a decision field by field: it ends up in records that every player
 * receives, so nothing unknown may ride along. Whether it is legal is for the
 * engine to say.
 */
export function parseDecision(value: UnknownRecord): Decision | null {
  const { type, turn } = value;
  if (!Number.isSafeInteger(turn)) return null;
  if (type === "choose") {
    const command = parseCommand(value.command);
    return command && { type, turn: turn as number, command };
  }
  if (type === "adjust") {
    if (value.decision === null) return { type, turn: turn as number, decision: null };
    const decision = parseRollDecision(value.decision);
    return decision && { type, turn: turn as number, decision };
  }
  return type === "discard" && isId(value.instanceId) ? { type, turn: turn as number, instanceId: value.instanceId } : null;
}

const isStep = (value: unknown): value is GameStepName => GAME_STEPS.some((step) => step === value);
const isIds = (value: unknown): value is number[] => Array.isArray(value) && value.every(Number.isSafeInteger);

function isAttendance({ waiting, idle, gone, remainingMs }: UnknownRecord): boolean {
  return isIds(waiting) && isIds(idle) && isIds(gone) && (remainingMs === null || Number.isFinite(remainingMs));
}

function isGameView(value: unknown): value is GameView {
  return isRecord(value) && Number.isSafeInteger(value.startedAt) && isRaceGoalId(value.goal) && Number.isSafeInteger(value.turn) && isStep(value.step) &&
    isAttendance(value) && Array.isArray(value.players) && (value.ranking === null || Array.isArray(value.ranking));
}

/** Checks the envelope only: records come from our own server, at the same version. */
export function parseGameMessage(value: UnknownRecord): GameMessage | null {
  const { type } = value;
  if (type === "waiting") {
    return Number.isSafeInteger(value.turn) && isStep(value.step) && isAttendance(value) ? value as GameMessage : null;
  }
  if (!isGameView(value.game)) return null;
  if (type === "game") return Array.isArray(value.completedSegmentIds) && Array.isArray(value.history) ? value as GameMessage : null;
  return type === "step" && Array.isArray(value.records) && Array.isArray(value.discarded) ? value as GameMessage : null;
}
