import { readFileSync } from "node:fs";
import type { Page, WebSocketRoute } from "@playwright/test";
import type { GoalId } from "../../../src/features/editions/types";
import type { RailwayNetwork } from "../../../src/features/game/engine";
import { createPresentationResolver } from "../../../src/features/game/presentationResolver";
import {
  CLOSE_LEFT, CLOSE_REFUSED, PING, PONG, type ClientMessage, type EntryMessage, type RoomError, type ServerMessage, type Versions,
} from "../../../src/features/multiplayer/protocol";
import { FIRST_RACE_GOAL_ID } from "../../../src/features/multiplayer/raceGoals";
import type { UiPresentation } from "../../../src/types/data";
import type { ItemKind, ItemTurnRecord } from "../../../src/types/network";
import {
  attendanceOf, comeBack, createMatch, expire, finish, giveUp, ownProgress, settleAbsent, submit, viewMatch, type Context, type Match, type Progress,
} from "../../../server/src/match";
import { chooseGoal, createRoom, endGame, joinRoom, leaveRoom, resumeSeat, returnToLobby, startGame, viewRoom, type RoomRecord } from "../../../server/src/roomState";
import { E2E_ROOM_SERVER_URL } from "./roomServerUrl";

export const ROOM_CODE = "K7M4QX";
const ANY_VERSIONS: Versions = { protocol: 0, ruleset: "", dataVersion: "" };
/** As on the server: which services are one line. The fixture data is a part of it. */
const UI_PRESENTATION = (JSON.parse(readFileSync("public/data/manifest.json", "utf8")) as { uiPresentation: UiPresentation }).uiPresentation;
const MATCH_SEED = "e2e-room";
const MAX_STEPS = 5000;

interface TestRoomOptions {
  /** For every goal but the first, which `network` is for. */
  networkFor?: (goal: GoalId) => RailwayNetwork;
  startAtLastTurn?: boolean;
  seed?: string;
  /** After how many turns without an answer the game stops waiting for a player; never by default. */
  idleTurns?: number;
  /** With `startAtLastTurn`: how the game ends for the first player. In a tie the second one does exactly the same. */
  firstPlayer?: "wins" | "comes-last" | "ties";
}

type Reply = (message: ServerMessage) => void;

/**
 * One room inside the test, with the server's own rules (`server/src`) behind
 * faked connections. Pages reach it once `serve` has run for them; `addPlayer`
 * seats people without a page, who only answer when a test says so. Time limits
 * pass only through `timeLimitPasses`.
 */
export class TestRoom {
  /** The server refuses every request and connection with this. */
  outage: RoomError | "unreachable" | null = null;
  private record: RoomRecord = createRoom(ROOM_CODE, 0, ANY_VERSIONS);
  private readonly lines = new Map<number, { send: Reply; close: (code: number, reason: string) => void }>();
  private readonly log: { playerId: number; record: ItemTurnRecord }[] = [];

  private readonly lineGroups: Context["lineGroups"];

  constructor(private readonly network: RailwayNetwork, private readonly options: TestRoomOptions = {}) {
    this.lineGroups = createPresentationResolver(network, UI_PRESENTATION);
  }

  get playerNames(): string[] {
    return this.record.players.map(({ name }) => name);
  }

