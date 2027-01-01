/**
 * The turns of a running game, as pure functions over the stored match. Every
 * move and draw comes from the single-player engine; this module only decides
 * who still has to answer and when everybody moves.
 */
import type { GoalId } from "../../src/features/editions/types";
import {
  beginItemTurn, coverageSections, createItemGame, finishItemTurn, isCoverageGoal, isGameEngineError, openCoverageSections,
  resolveItemDiscard, targetSegmentIds,
  type ItemGameState, type ItemTurnCommand, type ItemTurnRecord, type RailwayNetwork,
} from "../../src/features/game/engine";
import { transfersOfTurn } from "../../src/features/game/gameSummary";
import { hasRollDecision } from "../../src/features/game/itemRollAdjust";
import type {
  Attendance, Decision, GameStepName, GameView, PlayerDiscard, PlayerRecord, PublicPlayer, RankedPlayer,
} from "../../src/features/multiplayer/gameProtocol";
import type { RoomError } from "../../src/features/multiplayer/protocol";
import { raceGoal } from "../../src/features/multiplayer/raceGoals";
import { rankPlayers } from "../../src/features/multiplayer/ranking";
import type { PresentationResolver } from "../../src/features/game/presentationResolver";
import type { ItemRollDecision } from "../../src/types/network";

export interface Limits {
  choose: number;
  adjust: number;
  discard: number;
  /** Added to the first limit after a move, while the move is being shown. */
  display: number;
  /** Turns in a row without an answer after which the game no longer waits for a connected player. */
  idleTurns: number;
}

export interface MatchPlayer {
  id: number;
  name: string;
  /** Turns in a row in which the time limit had to choose for them although they were connected. */
  missed: number;
  /** Left the game for good. The piece stays where it is. */
  gone: boolean;
  /** Up to the last move. */
  transfers: number;
  /** The history only holds the turn in progress; finished turns are in the log. */
  state: ItemGameState;
  command: ItemTurnCommand;
  rollDecision: ItemRollDecision | null;
  /** Kept apart from the state until everybody has chosen, so that nobody sees it early. */
  discardId: string | null;
}

export interface Match {
  startedAt: number;
  goal: GoalId;
  /** The turn being played, from 1. */
  turn: number;
  step: GameStepName;
  /** Null when the game is over, or paused because nobody is connected. */
  deadline: number | null;
  /** Players who still have to answer. */
  waiting: number[];
  players: MatchPlayer[];
  ranking: RankedPlayer[] | null;
}

export interface Context {
  now: number;
  limits: Limits;
  /** For the goal of the match. */
  network: RailwayNetwork;
  lineGroups: Pick<PresentationResolver, "sameLineGroup">;
  connected: ReadonlySet<number>;
}

/** What happened since the last message, and what has to be stored. */
export interface Progress {
  match: Match;
  /** False when somebody answered but others are still thinking. */
  stepped: boolean;
  records: PlayerRecord[];
  discarded: PlayerDiscard[];
  finishedTurn: { turn: number; records: PlayerRecord[] } | null;
}

const NO_ITEMS: ItemTurnCommand = { items: [] };

function awaitChoices(players: MatchPlayer[]): Pick<Match, "step" | "waiting" | "players"> {
  return {
    step: "choose", waiting: players.filter(({ gone }) => !gone).map((player) => player.id),
    players: players.map((player) => ({ ...player, command: NO_ITEMS, rollDecision: null, discardId: null })),
  };
}

/** Each player gets an own generator, so nobody's luck depends on another's choices. */
export function createMatch(seats: readonly { id: number; name: string }[], goal: GoalId, seed: string, context: Context): Match {
  const { config } = raceGoal(goal);
  const players = seats.map(({ id, name }) => ({
    id, name, missed: 0, gone: false, transfers: 0, state: createItemGame(config, `${seed}:${id}`, context.network), command: NO_ITEMS, rollDecision: null, discardId: null,
  }));
  return { startedAt: context.now, goal, turn: 1, ...awaitChoices(players), deadline: context.now + context.limits.choose, ranking: null };
}

function withPlayer(match: Match, id: number, change: (player: MatchPlayer) => MatchPlayer): Match {
  return { ...match, players: match.players.map((player) => player.id === id ? change(player) : player) };
}

