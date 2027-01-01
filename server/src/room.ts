import { DurableObject } from "cloudflare:workers";
import type { GoalId } from "../../src/features/editions/types";
import type { Decision, PlayerRecord } from "../../src/features/multiplayer/gameProtocol";
import {
  CLOSE_LEFT, parseClientMessage, PING, PONG, type ClientMessage, type RoomError, type ServerMessage,
} from "../../src/features/multiplayer/protocol";
import type { Env } from "./env";
import {
  attendanceOf, comeBack, createMatch, expire, finish, giveUp, isOverdue, ownProgress, pause, settleAbsent, submit, viewMatch,
  type Context, type Match, type Progress,
} from "./match";
import { gameLineGroups, gameNetwork } from "./network";
import { dismiss, refuseSocket, sendMessage } from "./refuse";
import {
  chooseGoal, createRoom, endGame, joinRoom, leaveRoom, readRoom, resumeSeat, returnToLobby, startGame, viewRoom,
  type Player, type Result, type RoomRecord,
} from "./roomState";
import { SERVER_VERSIONS } from "./versions";

const RECORD_KEY = "room";
/** One entry per finished turn; the number is padded so that keys sort by turn. */
const TURN_KEY_PREFIX = "turn:";
const TURN_KEY_DIGITS = 5;
/** Sockets that have not joined yet; the oldest gives way to a new one. */
const MAX_WAITING_SOCKETS = 8;
const MESSAGE_WINDOW_MS = 10_000;
const MAX_MESSAGES_PER_WINDOW = 20;

/** Kept with the socket, so it survives hibernation. */
type Attachment = { playerId: number; tab: string } | { waitingSince: number };

/**
 * One room. The object hibernates between messages and loses its memory, so
 * everything needed later is in storage or attached to a socket. Do not use
 * timers here: they prevent hibernation, which is what keeps rooms free.
 */
