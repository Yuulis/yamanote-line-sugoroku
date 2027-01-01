/**
 * The player's own game as the server reports it, in the shape the play screen
 * already shows. Pure: results come in as messages, and the only engine code
 * used here re-traces moves that the server has decided.
 */
import type { DeepReadonly, ItemGameState, ItemRollDecision, ItemTurnCommand, ItemTurnRecord, PendingItemTurn } from "../../types/network";
import {
  advanceWithMode, createItemGame, isItemSave, resolveItemDiscard,
  type ItemTurnEvent, type ItemTurnResult, type RailwayNetwork,
} from "../game/engine";
import type { GameSession, MoveAnimation, SessionPhase } from "../game/gameSession";
import { hasRollDecision } from "../game/itemRollAdjust";
import { createItemSession, itemLastMove, reduceItemSession, stageResolution } from "../game/itemSession";
import { type Board, movedBoard, restingBoard } from "./pieces";
import { raceGoal } from "./raceGoals";
import type { Decision, GameMessage, GameStepName, GameView, PublicPlayer } from "./gameProtocol";

type StepMessage = Extract<GameMessage, { type: "step" }>;

export interface ServerGame {
  readonly playerId: number;
  readonly view: GameView;
  readonly session: GameSession;
  /** The latest turn whose die has been shown or is about to be. */
  readonly startedTurn: number;
  /** `startedTurn` when the session was entered: that die is shown as it lies. */
  readonly enteredTurn: number;
  /** The answer on its way; the server says when it counts. */
  readonly sent: { readonly turn: number; readonly step: GameStepName } | null;
  /**
   * A step that has arrived but is not on screen yet. The screen first renders
   * the state before it, from which the turn's presentation starts. A step
   * without news for this player also waits here for the move on screen to end.
   */
  readonly next: StepMessage | null;
  /** Everybody's place as of the last step on screen. */
  readonly board: Board;
}

export type ServerGameAction =
  | { type: "message"; message: GameMessage }
  /** The state before `next` has been rendered. */
  | { type: "show-next" }
  | { type: "draft"; command: ItemTurnCommand }
  | { type: "sent"; decision: Decision }
  /** The server refused the last answer; it can be given again. */
  | { type: "refused" }
  | { type: "animation-finished"; animation: MoveAnimation };

/** Stands where the engine keeps a seed or a generator state: the real ones never leave the server. */
const NO_SEED = "kept-by-the-server";

function ownPlayer(view: GameView, playerId: number): PublicPlayer {
  const player = view.players.find(({ id }) => id === playerId);
  if (!player) throw new Error("the game does not include this player");
  return player;
}

function gameOf(session: GameSession): ItemGameState {
  if (!isItemSave(session.game)) throw new Error("a server game always has items");
  return session.game;
}

/** A roll this player may still change; anybody else's stays with the server. */
function pendingRoll({ turn, waiting }: GameView, player: PublicPlayer): PendingItemTurn | null {
  if (!player.roll || !waiting.includes(player.id)) return null;
  const { command, ride, rawRoll } = player.roll;
  return { kind: "roll", turn, command, resolvedRide: ride, rawRoll, rngStateAfterRoll: NO_SEED };
}

/** The choice left open by a pickup with a full inventory, as the engine keeps it. */
function openPickup(record: DeepReadonly<ItemTurnRecord>) {
  if (record.discardedInstanceId !== null) return null;
  for (const event of record.itemEvents) if (event.type === "pickup-pending-discard") return event;
  return null;
}

function traceMovement(game: ItemGameState, record: DeepReadonly<ItemTurnRecord>, network: RailwayNetwork) {
  if (record.kind === "deadhead") return advanceWithMode(game, { mode: "deadhead" }, network);
  const riding = { ...game, currentServiceId: record.resolvedRide.serviceId, direction: record.resolvedRide.direction };
  const { movementMode: mode } = record;
  return advanceWithMode(riding, mode === "normal" || mode === "rapid" ? { mode, pips: record.pips } : { mode }, network);
}

/** One own turn as the engine would have returned it, from the record of it. */
export function replayTurn(before: ItemGameState, record: ItemTurnRecord, player: PublicPlayer, network: RailwayNetwork): ItemTurnResult {
  const moved = traceMovement(before, record, network);
  if (moved.stationId !== record.toStationId) throw new Error("the record does not match the game before it");
  const landing = itemLastMove(record, network)?.landing;
  const events: ItemTurnEvent[] = [...moved.events, ...(landing ? [landing] : []), ...record.itemEvents];
  const ride = record.kind === "deadhead" ? record.relocation : record.landing ?? record.resolvedRide;
  const pickup = openPickup(record);
  const { movementHistory, pending: _pending, ...base } = before;
  const position = {
    ...base, turn: record.turn, status: moved.cleared ? "completed" as const : "playing" as const,
    currentStationId: moved.stationId, currentServiceId: ride.serviceId, direction: ride.direction,
    completedSegmentIds: [...moved.completedSegmentIds], effects: player.effects,
    inventory: pickup ? pickup.candidates.filter(({ id }) => id !== pickup.item.id).map((item) => ({ ...item })) : player.inventory,
  };
  if (!pickup) return { state: { ...position, pending: null, movementHistory: [...movementHistory, record] }, events, record };
  const pending: PendingItemTurn = {
    kind: "discard", turn: record.turn, item: pickup.item, candidates: pickup.candidates, nextItemRngState: NO_SEED, position, record,
  };
  return { state: { ...before, pending }, events, record: null };
}

