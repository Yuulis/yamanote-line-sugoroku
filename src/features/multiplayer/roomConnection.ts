/** One player's connection to a room: entering, noticing a dead line, and coming back. No React here. */
import {
  CLOSE_LEFT, CLOSE_REFUSED, parseServerMessage, PING, PONG, ROOM_ERRORS,
  type ClientMessage, type EntryMessage, type RoomError, type ServerMessage, type Versions,
} from "./protocol";
import { roomSocketUrl, type RoomFailure } from "./roomServer";

/** `reconnecting` includes the time between two attempts. */
export type ConnectionStatus = "connecting" | "online" | "reconnecting";

export interface RoomConnectionOptions {
  readonly serverUrl: string;
  readonly code: string;
  readonly versions: Versions;
  /** A new player by name, or a returning one by the key of their seat. */
  readonly entry: { readonly name: string } | { readonly key: string };
  /** Differs between two connections that could sit on the same seat. */
  readonly tab: string;
  readonly onStatus: (status: ConnectionStatus) => void;
  readonly onMessage: (message: ServerMessage) => void;
  /** The connection is over for good and nothing more will be reported. */
  readonly onEnd: (reason: RoomFailure | "left") => void;
}

const RETRY_DELAYS_MS = [500, 1000, 2000, 4000, 8000, 15_000] as const;
/** The server counts connections per minute; trying within it would only prolong the refusals. */
const LIMITED_DELAY_MS = 60_000;
const OPEN_TIMEOUT_MS = 10_000;
const PING_INTERVAL_MS = 20_000;
const PONG_TIMEOUT_MS = 8000;
const LEAVE_TIMEOUT_MS = 3000;
/** How long to go on trying to give the seat back when the server cannot be reached. */
const FAREWELL_MS = 10 * 60_000;

export class RoomConnection {
  private socket: WebSocket | null = null;
  private key: string | null;
  private online = false;
  private ended = false;
  private leaving = false;
  /** Failed attempts since the line last proved to be stable. */
  private failures = 0;
  /** The server asked for a pause, so not even a device waking up may cut the wait short. */
  private limited = false;
  private retryTimer: ReturnType<typeof setTimeout> | undefined;
  /** Guards whatever the socket has to do next: open, answer a ping, or say goodbye. */
  private watchdog: ReturnType<typeof setTimeout> | undefined;
  private pingTimer: ReturnType<typeof setTimeout> | undefined;
  private farewellTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(private readonly options: RoomConnectionOptions) {
    this.key = "key" in options.entry ? options.entry.key : null;
    options.onStatus("connecting");
    this.open();
  }

  /** False when offline: the state sent after reconnecting tells what is still to be answered. */
  send(message: ClientMessage): boolean {
    if (!this.online || this.socket?.readyState !== WebSocket.OPEN) return false;
    this.socket.send(JSON.stringify(message));
    return true;
  }

  /**
   * Give up the seat. From now on only the end is reported. While the server cannot be told, this goes on
   * trying, so that the others learn that the player has gone; `ownsSeat` is false when another tab sits
   * on the seat by now, which must keep it.
   */
  leave(ownsSeat = true): void {
    if (this.ended || this.leaving) return;
    const goodbye = this.sayGoodbye();
    if (!goodbye && (this.key === null || !ownsSeat)) return this.end("left");
    this.leaving = true;
    this.farewellTimer = setTimeout(() => this.end("left"), FAREWELL_MS);
  }

  /** The device woke up or is back online: do not wait for the timers to notice. */
  check(): void {
    if (this.ended || this.leaving || this.limited) return;
    if (this.socket === null) {
      clearTimeout(this.retryTimer);
      this.open();
    } else if (this.online) this.ping();
  }

  /** Drop the line without giving up the seat. Nothing is reported afterwards. */
  dispose(): void {
    this.ended = true;
    this.abandon();
    clearTimeout(this.retryTimer);
    clearTimeout(this.farewellTimer);
  }

  /** False when offline. The server answers by closing the line. */
  private sayGoodbye(): boolean {
    if (!this.send({ type: "leave" })) return false;
    clearTimeout(this.pingTimer);
    this.watch(LEAVE_TIMEOUT_MS, () => this.lost());
    return true;
  }

