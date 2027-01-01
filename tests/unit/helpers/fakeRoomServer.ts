/** A room server in memory: the real turns (`server/src/match.ts`) behind a fake WebSocket. */
import {
  attendanceOf, comeBack, createMatch, expire, finish, giveUp, ownProgress, settleAbsent, submit, viewMatch, type Context, type Match, type Progress,
} from "../../../server/src/match";
import type { RailwayNetwork } from "../../../src/features/game/engine";
import { FIRST_RACE_GOAL_ID } from "../../../src/features/multiplayer/raceGoals";
import type { Decision } from "../../../src/features/multiplayer/gameProtocol";
import {
  CLOSE_LEFT, CLOSE_REFUSED, PING, PONG, type ClientMessage, type RoomError, type RoomView, type ServerMessage,
} from "../../../src/features/multiplayer/protocol";
import type { ItemTurnRecord } from "../../../src/types/network";

export const ROOM_CODE = "B2C3D4";
export const SEAT_KEY = "seat-of-player-1";
const OWN_ID = 1;
const RIVAL_ID = 2;
const SEATS = [{ id: OWN_ID, name: "A" }, { id: RIVAL_ID, name: "B" }];

/** Every service is a line of its own here. */
const LINE_GROUPS = { sameLineGroup: (first: string, second: string) => first === second };

/** Player 1 is the app under test; player 2 answers only when a test says so. */
export class FakeRoomServer {
  readonly received: ClientMessage[] = [];
  readonly sockets: FakeSocket[] = [];
  /** Off: connections fail, as without a network. */
  reachable = true;
  answersPings = true;
  match: Match | null = null;
  goal = FIRST_RACE_GOAL_ID;
  private readonly log: ItemTurnRecord[] = [];
  /** Those who came back from the result. */
  private readonly inLobby = new Set<number>();
  private rivalIs: "here" | "away" | "gone" = "here";

  /** `network` has to fit the goal. */
  constructor(public network: RailwayNetwork, private readonly seed = "fake", private readonly idleTurns = Number.POSITIVE_INFINITY) {}

  /** The connection that is open now. */
  get socket(): FakeSocket {
    const socket = this.sockets.at(-1);
    if (!socket) throw new Error("the app has not connected");
    return socket;
  }

  get room(): RoomView {
    const over = this.match?.step === "over";
    const phase = this.match === null || this.inLobby.size > 0 ? "lobby" : over ? "over" : "playing";
    return { code: ROOM_CODE, phase, hostId: OWN_ID, goal: this.goal,
      players: SEATS.filter(({ id }) => id === OWN_ID || this.rivalIs !== "gone")
        .map((seat) => ({ ...seat, connected: seat.id === OWN_ID || this.rivalIs === "here", atResult: over && !this.inLobby.has(seat.id) })) };
  }

  /** The other player goes back to the lobby. */
  rivalReturns(): void {
    this.inLobby.add(RIVAL_ID);
    this.socket.deliver({ type: "room", room: this.room });
  }

  rivalDisconnects(): void {
    this.rivalIs = "away";
    this.socket.deliver({ type: "room", room: this.room });
    this.apply(settleAbsent(this.match!, this.context));
  }

  rivalLeaves(): void {
    this.rivalIs = "gone";
    this.apply(giveUp(this.match!, RIVAL_ID, this.context));
    this.socket.deliver({ type: "room", room: this.room });
  }

  handle(socket: FakeSocket, message: ClientMessage): void {
    this.received.push(message);
    if (message.type === "join" || message.type === "resume") {
      socket.deliver({ type: "joined", playerId: OWN_ID, key: SEAT_KEY, room: this.room });
      if (!this.match || this.inLobby.has(OWN_ID)) return;
      this.sendGame();
      this.applyChange(comeBack(this.match, OWN_ID, this.context));
    } else if (message.type === "goal") {
      this.goal = message.goal;
      socket.deliver({ type: "room", room: this.room });
    } else if (message.type === "again") {
      this.inLobby.add(OWN_ID);
      socket.deliver({ type: "room", room: this.room });
    } else if (message.type === "start") {
      this.inLobby.clear();
      this.log.length = 0;
      this.match = createMatch(SEATS, this.goal, this.seed, this.context);
      socket.deliver({ type: "room", room: this.room });
      this.sendGame();
    } else if (message.type === "leave" || message.type === "farewell") {
      if (this.match && this.match.step !== "over") this.match = giveUp(this.match, OWN_ID, this.context).match;
      socket.drop(CLOSE_LEFT, "left");
    } else if (message.type === "back") this.applyChange(comeBack(this.match!, OWN_ID, this.context));
    else if (message.type === "finish") {
      const finished = finish(this.match!, OWN_ID, this.context);
      if (finished.ok) this.apply(finished);
      else socket.deliver({ type: "error", error: finished.error });
    }
    else this.answer(OWN_ID, message);
  }