/** The same match if nothing changes. */
function awaken(match: Match, id: number): Match {
  return match.step !== "over" && match.players.some((player) => player.id === id && player.missed > 0) ? withPlayer(match, id, (player) => ({ ...player, missed: 0 })) : match;
}

/** Whether the game waits for this player when an answer of theirs is due. */
function isAttentive({ id, gone, missed }: MatchPlayer, { connected, limits }: Context): boolean {
  return !gone && connected.has(id) && missed < limits.idleTurns;
}

/** Apply an answer. The engine throws a GameEngineError when it is illegal. */
function answer(match: Match, id: number, decision: Decision, network: RailwayNetwork): Match {
  return withPlayer(match, id, (player) => {
    if (decision.type === "choose") {
      beginItemTurn(player.state, decision.command, network);
      return { ...player, command: decision.command };
    }
    if (decision.type === "adjust") {
      finishItemTurn(player.state, decision.decision, network);
      return { ...player, rollDecision: decision.decision };
    }
    resolveItemDiscard(player.state, decision.instanceId);
    return { ...player, discardId: decision.instanceId };
  });
}

/** A die on the table that will not be played any more. */
function withoutRoll(player: MatchPlayer): MatchPlayer {
  return player.state.pending?.kind === "roll" ? { ...player, state: { ...player.state, pending: null } } : player;
}

/** Give up the chosen ticket, or the new one when the player did not choose. */
function settleDiscard(player: MatchPlayer): MatchPlayer {
  const { pending } = player.state;
  if (pending?.kind !== "discard") return player;
  return { ...player, state: resolveItemDiscard(player.state, player.discardId ?? pending.item.id).state };
}

function currentRecord({ id, state }: MatchPlayer): PlayerRecord {
  const record = state.pending?.kind === "discard" ? state.pending.record as ItemTurnRecord : state.movementHistory.at(-1);
  if (!record) throw new Error("a resolved turn must have a record");
  return { playerId: id, record };
}

function coveredSections(state: Pick<ItemGameState, "config" | "completedSegmentIds">, network: RailwayNetwork): number {
  // Under a coverage goal a section counts whichever way it was ridden.
  if (isCoverageGoal(state.config)) return coverageSections(state.config, network).length - openCoverageSections(state, network).length;
  const completed = new Set(state.completedSegmentIds);
  return targetSegmentIds(state.config, network).filter((id) => completed.has(id)).length;
}

function finalRanking(players: readonly MatchPlayer[], network: RailwayNetwork): RankedPlayer[] {
  return rankPlayers(players.map(({ id, state, transfers, gone }) => ({
    playerId: id, cleared: state.status === "completed", gone, coveredSections: coveredSections(state, network), transfers,
  })));
}

/** Collects one or more steps into a single message. */
class Run {
  private readonly records: PlayerRecord[] = [];
  private readonly discarded: PlayerDiscard[] = [];
  private finishedTurn: Progress["finishedTurn"] = null;
  private stepped = false;

  constructor(private match: Match, private readonly context: Context) {}

  private get attentive(): number[] {
    return this.match.players.filter((player) => isAttentive(player, this.context)).map(({ id }) => id);
  }

  /**
   * Move on for as long as no attentive player has to answer. While there is
   * none at all, the game stands still; then the step gets its full time again.
   */
  settle(): Progress {
    const { now, limits } = this.context;
    while (this.match.step !== "over") {
      const { attentive } = this;
      if (attentive.length === 0 || this.match.waiting.some((id) => attentive.includes(id))) break;
      this.next();
    }
    const { step } = this.match;
    if (step === "over" || this.attentive.length === 0) {
      if (this.match.deadline !== null) this.match = { ...this.match, deadline: null };
    } else if (this.stepped || this.match.deadline === null) {
      this.match = { ...this.match, deadline: now + limits[step] + (this.records.length > 0 ? limits.display : 0) };
    }
    return {
      match: this.match, stepped: this.stepped, records: this.records, discarded: this.discarded, finishedTurn: this.finishedTurn,
    };
  }