/** The game as it stands, without the way it got there. */
function restoreGame(
  { game: view, completedSegmentIds, history }: Extract<GameMessage, { type: "game" }>, player: PublicPlayer, network: RailwayNetwork,
): ItemGameState {
  const { movementHistory: _history, pending: _pending, ...fresh } = createItemGame(raceGoal(view.goal).config, NO_SEED, network);
  const latest = history.at(-1);
  const position = {
    ...fresh, turn: latest?.turn ?? 0, currentStationId: player.stationId, currentServiceId: player.serviceId, direction: player.direction,
    status: latest?.stopReason === "goal" ? "completed" as const : "playing" as const,
    completedSegmentIds, inventory: player.inventory, effects: player.effects,
  };
  if (!latest || !player.overflow) return { ...position, movementHistory: history, pending: pendingRoll(view, player) };
  return {
    ...position, turn: latest.turn - 1, movementHistory: history.slice(0, -1),
    pending: { kind: "discard", turn: latest.turn, item: player.overflow, candidates: [...player.inventory, player.overflow],
      nextItemRngState: NO_SEED, position, record: latest },
  };
}

export function isOver(view: GameView): boolean {
  return view.step === "over";
}

export function hasAnswered({ view, playerId, sent }: ServerGame): boolean {
  return !view.waiting.includes(playerId) || (sent?.turn === view.turn && sent.step === view.step);
}

/** What the player can do once nothing moves any more. */
function restingPhase(state: ServerGame, game: ItemGameState): SessionPhase {
  if (hasAnswered(state)) return "waiting";
  const { view } = state;
  if (view.step === "choose") return "idle";
  if (view.step === "adjust") return game.pending?.kind === "roll" ? "awaiting-adjust" : "waiting";
  return game.pending?.kind === "discard" ? "awaiting-discard" : "waiting";
}

function withSession(state: ServerGame, session: GameSession): ServerGame {
  return session === state.session ? state : { ...state, session };
}

/** Let the player act again, unless a move is on screen or about to be. */
function rest(state: ServerGame): ServerGame {
  const { session, next } = state;
  if (next || session.phase === "animating") return state;
  const phase = restingPhase(state, gameOf(session));
  return phase === session.phase ? state : withSession(state, bump({ ...session, phase }));
}

/** Any change of what can be answered makes earlier callbacks stale. */
function bump(session: GameSession): GameSession {
  return { ...session, item: { ...session.item!, decisionRevision: session.item!.decisionRevision + 1 } };
}

/** `network` is the one of the goal in the message. `sessionId` differs for every entry, so the screen shows the state without replaying anything. */
export function enterServerGame(
  message: Extract<GameMessage, { type: "game" }>, playerId: number, sessionId: number, network: RailwayNetwork,
): ServerGame {
  const { game: view } = message;
  const game = restoreGame(message, ownPlayer(view, playerId), network);
  const undecided = game.pending?.kind === "roll" && !hasRollDecision(game) ? { ...game, pending: null } : game;
  const session = createItemSession(raceGoal(view.goal).config, NO_SEED, network, sessionId, undecided);
  // A die that is already on the table has been shown; the rest of the turn has not.
  const startedTurn = undecided.pending?.kind === "roll" ? view.turn : view.turn - 1;
  return rest({ playerId, view, session, sent: null, next: null, startedTurn, enteredTurn: startedTurn, board: restingBoard(view) });
}

function finishAnimation(state: ServerGame, animation: MoveAnimation, network: RailwayNetwork): ServerGame {
  const { sessionId, turn, decisionRevision } = animation;
  return withSession(state, reduceItemSession(state.session, { type: "animation-finished", sessionId, turn, decisionRevision }, network));
}

/** The turn has been played out by the server: end what is still on screen from before. */
function catchUp(state: ServerGame, network: RailwayNetwork): ServerGame {
  const still = state.session.animation ? finishAnimation(state, state.session.animation, network) : state;
  const shown = showNext(still, network);
  return shown.session.animation ? finishAnimation(shown, shown.session.animation, network) : shown;
}

/**
 * The game ended in the middle of a turn, which does not count: take the die
 * off the table. As a new session, so that nothing goes on playing that turn.
 */