  /** The other player gives the plainest answer to the current step, if one is due. */
  rivalAnswers(): void {
    const { match } = this;
    if (!match?.waiting.includes(RIVAL_ID)) return;
    const { turn, step } = match;
    const { pending } = match.players.find(({ id }) => id === RIVAL_ID)!.state;
    this.answer(RIVAL_ID, step === "choose" ? { type: "choose", turn, command: { items: [] } }
      : step === "adjust" ? { type: "adjust", turn, decision: null }
        : { type: "discard", turn, instanceId: pending?.kind === "discard" ? pending.item.id : "" });
  }

  /** The game as a returning player gets it, without a new connection. */
  sendsGameAgain(): void {
    this.sendGame();
  }

  timeLimitPasses(): void {
    this.apply(expire(this.match!, this.context));
  }

  refuse(error: RoomError): void {
    this.socket.deliver({ type: "error", error });
    this.socket.drop(CLOSE_REFUSED, error);
  }

  private get context(): Context {
    return { now: 0, limits: { choose: 20_000, adjust: 10_000, discard: 10_000, display: 8000, idleTurns: this.idleTurns },
      network: this.network, lineGroups: LINE_GROUPS, connected: new Set(this.rivalIs === "here" ? [OWN_ID, RIVAL_ID] : [OWN_ID]) };
  }

  private answer(id: number, decision: Decision): void {
    const result = submit(this.match!, id, decision, this.context);
    if (result.ok) this.apply(result);
    else if (id === OWN_ID) this.socket.deliver({ type: "error", error: result.error });
    else throw new Error(result.error);
  }

  private applyChange(progress: Progress): void {
    if (progress.match !== this.match) this.apply(progress);
  }

  private apply({ match, stepped, records, discarded, finishedTurn }: Progress): void {
    this.match = match;
    for (const { playerId, record } of finishedTurn?.records ?? []) if (playerId === OWN_ID) this.log.push(record);
    const { turn, step } = match;
    this.sockets.at(-1)?.deliver(stepped ? { type: "step", game: viewMatch(match, this.context), records, discarded }
      : { type: "waiting", turn, step, ...attendanceOf(match, this.context) });
  }

  private sendGame(): void {
    this.socket.deliver({ type: "game", game: viewMatch(this.match!, this.context), ...ownProgress(this.match!, OWN_ID, this.log) });
  }

  /** Put this in place of the browser's WebSocket. */
  readonly WebSocket = ((server: FakeRoomServer) => class extends FakeSocket {
    constructor(url: string) {
      super(server, url);
    }
  })(this);
}

/** Everything a browser does later happens in a microtask here, or on a timer for a failed connection. */
export class FakeSocket {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSED = 3;
  readyState: number = FakeSocket.CONNECTING;
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  onclose: ((event: { code: number; reason: string }) => void) | null = null;

  constructor(private readonly server: FakeRoomServer, readonly url: string) {
    server.sockets.push(this);
    queueMicrotask(() => {
      if (this.readyState !== FakeSocket.CONNECTING) return;
      if (!server.reachable) return this.drop(1006, "");
      this.readyState = FakeSocket.OPEN;
      this.onopen?.();
    });
  }

  send(data: string): void {
    if (this.readyState !== FakeSocket.OPEN) throw new Error("not open");
    if (data === PING) {
      if (this.server.answersPings) this.onmessage?.({ data: PONG });
    } else this.server.handle(this, JSON.parse(data) as ClientMessage);
  }

  deliver(message: ServerMessage): void {
    if (this.readyState === FakeSocket.OPEN) this.onmessage?.({ data: JSON.stringify(message) });
  }

  close(): void {
    this.drop(1005, "");
  }

  /** The connection ends, from whichever side. */
  drop(code: number, reason: string): void {
    if (this.readyState === FakeSocket.CLOSED) return;
    this.readyState = FakeSocket.CLOSED;
    this.onclose?.({ code, reason });
  }
}