  async serve(page: Page): Promise<void> {
    await page.route(`${E2E_ROOM_SERVER_URL}/rooms`, (route) => {
      if (this.outage === "unreachable") return route.abort("connectionrefused");
      const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "content-type" };
      return this.outage ? route.fulfill({ status: 503, headers, json: { error: this.outage } })
        : route.fulfill({ status: 201, headers, json: { code: ROOM_CODE } });
    });
    await page.routeWebSocket(`${E2E_ROOM_SERVER_URL.replace("https", "wss")}/rooms/*/ws`, (socket) => this.connect(socket));
  }

  addPlayer(name: string): number {
    const joined = joinRoom(this.record, name, `key-${name}`, this.connected);
    if (!joined.ok) throw new Error(joined.error);
    this.record = joined.record;
    this.lines.set(joined.player.id, { send: () => {}, close: () => {} });
    this.broadcast();
    return joined.player.id;
  }

  /** The player's connection breaks; the seat stays. */
  disconnect(playerId: number): void {
    this.lines.delete(playerId);
    this.broadcast();
    if (this.record.phase === "playing") this.applyChange(settleAbsent(this.match, this.context));
  }

  reconnect(playerId: number): void {
    this.lines.set(playerId, { send: () => {}, close: () => {} });
    this.broadcast();
    if (this.record.phase === "playing") this.applyChange(comeBack(this.match, playerId, this.context));
  }

  /** Every line breaks, and none can be made until `outage` is null again. */
  breakLines(): void {
    this.outage = "unreachable";
    for (const { close } of [...this.lines.values()]) close(1011, "");
  }

  removePlayer(playerId: number): void {
    const playing = this.record.phase === "playing";
    this.record = leaveRoom(this.record, playerId);
    this.lines.delete(playerId);
    if (playing) this.apply(giveUp(this.match, playerId, this.context));
    this.broadcast();
  }

  /** The player goes from the result back to the lobby. */
  returnPlayer(playerId: number): void {
    const returned = returnToLobby(this.record, playerId, 0);
    if (!returned.ok) throw new Error(returned.error);
    this.record = returned.record;
    this.broadcast();
  }

  /** Another player, who has to be the host, chooses the goal. */
  chooseGoalAs(playerId: number, goal: GoalId): void {
    this.act(playerId, { type: "goal", goal }, this.lines.get(playerId)!);
  }

  /** Another player presses the start button. */
  startAs(playerId: number): void {
    this.act(playerId, { type: "start" }, this.lines.get(playerId)!);
  }

  /** What the next game is played for. */
  get goal(): GoalId {
    return this.record.goal;
  }

  /** The final result; null until the game is over. */
  get ranking(): Match["ranking"] {
    return this.match.ranking;
  }

  /** Whoever has not answered gets the default answer. */
  timeLimitPasses(): void {
    this.apply(expire(this.match, this.context));
  }

  /** Whom the game waits for. */
  get waiting(): readonly number[] {
    return this.match.waiting;
  }

  get step(): Match["step"] {
    return this.match.step;
  }

  get turn(): number {
    return this.match.turn;
  }

  holds(playerId: number, kind: ItemKind): boolean {
    return this.match.players.find(({ id }) => id === playerId)!.state.inventory.some((item) => item.kind === kind);
  }

  /** Time limits pass until the game stands as asked. */
  playUntil(reached: () => boolean): void {
    for (let step = 0; step < MAX_STEPS && !reached(); step += 1) this.timeLimitPasses();
    if (!reached()) throw new Error("the game never stood like that");
  }

  private get match(): Match {
    if (!this.record.match) throw new Error("the game has not started");
    return this.record.match;
  }

  private get connected(): Set<number> {
    return new Set(this.lines.keys());
  }

  private get context(): Context {
    const goal = this.record.match?.goal ?? this.record.goal;
    const network = goal === FIRST_RACE_GOAL_ID ? this.network : this.options.networkFor!(goal);
    return { now: 0, limits: { choose: 20_000, adjust: 10_000, discard: 10_000, display: 0, idleTurns: this.options.idleTurns ?? Number.POSITIVE_INFINITY }, network, lineGroups: this.lineGroups, connected: this.connected };
  }

  private connect(socket: WebSocketRoute): void {
    const send: Reply = (message) => socket.send(JSON.stringify(message));
    const close = (code: number, reason: string): void => void socket.close({ code, reason });
    let playerId: number | null = null;
    if (this.outage) return close(this.outage === "unreachable" ? 1011 : CLOSE_REFUSED, this.outage);
    if (!socket.url().includes(`/${ROOM_CODE}/`)) return close(CLOSE_REFUSED, "room-not-found");
    socket.onMessage((data) => {
      if (data === PING) return socket.send(PONG);
      const message = JSON.parse(String(data)) as ClientMessage;
      if (message.type === "farewell") {
        const seated = resumeSeat(this.record, message.key);
        if (!seated.ok) return close(CLOSE_REFUSED, seated.error);
        this.removePlayer(seated.player.id);
        close(CLOSE_LEFT, "left");
      } else if (message.type === "join" || message.type === "resume") {
        const entered = message.type === "join" ? joinRoom(this.record, message.name, crypto.randomUUID(), this.connected)
          : resumeSeat(this.record, message.key);
        if (!entered.ok) return close(CLOSE_REFUSED, entered.error);
        if ("record" in entered) this.record = entered.record as RoomRecord;
        playerId = entered.player.id;
        this.lines.get(playerId)?.close(CLOSE_REFUSED, "replaced");
        this.lines.set(playerId, { send, close });
        send({ type: "joined", playerId, key: entered.player.key, room: viewRoom(this.record, this.connected) });
        this.broadcast(playerId);
        if (this.record.match && (this.record.phase === "playing" || entered.player.atResult)) {
          this.sendGame(playerId);
          this.applyChange(comeBack(this.match, playerId, this.context));
        }
      } else if (playerId !== null) this.act(playerId, message, { send, close });
    });
    socket.onClose(() => {
      if (playerId !== null && this.lines.get(playerId)?.send === send) this.disconnect(playerId);
    });
  }

  private act(playerId: number, message: Exclude<ClientMessage, { type: EntryMessage["type"] }>, line: { send: Reply; close: (code: number, reason: string) => void }): void {
    if (message.type === "goal") {
      this.record = chooseGoal(this.record, playerId, message.goal, this.connected);
      this.broadcast();
    } else if (message.type === "start") {
      const started = startGame(this.record, playerId, this.connected);
      if (!started.ok) return line.send({ type: "error", error: started.error });
      const match = createMatch(started.record.players, started.record.goal, this.options.seed ?? MATCH_SEED, this.context);
      this.log.length = 0;
      this.record = { ...started.record, match: this.options.startAtLastTurn ? this.playToLastTurn(match) : match };
      for (const [id, { close }] of [...this.lines]) {
        if (this.record.players.some((player) => player.id === id)) continue;
        this.lines.delete(id);
        close(CLOSE_REFUSED, "already-started");
      }
      this.broadcast();
      for (const id of this.lines.keys()) this.sendGame(id);
    } else if (message.type === "again") this.returnPlayer(playerId);
    else if (message.type === "leave") {
      this.removePlayer(playerId);
      line.close(CLOSE_LEFT, "left");
    } else if (message.type === "back") this.applyChange(comeBack(this.match, playerId, this.context));
    else if (message.type === "finish") {
      const finished = finish(this.match, playerId, this.context);
      if (finished.ok) this.apply(finished);
      else line.send({ type: "error", error: finished.error });
    } else {
      const progress = submit(this.match, playerId, message, this.context);
      if (progress.ok) this.apply(progress);
      else line.send({ type: "error", error: progress.error });
    }
  }

  /** The state in which the next turn ends the game. */
  private playToLastTurn(start: Match): Match {
    let match = start;
    let lastChoice = { match, logged: 0 };
    for (let step = 0; step < MAX_STEPS; step += 1) {
      const progress = expire(match, this.context);
      this.keep(progress);
      if (progress.match.step === "over") {
        this.log.length = lastChoice.logged;
        return this.recast(lastChoice.match, progress.match.ranking!.map(({ playerId }) => playerId));
      }
      match = progress.match;
      if (match.step === "choose") lastChoice = { match, logged: this.log.length };
    }
    throw new Error("the game did not end");
  }

  /** Swap what the players have done so far, so that the first one ends as asked. */
  private recast(match: Match, finalOrder: readonly number[]): Match {
    const { firstPlayer } = this.options;
    if (!firstPlayer) return match;
    const [first, ...others] = match.players.map(({ id }) => id);
    const model = firstPlayer === "comes-last" ? finalOrder.at(-1)! : finalOrder[0]!;
    const rest = finalOrder.filter((id) => id !== model);
    const roles = new Map([[first!, model], ...others.map((id, index) => [id, firstPlayer === "ties" && index === 0 ? model : rest[index]!] as const)]);
    const log = this.log.splice(0);
    for (const [playerId, role] of roles) this.log.push(...log.filter((entry) => entry.playerId === role).map(({ record }) => ({ playerId, record })));
    return { ...match, players: match.players.map(({ id, name }) => ({ ...match.players.find((player) => player.id === roles.get(id))!, id, name })) };
  }

  private keep({ finishedTurn }: Progress): void {
    this.log.push(...finishedTurn?.records ?? []);
  }

  private applyChange(progress: Progress): void {
    if (progress.match !== this.match) this.apply(progress);
  }

  private apply(progress: Progress): void {
    const { match, stepped, records, discarded } = progress;
    this.keep(progress);
    this.record = match.step === "over" ? endGame(this.record, match) : { ...this.record, match };
    const { turn, step } = match;
    if (match.step === "over") this.broadcast();
    for (const { send } of this.lines.values()) {
      send(stepped ? { type: "step", game: viewMatch(match, this.context), records, discarded } : { type: "waiting", turn, step, ...attendanceOf(match, this.context) });
    }
  }

  private sendGame(playerId: number): void {
    const history = this.log.filter((entry) => entry.playerId === playerId).map(({ record }) => record);
    this.lines.get(playerId)?.send({ type: "game", game: viewMatch(this.match, this.context), ...ownProgress(this.match, playerId, history) });
  }

  private broadcast(except?: number): void {
    const room = viewRoom(this.record, this.connected);
    for (const [id, { send }] of this.lines) if (id !== except) send({ type: "room", room });
  }
}
