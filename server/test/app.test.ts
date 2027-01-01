/** The app's own connection and game code against a running server. */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { FIRST_RACE_GOAL_ID } from "../../src/features/multiplayer/raceGoals";
import type { ServerMessage } from "../../src/features/multiplayer/protocol";
import { RoomConnection } from "../../src/features/multiplayer/roomConnection";
import { createRoom } from "../../src/features/multiplayer/roomServer";
import { decisionFor, enterServerGame, reduceServerGame, type ServerGame } from "../../src/features/multiplayer/serverGame";
import { gameNetwork } from "../src/network";
import { SERVER_VERSIONS } from "../src/versions";
import { Client, newAddress, ORIGIN } from "./client";
import { createServer, faultsOf, hibernate, newRoom } from "./harness";

/** Short limits: after a few answered turns, they play the game to its end. */
const server = createServer({ CHOOSE_MS: 50, ADJUST_MS: 20, DISCARD_MS: 20, DISPLAY_MS: 0, IDLE_TURNS: 1000 });
const network = gameNetwork(FIRST_RACE_GOAL_ID);
const RealWebSocket = globalThis.WebSocket;
/** Answering without a pause for longer would exceed the messages a player may send. */
const ANSWERED_TURNS = 5;
const WAIT = { timeout: 20_000, interval: 5 };
let url: URL;
let sockets: WebSocket[];

beforeAll(async () => { ({ url } = await server.listen()); });
afterAll(async () => {
  expect(faultsOf(server)).toEqual([]);
  await server.close();
});
beforeEach(() => {
  sockets = [];
  const headers = { origin: ORIGIN, "cf-connecting-ip": newAddress() };
  // What a browser adds by itself.
  vi.stubGlobal("WebSocket", class extends (RealWebSocket as unknown as new (url: string, options: object) => WebSocket) {
    constructor(address: string) {
      super(address, { headers });
      sockets.push(this);
    }
  });
});
afterEach(() => vi.unstubAllGlobals());

class AppPlayer {
  game: ServerGame | null = null;
  ended: string | null = null;
  returns = 0;
  private playerId = 0;
  readonly connection: RoomConnection;

  constructor(code: string, name: string) {
    this.connection = new RoomConnection({
      serverUrl: url.href, code, versions: SERVER_VERSIONS, entry: { name }, tab: "app",
      onStatus: () => {}, onMessage: (message) => this.receive(message), onEnd: (reason) => { this.ended = reason; },
    });
  }

  private receive(message: ServerMessage): void {
    if (message.type === "joined") this.playerId = message.playerId;
    if (message.type !== "game" && message.type !== "step" && message.type !== "waiting") return;
    if (message.type === "game" && this.game) this.returns += 1;
    let game = this.game ? reduceServerGame(this.game, { type: "message", message }, network)
      : message.type === "game" ? enterServerGame(message, this.playerId, 1, network) : null;
    if (!game) return;
    game = reduceServerGame(game, { type: "show-next" }, network);
    if (game.session.animation) game = reduceServerGame(game, { type: "animation-finished", animation: game.session.animation }, network);
    this.game = game;
    if (game.view.turn > ANSWERED_TURNS) return;
    const decision = decisionFor(game, { type: "choose" }) ?? decisionFor(game, { type: "adjust", decision: null });
    if (decision && this.connection.send(decision)) this.game = reduceServerGame(game, { type: "sent", decision }, network);
  }
}

describe("the app on a running server", () => {
  it("creates a room, and hears why it cannot", async () => {
    const request: typeof fetch = (address, init) => fetch(address, { ...init, headers: { ...init?.headers, origin: ORIGIN, "cf-connecting-ip": newAddress() } });
    expect(await createRoom(url.href, SERVER_VERSIONS, request)).toEqual({ ok: true, code: expect.stringMatching(/^\w{6}$/) });
    expect(await createRoom(url.href, { ...SERVER_VERSIONS, dataVersion: "old" }, request)).toEqual({ ok: false, error: "version-mismatch" });
  });

  it("plays to the end although a line breaks on the way", async () => {
    const code = await newRoom(url);
    const host = new AppPlayer(code, "A");
    await vi.waitFor(() => expect(host.connection.send({ type: "start" })).toBe(true), WAIT);
    const guest = new AppPlayer(code, "B");
    await vi.waitFor(() => {
      host.connection.send({ type: "start" });
      expect(host.game).not.toBeNull();
    }, { timeout: 5000, interval: 200 });
    await vi.waitFor(() => expect(guest.game!.view.turn).toBeGreaterThan(3), WAIT);
    sockets[1]!.close();
    await vi.waitFor(() => expect([host.game!.view.step, guest.game!.view.step, guest.returns]).toEqual(["over", "over", 1]), { timeout: 40_000, interval: 20 });
    expect(guest.game!.view.ranking).toEqual(host.game!.view.ranking);
    for (const player of [host, guest]) {
      const { session, view, playerId } = player.game!;
      expect(session.game.movementHistory.map(({ turn }) => turn)).toEqual(Array.from({ length: view.turn }, (_, index) => index + 1));
      expect(session.game.currentStationId).toBe(view.players.find(({ id }) => id === playerId)!.stationId);
      expect(session.game.status === "completed").toBe(view.ranking!.find((entry) => entry.playerId === playerId)!.cleared);
      player.connection.leave();
    }
    await vi.waitFor(() => expect([host.ended, guest.ended]).toEqual(["left", "left"]), WAIT);
  }, 60_000);

  it("answers a ping while the room sleeps", async () => {
    vi.unstubAllGlobals();
    const code = await newRoom(url);
    const client = await new Client(url, code).opened();
    const answers: string[] = [];
    client.onText = (text) => { answers.push(text); };
    await hibernate(server, code);
    client.sendRaw("ping");
    await vi.waitFor(() => expect(answers).toEqual(["pong"]), WAIT);
    client.close();
  });
});
