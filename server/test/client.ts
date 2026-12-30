import { parseServerMessage, type RoomView, type ServerMessage } from "../../src/features/multiplayer/protocol";
import { SERVER_VERSIONS } from "../src/versions";

export const ORIGIN = "https://app.example";
const WAIT_MS = 5000;

let nextAddress = 1;
/** A fresh address per client, so that tests do not share rate limits. */
export function newAddress(): string {
  nextAddress += 1;
  return `198.51.${Math.floor(nextAddress / 250)}.${nextAddress % 250}`;
}

type NodeWebSocket = new (url: string, options: { headers: Record<string, string> }) => WebSocket;

/** A scripted player on a real WebSocket. */
export class Client {
  /** Everything received and not yet taken by `next`. */
  readonly inbox: ServerMessage[] = [];
  /** Everything received, as sent. */
  readonly transcript: string[] = [];
  /** As the app does it: the same for a connection and its successors only if a test says so. */
  tab = crypto.randomUUID();
  readonly closed: Promise<{ code: number; reason: string }>;
  private readonly socket: WebSocket;
  private wake: () => void = () => {};
  /** Receives raw text instead of the inbox when set. */
  onText: ((text: string) => void) | null = null;

  /** Without an address for a deployed server: Cloudflare sets that header itself and refuses it from others. */
  constructor(base: URL, code: string, address: string | null = newAddress(), origin = ORIGIN) {
    const url = new URL(`/rooms/${code}/ws`, base);
    url.protocol = base.protocol === "https:" ? "wss:" : "ws:";
    this.socket = new (WebSocket as unknown as NodeWebSocket)(url.href, {
      headers: { origin, ...(address === null ? {} : { "cf-connecting-ip": address }) },
    });
    this.socket.onmessage = (event) => {
      if (this.onText) return this.onText(String(event.data));
      const message = parseServerMessage(String(event.data));
      if (!message) throw new Error(`unreadable message: ${String(event.data)}`);
      this.transcript.push(String(event.data));
      this.inbox.push(message);
      this.wake();
    };
    this.closed = new Promise((resolve) => {
      this.socket.onclose = ({ code: closeCode, reason }) => resolve({ code: closeCode, reason });
    });
  }

  async opened(): Promise<this> {
    if (this.socket.readyState === WebSocket.CONNECTING) {
      await new Promise((resolve, reject) => {
        this.socket.onopen = resolve;
        this.socket.onerror = reject;
      });
    }
    return this;
  }

  sendRaw(data: string | Uint8Array<ArrayBuffer>): void {
    this.socket.send(data);
  }

  send(message: object): void {
    this.sendRaw(JSON.stringify(message));
  }

  close(): void {
    this.socket.close();
  }

  async next(): Promise<ServerMessage> {
    const deadline = Date.now() + WAIT_MS;
    while (this.inbox.length === 0) {
      const left = deadline - Date.now();
      if (left <= 0) throw new Error("no message arrived in time");
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, left);
        this.wake = () => { clearTimeout(timer); resolve(); };
      });
    }
    return this.inbox.shift()!;
  }

  async nextError(): Promise<string> {
    const message = await this.next();
    if (message.type !== "error") throw new Error(`expected an error, got ${JSON.stringify(message)}`);
    return message.error;
  }

  async nextRoom(): Promise<RoomView> {
    const message = await this.next();
    if (message.type !== "room") throw new Error(`expected a room, got ${JSON.stringify(message)}`);
    return message.room;
  }

  /** The next message of this type; earlier ones of other types are skipped. */
  async take<T extends ServerMessage["type"]>(type: T): Promise<Extract<ServerMessage, { type: T }>> {
    for (;;) {
      const message = await this.next();
      if (message.type === type) return message as Extract<ServerMessage, { type: T }>;
    }
  }

  /** Join or resume, and return the reply. */
  async enter(request: { type: "join"; name: string } | { type: "resume"; key: string }) {
    await this.opened();
    this.send({ ...request, tab: this.tab, versions: SERVER_VERSIONS });
    const message = await this.next();
    if (message.type !== "joined") throw new Error(`expected a seat, got ${JSON.stringify(message)}`);
    return message;
  }
}
