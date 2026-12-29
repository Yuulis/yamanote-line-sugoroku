import { DurableObject } from "cloudflare:workers";
import {
  CLOSE_LEFT, parseClientMessage, type ClientMessage, type RoomError,
} from "../../src/features/multiplayer/protocol";
import type { Env } from "./env";
import { dismiss, refuseSocket, sendMessage } from "./refuse";
import {
  createRoom, joinRoom, leaveRoom, readRoom, resumeSeat, startGame, viewRoom,
  type Player, type Result, type RoomRecord,
} from "./roomState";
import { SERVER_VERSIONS } from "./versions";

const RECORD_KEY = "room";
/** Sockets that have not joined yet; the oldest gives way to a new one. */
const MAX_WAITING_SOCKETS = 8;
const MESSAGE_WINDOW_MS = 10_000;
const MAX_MESSAGES_PER_WINDOW = 20;

/** Kept with the socket, so it survives hibernation. */
type Attachment = { playerId: number } | { waitingSince: number };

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
      else this.enter(record, socket, message);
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
    if (record && this.connected().size > 0) await this.ctx.storage.setAlarm(this.endOf(record));
    else await this.destroy();
  }

  private endOf(record: RoomRecord): number {
    return record.createdAt + this.env.ROOM_MAX_AGE_MS;
  }

  /** The room, unless its time is over: an alarm can run late. */
  private liveRecord(): RoomRecord | null {
    return this.record && Date.now() < this.endOf(this.record) ? this.record : null;
  }

  /** The first message of a socket: take a seat or return to one. */
  private enter(record: RoomRecord, socket: WebSocket, message: ClientMessage): void {
    if (message.type === "join") {
      const joined = joinRoom(record, message.name, crypto.randomUUID(), this.connected());
      if (!joined.ok) {
        // The name can be corrected on the same connection.
        if (joined.error === "invalid-name") sendMessage(socket, { type: "error", error: joined.error });
        else dismiss(socket, joined.error);
        return;
      }
      this.save(joined.record);
      this.seat(joined.record, socket, joined.player);
    } else if (message.type === "resume") {
      const resumed = resumeSeat(record, message.key);
      if (!resumed.ok) return dismiss(socket, resumed.error);
      for (const open of this.openSockets()) {
        if ("playerId" in open.attachment && open.attachment.playerId === resumed.player.id) dismiss(open.socket, "replaced");
      }
      this.seat(record, socket, resumed.player);
    } else dismiss(socket, "bad-message");
  }

  private seat(record: RoomRecord, socket: WebSocket, player: Player): void {
    this.attach(socket, { playerId: player.id });
    sendMessage(socket, { type: "joined", playerId: player.id, key: player.key, room: viewRoom(record, this.connected()) });
    this.broadcast(record, socket);
  }

  /** A message from a seated player. */
  private async act(record: RoomRecord, socket: WebSocket, playerId: number, message: ClientMessage): Promise<void> {
    if (message.type === "start") {
      const started = startGame(record, playerId, this.connected());
      if (this.report(socket, started)) return this.commit(started.record);
    } else if (message.type === "leave") {
      const left = leaveRoom(record, playerId);
      if (!this.report(socket, left)) return;
      // Say goodbye only after the seat is gone from storage, which can fail.
      if (left.record.players.length === 0) return this.destroy(socket);
      this.save(left.record);
      socket.close(CLOSE_LEFT, "left");
      this.broadcast(left.record);
      await this.expireWhenEmpty();
    } else await this.drop(socket, "bad-message");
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
    for (const { socket, attachment } of this.openSockets()) {
      if ("playerId" in attachment && socket !== except) sendMessage(socket, { type: "room", room });
    }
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
    await this.expireWhenEmpty();
  }

  /**
   * Once nobody is connected, let the alarm delete the room. An alarm already
   * due in a fitting time stays: each change is a billed write, and somebody
   * could connect and disconnect all day.
   */
  private async expireWhenEmpty(): Promise<void> {
    if (!this.record || this.connected().size > 0) return;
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