function dropTurn(state: ServerGame, view: GameView): ServerGame {
  const { session } = state;
  const { turn } = view;
  return {
    ...state, view, sent: null, next: null, startedTurn: turn, enteredTurn: turn,
    session: bump({ ...session, sessionId: session.sessionId + 1, phase: "waiting", game: { ...gameOf(session), pending: null } }),
  };
}

function receiveStep(current: ServerGame, message: StepMessage, network: RailwayNetwork): ServerGame {
  const player = ownPlayer(message.game, current.playerId);
  const record = message.records.find(({ playerId }) => playerId === current.playerId)?.record;
  const starting = record?.turn ?? (pendingRoll(message.game, player) ? message.game.turn : null);
  if (isOver(message.game) && current.startedTurn > message.game.turn) return dropTurn(catchUp(current, network), message.game);
  // Nothing of the own game starts: the move on screen may end in peace.
  if (starting === null && current.session.animation && !current.next) return { ...current, view: message.game, sent: null, next: message };
  const state = catchUp(current, network);
  const command = record?.command ?? player.roll?.command;
  const { session } = state;
  return {
    ...state, view: message.game, sent: null, next: message, startedTurn: starting ?? state.startedTurn,
    // The turn starts with the ticket the server used: a time limit may have passed first.
    session: bump({ ...session, phase: "waiting", item: { ...session.item!, draft: command ?? session.item!.draft } }),
  };
}

/** Give up a ticket after the move that found it has been shown. */
function settleDiscard(session: GameSession, instanceId: string, network: RailwayNetwork): GameSession {
  const { state, events, record } = resolveItemDiscard(gameOf(session), instanceId);
  return bump({
    ...session, game: state, lastMove: itemLastMove(record ?? undefined, network),
    item: { ...session.item!, events: [...session.item!.events, ...events] },
  });
}

function showNext(state: ServerGame, network: RailwayNetwork): ServerGame {
  const { next, playerId } = state;
  if (!next || state.session.animation) return state;
  const player = ownPlayer(next.game, playerId);
  const record = next.records.find((entry) => entry.playerId === playerId)?.record;
  const given = next.discarded.find((entry) => entry.playerId === playerId)?.instanceId;
  let { session } = state;
  if (record) {
    let result = replayTurn({ ...gameOf(session), pending: null }, record, player, network);
    if (given !== undefined && result.state.pending) {
      const settled = resolveItemDiscard(result.state, given);
      result = { ...settled, events: [...result.events, ...settled.events] };
    }
    const staged = stageResolution(session, result);
    session = reduceItemSession(staged, {
      type: "item-save-attempted", sessionId: staged.sessionId, turn: staged.game.turn, decisionRevision: staged.item!.decisionRevision,
    }, network);
  } else if (given !== undefined && gameOf(session).pending?.kind === "discard") session = settleDiscard(session, given, network);
  else {
    const game = { ...gameOf(session), pending: pendingRoll(next.game, player) };
    if (game.pending && hasRollDecision(game)) session = { ...session, game };
  }
  return rest({ ...state, next: null, session, board: next.records.length > 0 ? movedBoard(state.board, next.game, next.records) : state.board });
}

export function reduceServerGame(state: ServerGame, action: ServerGameAction, network: RailwayNetwork): ServerGame {
  switch (action.type) {
    case "message": {
      const { message } = action;
      // A result that is on screen, or about to be, does not start over after a broken line.
      if (message.type === "game" && isOver(state.view) && isOver(message.game) && message.game.startedAt === state.view.startedAt) return state;
      if (message.type === "game") return enterServerGame(message, state.playerId, state.session.sessionId + 1, network);
      if (message.type === "step") return receiveStep(state, message, network);
      const { turn, step, waiting, idle, gone, remainingMs } = message;
      return turn === state.view.turn && step === state.view.step ? rest({ ...state, view: { ...state.view, waiting, idle, gone, remainingMs } }) : state;
    }
    case "show-next": return showNext(state, network);
    case "draft": return state.session.phase !== "idle" || state.view.step !== "choose" ? state
      : withSession(state, bump({ ...state.session, item: { ...state.session.item!, draft: action.command } }));
    case "sent": return rest({ ...state, sent: { turn: action.decision.turn, step: action.decision.type } });
    case "refused": return rest({ ...state, sent: null });
    case "animation-finished": return rest(showNext(finishAnimation(state, action.animation, network), network));
  }
}

/** The answer to give now, or null when the server does not wait for one of this kind. */
export function decisionFor(
  { session, view }: ServerGame, answer: { type: "choose" } | { type: "adjust"; decision: ItemRollDecision | null } | { type: "discard"; instanceId: string },
): Decision | null {
  const { turn, step } = view;
  if (answer.type !== step) return null;
  if (answer.type === "choose") return session.phase === "idle" ? { type: "choose", turn, command: { items: [...session.item!.draft.items] } } : null;
  if (answer.type === "adjust") return session.phase === "awaiting-adjust" ? { ...answer, turn } : null;
  return session.phase === "awaiting-discard" ? { ...answer, turn } : null;
}