  private open(): void {
    this.limited = false;
    let socket: WebSocket;
    try {
      socket = new WebSocket(roomSocketUrl(this.options.serverUrl, this.options.code));
    } catch {
      return this.end("unreachable");
    }
    this.socket = socket;
    const isCurrent = () => this.socket === socket && !this.ended;
    this.watch(OPEN_TIMEOUT_MS, () => this.lost());
    socket.onopen = () => {
      if (!isCurrent()) return;
      const { entry, versions, tab } = this.options;
      // Returning first would show the player as back, and could set a waiting game going.
      const message: EntryMessage = this.key !== null ? { type: this.leaving ? "farewell" : "resume", versions, tab, key: this.key }
        : { type: "join", versions, tab, name: "name" in entry ? entry.name : "" };
      socket.send(JSON.stringify(message));
    };
    socket.onmessage = (event) => { if (isCurrent()) this.receive(String(event.data)); };
    socket.onclose = ({ code, reason }) => { if (isCurrent()) this.closed(code, reason); };
  }

  private receive(data: string): void {
    if (data === PONG) {
      if (this.leaving) return;
      this.failures = 0;
      return this.scheduleNextPing();
    }
    const message = parseServerMessage(data);
    // Versions were compared on entering, so this is an app older than the server.
    if (!message) return this.end("version-mismatch");
    if (message.type === "joined") {
      this.key = message.key;
      this.online = true;
      if (this.leaving) return void this.sayGoodbye();
      this.scheduleNextPing();
      this.options.onStatus("online");
    } else if (message.type === "error" && !this.online) {
      // A refusal closes the line right after; only a bad name leaves it open.
      if (message.error === "invalid-name") this.end("invalid-name");
      return;
    }
    if (!this.ended && !this.leaving) this.options.onMessage(message);
  }

  private closed(code: number, reason: string): void {
    if (code === CLOSE_LEFT) return this.end("left");
    if (code !== CLOSE_REFUSED) return this.lost();
    const error: RoomError = ROOM_ERRORS.find((known) => known === reason) ?? "unavailable";
    // Too many people behind one address: that passes, so keep the seat. A goodbye can wait for a busy server too.
    const passing = error === "too-many-requests" || (this.leaving && error === "unavailable");
    if (!passing || this.key === null) return this.end(error);
    this.limited = true;
    this.lost();
  }

  private ping(): void {
    clearTimeout(this.pingTimer);
    this.watch(PONG_TIMEOUT_MS, () => this.lost());
    this.socket?.send(PING);
  }

  private scheduleNextPing(): void {
    clearTimeout(this.watchdog);
    clearTimeout(this.pingTimer);
    this.pingTimer = setTimeout(() => this.ping(), PING_INTERVAL_MS);
  }

  /** The line is dead. Come back to the seat, if there is one. */
  private lost(): void {
    this.abandon();
    // Joining again could take a second seat, so the player decides.
    if (this.key === null) return this.end("unreachable");
    if (!this.leaving) this.options.onStatus("reconnecting");
    const step = RETRY_DELAYS_MS[Math.min(this.failures, RETRY_DELAYS_MS.length - 1)]!;
    this.failures += 1;
    // Spread out: everybody in the room usually loses the line together.
    const delay = this.limited ? LIMITED_DELAY_MS * (1 + Math.random() / 2) : step * (0.5 + Math.random() / 2);
    this.retryTimer = setTimeout(() => this.open(), delay);
  }

  private end(reason: RoomFailure | "left"): void {
    if (this.ended) return;
    this.dispose();
    this.options.onEnd(this.leaving ? "left" : reason);
  }

  private abandon(): void {
    const { socket } = this;
    this.socket = null;
    this.online = false;
    clearTimeout(this.watchdog);
    clearTimeout(this.pingTimer);
    socket?.close();
  }

  private watch(ms: number, onTimeout: () => void): void {
    clearTimeout(this.watchdog);
    this.watchdog = setTimeout(onTimeout, ms);
  }
}
