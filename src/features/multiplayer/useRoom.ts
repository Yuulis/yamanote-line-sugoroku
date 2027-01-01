import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";
import type { ItemRollDecision, ItemTurnCommand } from "../../types/network";
import { trackEvent } from "../analytics/analytics";
import type { GoalId } from "../editions/types";
import type { RailwayNetwork } from "../game/engine";
import type { GamePlay } from "../game/gamePlay";
import type { MoveAnimation } from "../game/gameSession";
import { itemSessionView } from "../game/itemSession";
import type { StorageLike } from "../game/store/persistence";
import type { GameView } from "./gameProtocol";
import type { Board } from "./pieces";
import { presenceOf, type PresenceNews, type Racer } from "./presence";
import { PROTOCOL_VERSION, type RoomError, type RoomView, type ServerMessage, type Versions } from "./protocol";
import { RACE_RULESET } from "./raceGoals";
import { RoomConnection, type ConnectionStatus } from "./roomConnection";
import { RoomMeter, type WayIn } from "./roomMeter";
import { createRoom, type RoomFailure } from "./roomServer";
import { forgetSeat, isSeatTaken, readSeat, type Seat, writeSeat } from "./seatStore";
import { decisionFor, enterServerGame, hasAnswered, isOver, reduceServerGame, type ServerGame, type ServerGameAction } from "./serverGame";
import { usePresenceNews } from "./usePresenceNews";

export interface RoomState {
  /** `idle`: in no room. */
  readonly status: "idle" | "creating" | ConnectionStatus;
  /** Why the last attempt or the last room ended; null after leaving. The result of a finished game outlives its room. */
  readonly failure: RoomFailure | null;
  /** The last failure ended a room this player was in. */
  readonly interrupted: boolean;
  /** The server refused an action, such as starting alone. The room goes on. */
  readonly refusal: RoomError | null;
  readonly room: RoomView | null;
  readonly playerId: number | null;
  readonly game: ServerGame | null;
  /** When the time limit of the current step ends, on the `performance.now()` clock; null without a limit. */
  readonly answerBy: number | null;
  readonly lastSessionId: number;
}

/** What the server adds to a time limit for showing the move before it: `DISPLAY_MS` in server/wrangler.jsonc. */
export const MOVE_DISPLAY_MS = 8000;

type RoomAction =
  | { type: "entering"; status: "creating" | "connecting" }
  | { type: "status"; status: ConnectionStatus }
  | { type: "received"; message: ServerMessage; at: number }
  | { type: "ended"; failure: RoomFailure | null }
  | { type: "game"; action: ServerGameAction };

const NO_ROOM: RoomState = {
  status: "idle", failure: null, interrupted: false, refusal: null, room: null, playerId: null, game: null, answerBy: null, lastSessionId: 0,
};

/** The seat behind these is gone for good. A game that started without the player answers `already-started`. */
const SEAT_GONE: ReadonlySet<string> = new Set(["seat-lost", "already-started", "room-not-found", "room-closed"]);

/** Builds or finds the network a goal is played on; the same one for the same goal. */
export type NetworkForGoal = (goal: GoalId) => RailwayNetwork;

export function roomVersions(dataVersion: string): Versions {
  return { protocol: PROTOCOL_VERSION, ruleset: RACE_RULESET, dataVersion };
}

/** The room as it is now. Back in the lobby, the last game is gone. */
function withRoom(state: RoomState, room: RoomView, playerId: number | null): RoomState {
  const waits = room.phase === "lobby" && room.players.some(({ id, atResult }) => id === playerId && !atResult);
  return { ...state, room, playerId, refusal: null, ...(waits && { game: null, answerBy: null }) };
}

function receive(state: RoomState, message: ServerMessage, at: number, networkFor: NetworkForGoal): RoomState {
  switch (message.type) {
    case "joined": return withRoom(state, message.room, message.playerId);
    case "room": return withRoom(state, message.room, state.playerId);
    case "error": {
      // The step had already moved on; the message about that is here or on its way.
      if (message.error === "stale-decision") return state;
      const game = message.error === "illegal-decision" && state.game ? reduceServerGame(state.game, { type: "refused" }, networkFor(state.game.view.goal)) : state.game;
      return { ...state, game, refusal: message.error };
    }
    default: {
      if (state.playerId === null) return state;
      const { remainingMs } = message.type === "waiting" ? message : message.game;
      // While a step lasts its limit only stops and starts anew; measured again it would jump by the delay of the line.
      const answerBy = remainingMs === null ? null
        : message.type === "waiting" && state.answerBy !== null ? state.answerBy : at + remainingMs;
      if (state.game) {
        const goal = message.type === "waiting" ? state.game.view.goal : message.game.goal;
        const game = reduceServerGame(state.game, { type: "message", message }, networkFor(goal));
        return { ...state, game, answerBy, lastSessionId: game.session.sessionId };
      }
      if (message.type !== "game") return state;
      const sessionId = state.lastSessionId + 1;
      return { ...state, game: enterServerGame(message, state.playerId, sessionId, networkFor(message.game.goal)), answerBy, lastSessionId: sessionId };
    }
  }
}