export class Room extends DurableObject<Env> {
  private record: RoomRecord | null;
  /** Lost on hibernation, which takes longer than the window anyway. */
  private readonly received = new WeakMap<WebSocket, { count: number; since: number }>();

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.record = readRoom(ctx.storage.kv.get(RECORD_KEY), SERVER_VERSIONS);
    // Lets a client notice a dead line. The runtime answers without waking the room, at no charge.
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair(PING, PONG));
  }

  /** Create the room, or return false when the code is taken. */
  async create(code: string): Promise<boolean> {
    if (this.ctx.storage.kv.get(RECORD_KEY) !== undefined) return false;
    const now = Date.now();
    this.save(createRoom(code, now, SERVER_VERSIONS));
    await this.ctx.storage.setAlarm(now + this.env.ROOM_EMPTY_MS);
    return true;
  }

  override fetch(): Response {
    // An unknown code must stay free of writes: anybody can try codes.
    if (!this.liveRecord()) return refuseSocket("room-not-found");
    const waiting = this.openSockets().flatMap(({ socket, attachment }) =>
      "waitingSince" in attachment ? [{ socket, since: attachment.waitingSince }] : []);
    if (waiting.length >= MAX_WAITING_SOCKETS) {
      dismiss(waiting.reduce((oldest, next) => next.since < oldest.since ? next : oldest).socket, "too-many-requests");
    }
    const { 0: client, 1: server } = new WebSocketPair();
    this.ctx.acceptWebSocket(server);
    this.attach(server, { waitingSince: Date.now() });
    return new Response(null, { status: 101, webSocket: client });
  }

  override async webSocketMessage(socket: WebSocket, data: string | ArrayBuffer): Promise<void> {
    if (socket.readyState !== WebSocket.OPEN) return;
    if (this.isFlooding(socket)) return this.drop(socket, "too-many-messages");
    const message = typeof data === "string" ? parseClientMessage(data, SERVER_VERSIONS) : "bad-message";
    if (typeof message === "string") return this.drop(socket, message);
    const record = this.liveRecord();
    if (!record) return this.drop(socket, "room-closed");
    const attachment = this.attachmentOf(socket);
    try {
      if ("playerId" in attachment) await this.act(record, socket, attachment.playerId, message);
      else await this.enter(record, socket, message);
    } catch (error) {
      // Storage refuses writes once the free quota of the day is used up.
      console.error("handling a message failed", error);
      if (socket.readyState === WebSocket.OPEN) await this.drop(socket, "unavailable");
    }
  }

  override async webSocketClose(socket: WebSocket): Promise<void> {
    // Completes the closing handshake; without it the client waits for seconds.
    socket.close();
    await this.onGone(socket);
  }

  override async webSocketError(socket: WebSocket): Promise<void> {
    await this.onGone(socket);
  }

  override async alarm(): Promise<void> {
    const record = this.liveRecord();
    if (!record) return this.destroy();
    const { match } = record;
    if (this.connected().size === 0) {
      // A turn limit passed before the last disconnect was noticed: the game waits.
      if (!match || match.deadline === null) return this.destroy();
      return this.pauseWhenEmpty();
    }
    if (match && isOverdue(match, Date.now())) await this.apply(record, expire(match, this.context(match.goal)));
    else await this.schedule(record);
  }

  private endOf(record: RoomRecord): number {
    return record.createdAt + this.env.ROOM_MAX_AGE_MS;
  }

  /** The room, unless its time is over: an alarm can run late. */
  private liveRecord(): RoomRecord | null {
    return this.record && Date.now() < this.endOf(this.record) ? this.record : null;
  }

  /** The first message of a socket: take a seat or return to one. */
  private async enter(record: RoomRecord, socket: WebSocket, message: ClientMessage): Promise<void> {
    if (message.type === "join") {
      const joined = joinRoom(record, message.name, crypto.randomUUID(), this.connected());
      if (!joined.ok) {
        // The name can be corrected on the same connection.
        if (joined.error === "invalid-name") sendMessage(socket, { type: "error", error: joined.error });
        else dismiss(socket, joined.error);
        return;
      }
      this.save(joined.record);
      this.seat(joined.record, socket, joined.player, message.tab);
    } else if (message.type === "resume") {
      const resumed = resumeSeat(record, message.key);
      if (!resumed.ok) return dismiss(socket, resumed.error);
      for (const open of this.openSockets()) {
        if ("playerId" in open.attachment && open.attachment.playerId === resumed.player.id) dismiss(open.socket, "replaced");
      }
      this.seat(record, socket, resumed.player, message.tab);
      // Whoever is back in the lobby is done with the last game.
      if (record.match && (record.phase === "playing" || resumed.player.atResult)) await this.returnTo(record, record.match, socket, resumed.player.id);
    } else if (message.type === "farewell") {
      const seated = resumeSeat(record, message.key);
      if (!seated.ok) return dismiss(socket, seated.error);
      const { id } = seated.player;
      const elsewhere = this.openSockets().some(({ attachment }) => "playerId" in attachment && attachment.playerId === id && attachment.tab !== message.tab);
      if (elsewhere) return dismiss(socket, "replaced");
      await this.removePlayer(record, socket, id);
    } else dismiss(socket, "bad-message");
  }

  private seat(record: RoomRecord, socket: WebSocket, player: Player, tab: string): void {
    this.attach(socket, { playerId: player.id, tab });
    sendMessage(socket, { type: "joined", playerId: player.id, key: player.key, room: viewRoom(record, this.connected()) });
    this.broadcast(record, socket);
  }

  /** A message from a seated player. */
  private async act(record: RoomRecord, socket: WebSocket, playerId: number, message: ClientMessage): Promise<void> {
    if (message.type === "start") {
      const started = startGame(record, playerId, this.connected());
      if (!this.report(socket, started)) return;
      const { goal } = started.record;
      const context = this.context(goal);
      const match = createMatch(started.record.players, goal, crypto.randomUUID(), context);
      const playing = { ...started.record, match };
      for (const [key] of this.ctx.storage.kv.list({ prefix: TURN_KEY_PREFIX })) this.ctx.storage.kv.delete(key);
      this.save(playing);
      // They still look at the last result, and keep it: the app only learns that the seat is gone.
      for (const open of this.openSockets()) {
        const { attachment } = open;
        if ("playerId" in attachment && !playing.players.some(({ id }) => id === attachment.playerId)) dismiss(open.socket, "already-started");
      }
      this.broadcast(playing);
      this.sendToPlayers((id) => ({ type: "game", game: viewMatch(match, context), ...ownProgress(match, id, []) }));
      await this.schedule(playing);
    } else if (message.type === "goal") {
      const chosen = chooseGoal(record, playerId, message.goal, this.connected());
      if (chosen !== record) this.commit(chosen);
    } else if (message.type === "again") {
      const returned = returnToLobby(record, playerId, Date.now());
      if (!this.report(socket, returned) || returned.record === record) return;
      this.commit(returned.record);
      // The room's time has started anew, and nothing else is due.
      if (record.phase === "over") await this.schedule(returned.record);
    } else if (message.type === "leave") await this.removePlayer(record, socket, playerId);
    else if (message.type === "back") {
      if (record.match) await this.applyChange(record, comeBack(record.match, playerId, this.context(record.match.goal)));
    } else if (message.type === "finish") {
      if (!record.match) return sendMessage(socket, { type: "error", error: "stale-decision" });
      const finished = finish(record.match, playerId, this.context(record.match.goal));
      if (this.report(socket, finished)) await this.apply(record, finished);
    } else if (message.type === "join" || message.type === "resume" || message.type === "farewell") await this.drop(socket, "bad-message");
    else await this.decide(record, socket, playerId, message);
  }

  /** The player leaves for good, on `socket`, which need not be the one they sat on. */
  private async removePlayer(record: RoomRecord, socket: WebSocket, playerId: number): Promise<void> {
    const left = leaveRoom(record, playerId);
    // Say goodbye only after the seat is gone from storage, which can fail.
    if (left.players.length === 0) return this.destroy(socket);
    if (record.phase === "playing" && record.match) await this.apply(left, giveUp(record.match, playerId, this.context(record.match.goal)));
    else this.save(left);
    socket.close(CLOSE_LEFT, "left");
    for (const open of this.openSockets()) {
      if ("playerId" in open.attachment && open.attachment.playerId === playerId) open.socket.close(CLOSE_LEFT, "left");
    }
    if (this.record) this.broadcast(this.record);
    await this.pauseWhenEmpty();
  }

  private async decide(record: RoomRecord, socket: WebSocket, playerId: number, decision: Decision): Promise<void> {
    if (!record.match) return sendMessage(socket, { type: "error", error: "stale-decision" });
    const context = this.context(record.match.goal);
    const submitted = submit(record.match, playerId, decision, context);
    if (this.report(socket, submitted)) await this.apply(record, submitted);
    else if (isOverdue(record.match, context.now)) await this.apply(record, expire(record.match, context));
  }

  /** Bring a returning player up to date; a game that stood still goes on. */
  private async returnTo(record: RoomRecord, match: Match, socket: WebSocket, playerId: number): Promise<void> {
    const context = this.context(match.goal);
    const progress = comeBack(match, playerId, context);
    // If everybody still missing is absent, with this player's answer already in, the next step follows on its own.
    const shown = progress.stepped ? match : progress.match;
    sendMessage(socket, { type: "game", game: viewMatch(shown, context), ...ownProgress(match, playerId, this.historyOf(playerId)) });
    await this.applyChange(record, progress);
  }

  private async applyChange(record: RoomRecord, progress: Progress): Promise<void> {
    if (progress.match !== record.match) await this.apply(record, progress);
  }

  /** Store what happened and tell the players. */
  private async apply(record: RoomRecord, progress: Progress): Promise<void> {
    const { match, records, discarded, finishedTurn } = progress;
    if (finishedTurn) this.ctx.storage.kv.put(turnKey(finishedTurn.turn), finishedTurn.records);
    const next: RoomRecord = match.step === "over" ? endGame(record, match) : { ...record, match };
    this.save(next);
    const context = this.context(match.goal);
    if (!progress.stepped) {
      const { turn, step } = match;
      this.sendToPlayers(() => ({ type: "waiting", turn, step, ...attendanceOf(match, context) }));
      // The game stands still from now on, or goes on again.
      if (match.deadline !== record.match?.deadline) await this.schedule(next);
      return;
    }
    if (next.phase !== record.phase) this.broadcast(next);
    const game = viewMatch(match, context);
    this.sendToPlayers(() => ({ type: "step", game, records, discarded }));
    await this.schedule(next);
  }

  private historyOf(playerId: number): PlayerRecord["record"][] {
    return [...this.ctx.storage.kv.list<PlayerRecord[]>({ prefix: TURN_KEY_PREFIX })]
      .flatMap(([, records]) => records.filter((entry) => entry.playerId === playerId).map((entry) => entry.record));
  }

  private context(goal: GoalId): Context {
    const { CHOOSE_MS, ADJUST_MS, DISCARD_MS, DISPLAY_MS, IDLE_TURNS } = this.env;
    const network = gameNetwork(goal);
    return {
      now: Date.now(), network, lineGroups: gameLineGroups(network), connected: this.connected(),
      limits: { choose: CHOOSE_MS, adjust: ADJUST_MS, discard: DISCARD_MS, display: DISPLAY_MS, idleTurns: IDLE_TURNS },
    };
  }

  /** While somebody is here, wake up for the turn limit or for the end of the room. */
  private async schedule(record: RoomRecord): Promise<void> {
    await this.ctx.storage.setAlarm(Math.min(record.match?.deadline ?? Number.POSITIVE_INFINITY, this.endOf(record)));
  }

  /** To everybody with a seat; somebody who is just leaving has none any more. */
  private sendToPlayers(messageFor: (playerId: number) => ServerMessage, except?: WebSocket): void {
    const seated = new Set(this.record?.players.map(({ id }) => id));
    for (const { socket, attachment } of this.openSockets()) {
      if ("playerId" in attachment && seated.has(attachment.playerId) && socket !== except) sendMessage(socket, messageFor(attachment.playerId));
    }
  }

  /** Tell the player about a refused action; the connection stays open. */
  private report<T>(socket: WebSocket, result: Result<T>): result is { ok: true } & T {
    if (!result.ok) sendMessage(socket, { type: "error", error: result.error });
    return result.ok;
  }

  private commit(record: RoomRecord): void {
    this.save(record);
    this.broadcast(record);
  }

  private save(record: RoomRecord): void {
    this.ctx.storage.kv.put(RECORD_KEY, record);
    this.record = record;
  }

  private broadcast(record: RoomRecord, except?: WebSocket): void {
    const room = viewRoom(record, this.connected());
    this.sendToPlayers(() => ({ type: "room", room }), except);
  }

  private async drop(socket: WebSocket, error: RoomError): Promise<void> {
    dismiss(socket, error);
    await this.onGone(socket);
  }

  /** Runs for every closed socket, also for those this object closed itself. */
  private async onGone(socket: WebSocket): Promise<void> {
    const attachment = this.attachmentOf(socket);
    if (!this.record || !("playerId" in attachment)) return;
    // Forget the seat, so that a later close event does not announce it again.
    this.attach(socket, { waitingSince: 0 });
    // The player may already be back on another socket, or have left.
    if (this.connected().has(attachment.playerId)) return;
    if (this.record.players.some((player) => player.id === attachment.playerId)) this.broadcast(this.record);
    if (this.connected().size === 0) return this.pauseWhenEmpty();
    // Everybody else may have answered already.
    const { match } = this.record;
    if (match && match.step !== "over") await this.applyChange(this.record, settleAbsent(match, this.context(match.goal)));
  }

  /**
   * Once nobody is connected, stop the game and let the alarm delete the room. An alarm already
   * due in a fitting time stays: each change is a billed write, and somebody
   * could connect and disconnect all day.
   */
  private async pauseWhenEmpty(): Promise<void> {
    if (!this.record || this.connected().size > 0) return;
    const { match } = this.record;
    if (match && match.deadline !== null) this.save({ ...this.record, match: pause(match) });
    const now = Date.now();
    const latest = Math.min(now + this.env.ROOM_EMPTY_MS, this.endOf(this.record));
    const earliest = Math.min(now + this.env.ROOM_EMPTY_MS / 2, latest);
    const current = await this.ctx.storage.getAlarm();
    if (current === null || current < earliest || current > latest) await this.ctx.storage.setAlarm(latest);
  }

  private async destroy(leaver?: WebSocket): Promise<void> {
    // Also removes the alarm. Should it fail, the alarm remains and tries again.
    await this.ctx.storage.deleteAll();
    this.record = null;
    leaver?.close(CLOSE_LEFT, "left");
    for (const { socket } of this.openSockets()) dismiss(socket, "room-closed");
  }

  private isFlooding(socket: WebSocket): boolean {
    const now = Date.now();
    const window = this.received.get(socket);
    if (!window || now - window.since >= MESSAGE_WINDOW_MS) {
      this.received.set(socket, { count: 1, since: now });
      return false;
    }
    window.count += 1;
    return window.count > MAX_MESSAGES_PER_WINDOW;
  }

  /** Closing sockets stay listed until their close event, so filter them out. */
  private openSockets(): { socket: WebSocket; attachment: Attachment }[] {
    return this.ctx.getWebSockets()
      .filter((socket) => socket.readyState === WebSocket.OPEN)
      .map((socket) => ({ socket, attachment: this.attachmentOf(socket) }));
  }

  private connected(): Set<number> {
    return new Set(this.openSockets().flatMap(({ attachment }) => "playerId" in attachment ? [attachment.playerId] : []));
  }

  private attach(socket: WebSocket, attachment: Attachment): void {
    socket.serializeAttachment(attachment);
  }

  private attachmentOf(socket: WebSocket): Attachment {
    return socket.deserializeAttachment() as Attachment;
  }
}

function turnKey(turn: number): string {
  return `${TURN_KEY_PREFIX}${String(turn).padStart(TURN_KEY_DIGITS, "0")}`;
}