  /**
   * Close the current step. Whoever has not answered uses no ticket, keeps the
   * die, or gives up the new ticket: the values a player starts a turn with.
   */
  next(): void {
    this.stepped = true;
    if (this.match.step === "choose") this.reveal();
    else if (this.match.step === "adjust") this.move();
    else this.finishTurn();
  }

  private reveal(): void {
    const { network, connected } = this.context;
    const { waiting } = this.match;
    const players = this.match.players.map((entry) => {
      if (entry.gone) return entry;
      const player = waiting.includes(entry.id) && connected.has(entry.id) ? { ...entry, missed: entry.missed + 1 } : entry;
      const { state } = beginItemTurn(player.state, player.command, network);
      // A ticket without a die has already moved here. Keep it back: everybody moves together.
      return state.pending?.kind === "roll" ? { ...player, state } : player;
    });
    const deciding = players.filter((player) => hasRollDecision(player.state)).map((player) => player.id);
    this.match = { ...this.match, step: "adjust", waiting: deciding, players };
    if (deciding.length === 0) this.move();
  }

  private move(): void {
    const { network, lineGroups } = this.context;
    let players = this.match.players.map((player) => {
      if (player.gone) return player;
      const moved = { ...player, state: (player.state.pending?.kind === "roll"
        ? finishItemTurn(player.state, player.rollDecision, network) : beginItemTurn(player.state, player.command, network)).state };
      const { transfers } = transfersOfTurn(currentRecord(moved).record, player.state.currentServiceId, lineGroups);
      return { ...moved, transfers: player.transfers + transfers };
    });
    this.records.push(...players.filter(({ gone }) => !gone).map(currentRecord));
    // The last turn needs no more answers: a ticket no longer matters.
    if (players.some(({ state }) => state.status === "completed")) players = players.map(settleDiscard);
    const discarding = players.filter(({ state }) => state.pending?.kind === "discard").map((player) => player.id);
    this.match = { ...this.match, step: "discard", waiting: discarding, players };
    if (discarding.length === 0) this.finishTurn();
  }

  /** Settle what is left of a turn in which everybody has moved. */
  private closeTurn(): MatchPlayer[] {
    const match = { ...this.match, players: this.match.players.map(settleDiscard) };
    // Whoever left after the move has still moved.
    const records = match.players.filter(({ state }) => state.movementHistory.length > 0).map(currentRecord);
    this.discarded.push(...records.flatMap(({ playerId, record }) =>
      record.discardedInstanceId === null ? [] : [{ playerId, instanceId: record.discardedInstanceId }]));
    this.finishedTurn = { turn: match.turn, records };
    return match.players.map((player) => ({ ...player, state: { ...player.state, movementHistory: [] } }));
  }

  private finishTurn(): void {
    const players = this.closeTurn();
    if (players.some(({ state }) => state.status === "completed")) this.end(players, this.match.turn);
    else this.match = { ...this.match, turn: this.match.turn + 1, ...awaitChoices(players) };
  }

  private end(players: MatchPlayer[], turn: number): void {
    this.match = { ...this.match, turn, step: "over", waiting: [], players, ranking: finalRanking(players, this.context.network) };
  }

  /** End the game as it stands. A turn without a move does not count. */
  stop(): void {
    this.stepped = true;
    if (this.match.step === "discard") this.end(this.closeTurn(), this.match.turn);
    else this.end(this.match.players.map(withoutRoll), this.match.turn - 1);
  }
}

/** The time limit has passed, even if the alarm for it is still to come. */
export function isOverdue(match: Match, now: number): boolean {
  return match.deadline !== null && now >= match.deadline;
}

/** Take one player's answer; everybody moves once no attentive player is left to wait for. */
export function submit(
  match: Match, playerId: number, decision: Decision, context: Context,
): ({ ok: true } & Progress) | { ok: false; error: RoomError } {
  // Also covers a second answer and one that crossed the time limit on its way.
  if (isOverdue(match, context.now) || decision.type !== match.step || decision.turn !== match.turn || !match.waiting.includes(playerId)) {
    return { ok: false, error: "stale-decision" };
  }
  let answered: Match;
  try {
    answered = answer(awaken(match, playerId), playerId, decision, context.network);
  } catch (error) {
    if (isGameEngineError(error)) return { ok: false, error: "illegal-decision" };
    throw error;
  }
  return { ok: true, ...new Run({ ...answered, waiting: match.waiting.filter((id) => id !== playerId) }, context).settle() };
}