function reduceRoom(state: RoomState, action: RoomAction, networkFor: NetworkForGoal): RoomState {
  switch (action.type) {
    case "entering": return { ...NO_ROOM, status: action.status, lastSessionId: state.lastSessionId };
    case "status": return { ...state, status: action.status };
    case "received": return receive(state, action.message, action.at, networkFor);
    case "ended":
      if (action.failure && state.game && isOver(state.game.view)) return { ...state, status: "idle", failure: action.failure };
      return { ...NO_ROOM, failure: action.failure, interrupted: action.failure !== null && state.room !== null, lastSessionId: state.lastSessionId };
    case "game": return state.game ? { ...state, game: reduceServerGame(state.game, action.action, networkFor(state.game.view.goal)) } : state;
  }
}

export interface RoomControls extends Omit<RoomState, "game" | "lastSessionId"> {
  /** What the game on screen is played for, or the next one in the lobby; null outside a room. */
  readonly goal: GoalId | null;
  /** What the server last said about the game; null in the lobby. */
  readonly game: GameView | null;
  /** Where everybody is; null in the lobby. */
  readonly board: Board | null;
  /** `game` is a step ahead of `board` and `play`, which first show the state before it. */
  readonly stepDue: boolean;
  /** The own answer to the current step has been sent. */
  readonly answered: boolean;
  /** The own game, ready for the play screen. */
  readonly play: GamePlay;
  /** Who is in the game, in the order of their signs; those who have left the room as well. */
  readonly racers: readonly Racer[];
  /** What to tell about the others coming and going. */
  readonly presenceNews: readonly PresenceNews[];
  /** Open a room and take the first seat in it. */
  readonly create: (name: string) => void;
  /** `way`: whether the code was typed in or came with an invitation. */
  readonly join: (code: string, name: string, way: Exclude<WayIn, "create">) => void;
  readonly resume: (seat: Seat) => void;
  readonly start: () => void;
  /** Choose what the next game is played for; the server only lets the host do it. */
  readonly chooseGoal: (goal: GoalId) => void;
  /** Back to the lobby from the result. */
  readonly again: () => void;
  /** Take part again after some turns without an answer. */
  readonly back: () => void;
  /** End the game here; the server only lets the last one left do it. */
  readonly finish: () => void;
  readonly leave: () => void;
}

/**
 * One room of the server at a time. Nothing connects before `create`, `join`
 * or `resume`. It stores only the seat, never a game.
 */
