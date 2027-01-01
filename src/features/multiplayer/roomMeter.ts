/** What analytics learns about playing together: counts and ranges, never a name or a room code. No React here. */
import type { trackEvent } from "../analytics/analytics";
import { countRange } from "../analytics/gameAnalytics";
import type { Decision, GameView } from "./gameProtocol";
import type { RoomView, ServerMessage } from "./protocol";
import type { RoomFailure } from "./roomServer";

/** How a player tried to get in: a room of their own, a code typed in, or an invitation. */
export type WayIn = "create" | "code" | "link";

const TURN_RANGE_SIZE = 10;
const MINUTE_RANGE_SIZE = 5;
const MINUTE_MS = 60_000;

/** Of the player whose device reports the game; the server tells nobody how often the others ran out of time. */
function tally(count: number): "0" | "1-2" | "3-5" | "6+" {
  if (count === 0) return "0";
  if (count <= 2) return "1-2";
  return count <= 5 ? "3-5" : "6+";
}

interface Race {
  readonly startedAt: number;
  /** On this device's clock; null when this page came into a running game and knows only a part of it. */
  readonly since: number | null;
  view: GameView;
  /** The last answer given; it may belong to an earlier step. */
  answer: Pick<Decision, "turn" | "type"> | null;
  timeouts: number;
  reconnects: number;
}

/**
 * Follows one room at a time from the messages of the server. Everybody
 * reports their own way in and leaving a running game; only the host reports
 * a game, which would otherwise count once per player.
 */
export class RoomMeter {
  private way: WayIn | null = null;
  /** Entered on this page, so that a reload does not report the same lobby again. */
  private entered = false;
  private room: RoomView | null = null;
  private playerId: number | null = null;
  /** The most people who were in the room at once before its first game. */
  private most = 0;
  /** Seen waiting in the lobby since the last game: only then is the start of the next one seen. */
  private waited = false;
  private played = false;
  private race: Race | null = null;

  constructor(private readonly track: typeof trackEvent, private readonly now: () => number = Date.now) {}

  /** `way` is null for a return to a seat. */
  entering(way: WayIn | null): void {
    this.reset();
    this.way = way;
  }

  received(message: ServerMessage): void {
    switch (message.type) {
      case "joined": return this.joined(message.playerId, message.room);
      case "room": return this.noteRoom(message.room);
      case "error":
        if (message.error === "illegal-decision" && this.race) this.race.answer = null;
        return;
      case "game": return this.noteGame(message.game);
      case "step": return this.noteStep(message.game);
      case "waiting": {
        const { race } = this;
        if (!race || race.view.turn !== message.turn || race.view.step !== message.step) return;
        const { waiting, idle, gone } = message;
        race.view = { ...race.view, waiting, idle, gone };
      }
    }
  }

  /** An own answer is on its way. */
  answered(answer: Decision): void {
    if (this.race) this.race.answer = answer;
  }

  /** The attempt or the room is over, and not by the player's wish. */
  ended(failure: RoomFailure): void {
    if (this.way) this.track("room_join", { way: this.way, join_result: failure });
    // Another tab goes on with the seat.
    else if (failure !== "replaced") this.reportUnusedRoom();
    this.reset();
  }

  /** The player leaves on purpose. */
  left(): void {
    const { race } = this;
    if (race && race.view.step !== "over") {
      this.track("race_leave", { players: String(race.view.players.length), goal: race.view.goal, turns_range: countRange(race.view.turn, TURN_RANGE_SIZE) });
    } else this.reportUnusedRoom();
    this.reset();
  }

  private reset(): void {
    this.way = null;
    this.entered = false;
    this.room = null;
    this.playerId = null;
    this.most = 0;
    this.waited = false;
    this.played = false;
    this.race = null;
  }

  private joined(playerId: number, room: RoomView): void {
    if (this.way) {
      this.track("room_join", { way: this.way, join_result: "success" });
      this.way = null;
      this.entered = true;
    } else if (this.room && this.race) this.race.reconnects += 1;
    this.playerId = playerId;
    this.noteRoom(room);
  }

  private noteRoom(room: RoomView): void {
    this.room = room;
    if (room.phase === "over") this.played = true;
    if (room.phase !== "lobby") return;
    if (room.players.some(({ id, atResult }) => id === this.playerId && !atResult)) this.waited = true;
    this.most = Math.max(this.most, room.players.filter(({ connected }) => connected).length);
  }

  private noteGame(view: GameView): void {
    const { race } = this;
    if (race?.startedAt === view.startedAt) {
      // After a broken line. An end that was missed has been reported by whoever was the host by then.
      race.view = view;
      return;
    }
    const seen = this.waited;
    this.waited = false;
    this.race = { startedAt: view.startedAt, since: seen ? this.now() : null, view, answer: null, timeouts: 0, reconnects: 0 };
    if (seen && this.isHost()) {
      this.track("race_start", { players: String(view.players.length), goal: view.goal, rematch: this.played ? "yes" : "no" });
    }
    this.played = true;
  }

  private noteStep(view: GameView): void {
    const { race, playerId } = this;
    if (!race || playerId === null) return;
    const before = race.view;
    const over = view.step === "over";
    const cleared = view.ranking?.some((player) => player.cleared) ?? false;
    const answered = race.answer?.turn === before.turn && race.answer.type === before.step;
    const waitedFor = !answered && before.waiting.includes(playerId) && !before.idle.includes(playerId);
    // The only one left may stop the game in the middle of a step; that is no time-out.
    if (waitedFor && (!over || cleared)) race.timeouts += 1;
    race.view = view;
    if (!over || before.step === "over" || !this.isHost()) return;
    this.track("race_end", {
      players: String(view.players.length), goal: view.goal,
      end: !cleared ? "stopped" : view.gone.length === view.players.length - 1 ? "cleared_alone" : "cleared",
      turns_range: countRange(view.turn, TURN_RANGE_SIZE),
      ...(race.since !== null && {
        minutes_range: countRange(Math.floor((this.now() - race.since) / MINUTE_MS), MINUTE_RANGE_SIZE),
        timeouts: tally(race.timeouts), reconnects: tally(race.reconnects),
      }),
    });
  }

  private isHost(): boolean {
    return this.room !== null && this.room.hostId === this.playerId;
  }

  /** The last one to give up a room in which no game ever started. */
  private reportUnusedRoom(): void {
    const { room, playerId } = this;
    if (!room || !this.entered || this.played || room.players.some(({ id, connected }) => id !== playerId && connected)) return;
    this.track("room_abandon", { players: String(this.most) });
  }
}