/** The time limit has passed: close the step for everybody. */
export function expire(match: Match, context: Context): Progress {
  const run = new Run(match, context);
  if (match.step !== "over") run.next();
  return run.settle();
}

/** Somebody disconnected: go on if only absent players are missing. Keeps the match itself if nothing changes. */
export function settleAbsent(match: Match, context: Context): Progress {
  return new Run(match, context).settle();
}

/** The player is here again, from a broken line or from doing nothing. A game that stood still goes on. */
export function comeBack(match: Match, playerId: number, context: Context): Progress {
  return new Run(awaken(match, playerId), context).settle();
}

/** The player leaves for good. A move already made still counts; a die on the table does not. */
export function giveUp(match: Match, playerId: number, context: Context): Progress {
  const left = withPlayer(match, playerId, (player) => ({ ...withoutRoll(player), gone: true }));
  return new Run({ ...left, waiting: left.waiting.filter((id) => id !== playerId) }, context).settle();
}

/** The only one left may end the game here. */
export function finish(match: Match, playerId: number, context: Context): ({ ok: true } & Progress) | { ok: false; error: RoomError } {
  const staying = match.players.filter(({ gone }) => !gone);
  if (match.step === "over" || staying.length !== 1 || staying[0]!.id !== playerId) return { ok: false, error: "stale-decision" };
  const run = new Run(match, context);
  run.stop();
  return { ok: true, ...run.settle() };
}

export function pause(match: Match): Match {
  return { ...match, deadline: null };
}

/** Built field by field, so that generator states cannot slip through. */
function publicPlayer({ id, name, transfers, state }: MatchPlayer, network: RailwayNetwork): PublicPlayer {
  const { pending } = state;
  const at = pending?.kind === "discard" ? pending.position : state;
  return {
    id, name, transfers, stationId: at.currentStationId, serviceId: at.currentServiceId, direction: at.direction,
    inventory: at.inventory.map(({ id: itemId, kind }) => ({ id: itemId, kind })),
    effects: {
      delayDueTurns: at.effects.delayDueTurns, suspensions: at.effects.suspensions,
      detourPending: at.effects.detourPending, oversleepPending: at.effects.oversleepPending,
    },
    coveredSections: coveredSections({ config: state.config, completedSegmentIds: [...at.completedSegmentIds] }, network),
    roll: pending?.kind === "roll" ? {
      command: pending.command, rawRoll: pending.rawRoll,
      ride: { serviceId: pending.resolvedRide.serviceId, direction: pending.resolvedRide.direction },
    } : null,
    overflow: pending?.kind === "discard" ? { id: pending.item.id, kind: pending.item.kind } : null,
  };
}

export function attendanceOf({ players, waiting, deadline }: Match, { now, limits }: Context): Attendance {
  const idsOf = (chosen: readonly MatchPlayer[]) => chosen.map(({ id }) => id);
  return {
    waiting, idle: idsOf(players.filter(({ gone, missed }) => !gone && missed >= limits.idleTurns)), gone: idsOf(players.filter(({ gone }) => gone)),
    remainingMs: deadline === null ? null : Math.max(0, deadline - now),
  };
}

export function viewMatch(match: Match, context: Context): GameView {
  const { network } = context;
  return {
    startedAt: match.startedAt, goal: match.goal, turn: match.turn, step: match.step, ...attendanceOf(match, context),
    players: match.players.map((player) => publicPlayer(player, network)), ranking: match.ranking,
  };
}

/** What only this player receives; `log` holds their records of finished turns. */
export function ownProgress(match: Match, playerId: number, log: readonly ItemTurnRecord[]) {
  const player = match.players.find(({ id }) => id === playerId);
  if (!player) throw new Error("not a player of this game");
  const { pending, movementHistory, completedSegmentIds } = player.state;
  return pending?.kind === "discard"
    ? { completedSegmentIds: [...pending.position.completedSegmentIds], history: [...log, pending.record as ItemTurnRecord] }
    : { completedSegmentIds, history: [...log, ...movementHistory] };
}