export function useRoom(serverUrl: string, dataVersion: string, networkFor: NetworkForGoal, storage: StorageLike | null): RoomControls {
  const reducer = useCallback((state: RoomState, action: RoomAction) => reduceRoom(state, action, networkFor), [networkFor]);
  const [state, dispatch] = useReducer(reducer, NO_ROOM);
  const connection = useRef<RoomConnection | null>(null);
  /** Removes the seat of the current connection from the storage; false when another tab sits on it. */
  const forgetOwnSeat = useRef<(() => boolean) | null>(null);
  /** Tells late answers that the player has moved on. */
  const attempt = useRef(0);
  const [meter] = useState(() => new RoomMeter(trackEvent));
  const versions = useMemo(() => roomVersions(dataVersion), [dataVersion]);

  const abandon = useCallback((): number => {
    connection.current?.dispose();
    connection.current = null;
    forgetOwnSeat.current = null;
    attempt.current += 1;
    return attempt.current;
  }, []);
  useEffect(() => () => { abandon(); }, [abandon]);

  const enter = useCallback((code: string, entry: { name: string } | { key: string }): void => {
    const current = abandon();
    // Only has to differ between tabs; it is no secret.
    const owner = Math.random().toString(36).slice(2);
    let seat: Seat | null = "key" in entry ? { code, key: entry.key } : null;
    dispatch({ type: "entering", status: "connecting" });
    forgetOwnSeat.current = () => {
      if (!seat) return true;
      const taken = isSeatTaken(storage, seat, owner);
      if (!taken) forgetSeat(storage, seat, owner);
      return !taken;
    };
    connection.current = new RoomConnection({
      serverUrl, code, versions, entry, tab: owner,
      onStatus: (status) => { if (attempt.current === current) dispatch({ type: "status", status }); },
      onMessage: (message) => {
        if (attempt.current !== current) return;
        if (message.type === "joined") {
          seat = { code, key: message.key };
          writeSeat(storage, seat, owner);
        }
        meter.received(message);
        dispatch({ type: "received", message, at: performance.now() });
      },
      onEnd: (reason) => {
        if (attempt.current !== current) return;
        connection.current = null;
        forgetOwnSeat.current = null;
        if (seat && SEAT_GONE.has(reason)) forgetSeat(storage, seat);
        else if (seat && reason === "left") forgetSeat(storage, seat, owner);
        if (reason === "left") meter.left();
        else meter.ended(reason);
        dispatch({ type: "ended", failure: reason === "left" ? null : reason });
      },
    });
  }, [serverUrl, versions, storage, abandon, meter]);
  // Another tab may have taken a seat in this room since the screen was drawn; a second one would stay empty.
  const join = useCallback((code: string, name: string, way: Exclude<WayIn, "create">): void => {
    const seat = readSeat(storage);
    const returns = seat?.code === code;
    meter.entering(returns ? null : way);
    enter(code, returns ? { key: seat.key } : { name });
  }, [enter, storage, meter]);
  const resume = useCallback(({ code, key }: Seat): void => {
    meter.entering(null);
    enter(code, { key });
  }, [enter, meter]);
  const create = useCallback((name: string): void => {
    const current = abandon();
    meter.entering("create");
    dispatch({ type: "entering", status: "creating" });
    void createRoom(serverUrl, versions).then((created) => {
      if (attempt.current !== current) return;
      if (created.ok) enter(created.code, { name });
      else {
        meter.ended(created.error);
        dispatch({ type: "ended", failure: created.error });
      }
    });
  }, [serverUrl, versions, abandon, enter, meter]);
  const start = useCallback((): void => { connection.current?.send({ type: "start" }); }, []);
  const chooseGoal = useCallback((goal: GoalId): void => { connection.current?.send({ type: "goal", goal }); }, []);
  const again = useCallback((): void => { connection.current?.send({ type: "again" }); }, []);
  const back = useCallback((): void => { connection.current?.send({ type: "back" }); }, []);
  const finish = useCallback((): void => { connection.current?.send({ type: "finish" }); }, []);
  const leave = useCallback((): void => {
    // For the player it is over now; the connection says goodbye by itself.
    const parting = connection.current;
    const ownsSeat = forgetOwnSeat.current?.() ?? true;
    connection.current = null;
    abandon();
    parting?.leave(ownsSeat);
    meter.left();
    dispatch({ type: "ended", failure: null });
  }, [abandon, meter]);

  // Timers run late in a page that was hidden, so look at the line right away.
  useEffect(() => {
    const check = (): void => { if (document.visibilityState === "visible") connection.current?.check(); };
    window.addEventListener("online", check);
    document.addEventListener("visibilitychange", check);
    return () => {
      window.removeEventListener("online", check);
      document.removeEventListener("visibilitychange", check);
    };
  }, []);

  const { game } = state;
  const next = game?.next;
  // The play screen starts the turn's presentation in the same commit, from the state before the step.
  useEffect(() => {
    if (next) dispatch({ type: "game", action: { type: "show-next" } });
  }, [next]);

  const answer = useCallback((given: Parameters<typeof decisionFor>[1]): void => {
    const decision = game && decisionFor(game, given);
    if (!decision || !connection.current?.send(decision)) return;
    meter.answered(decision);
    dispatch({ type: "game", action: { type: "sent", decision } });
  }, [game, meter]);
  const roll = useCallback(() => answer({ type: "choose" }), [answer]);
  const adjustItemRoll = useCallback((decision: ItemRollDecision | null) => answer({ type: "adjust", decision }), [answer]);
  const discardItem = useCallback((instanceId: string) => answer({ type: "discard", instanceId }), [answer]);
  const editItemDraft = useCallback((command: ItemTurnCommand) =>
    dispatch({ type: "game", action: { type: "draft", command } }), []);
  const finishAnimation = useCallback((animation: MoveAnimation) =>
    dispatch({ type: "game", action: { type: "animation-finished", animation } }), []);

  const session = game?.session ?? null;
  const playedGoal = game?.view.goal ?? null;
  const itemView = useMemo(() => session && playedGoal !== null ? itemSessionView(session, networkFor(playedGoal)) : null, [session, playedGoal, networkFor]);
  const play: GamePlay = {
    session, itemView, startedTurn: !game || game.startedTurn === game.enteredTurn ? null : game.startedTurn, saveStatus: null, saveAttempt: null,
    presentationLimitMs: MOVE_DISPLAY_MS,
    roll, editItemDraft, adjustItemRoll, discardItem, finishAnimation,
  };
  const { status, failure, interrupted, refusal, room, playerId, answerBy } = state;
  const view = game?.view;
  const roomPlayers = room?.players;
  const racers = useMemo(() => view?.players.map(({ id, name }): Racer => ({ id, name, presence: presenceOf(id, view, roomPlayers ?? []) })) ?? [],
    [view, roomPlayers]);
  const presenceNews = usePresenceNews(racers, playerId, view?.startedAt ?? null, state.lastSessionId);
  return {
    status, failure, interrupted, refusal, room, playerId, answerBy, goal: playedGoal ?? room?.goal ?? null, game: game?.view ?? null, board: game?.board ?? null, stepDue: next != null, answered: game !== null && hasAnswered(game), play, racers, presenceNews,
    create, join, resume, start, chooseGoal, again, back, finish, leave,
  };
}
