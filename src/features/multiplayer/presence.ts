/** Who in a race is there to play, and what to tell when that changes. Pure. */
import type { NoticeToastInput } from "../game/toastQueue";
import type { Attendance } from "./gameProtocol";
import type { PlayerView } from "./protocol";

/** `idle`: connected, but the game no longer waits for them. `gone`: left for good. */
export type Presence = "here" | "idle" | "away" | "gone";

/** Somebody in the game, who may have left the room since. */
export interface Racer {
  readonly id: number;
  readonly name: string;
  readonly presence: Presence;
}

export function presenceOf(id: number, { idle, gone }: Pick<Attendance, "idle" | "gone">, players: readonly PlayerView[]): Presence {
  if (gone.includes(id)) return "gone";
  if (!players.find((player) => player.id === id)?.connected) return "away";
  return idle.includes(id) ? "idle" : "here";
}

export interface PresenceNews {
  readonly playerId: number;
  /** Differs for every piece of news of a page. */
  readonly key: string;
  readonly text: string;
  /** Only read out: on screen the board says it. */
  readonly detail?: string;
}

const NEWS: Record<Presence, { readonly says: string; readonly detail?: string }> = {
  here: { says: "が戻りました" },
  away: { says: "の接続が切れました", detail: "戻るまで、自動で進めます" },
  idle: { says: "を自動で進めます", detail: "操作がないので、待たずに進みます" },
  gone: { says: "が抜けました", detail: "駒は、いまの駅で止まります" },
};

export function presenceNews(before: readonly Racer[], now: readonly Racer[], ownId: number): Omit<PresenceNews, "key">[] {
  return now.flatMap(({ id, name, presence }) => {
    const earlier = before.find((racer) => racer.id === id);
    if (id === ownId || !earlier || earlier.presence === presence) return [];
    const { says, detail } = NEWS[presence];
    return [{ playerId: id, text: `${name}さん${says}`, ...(detail && { detail }) }];
  });
}

export function presenceToasts(news: readonly PresenceNews[], sessionId: number): NoticeToastInput[] {
  return news.map(({ key, playerId, text }) => ({
    kind: "notice", key: `${sessionId}:presence:${key}`, sessionId, turn: null, eventIndex: null, text, topic: `presence:${playerId}`, tone: "neutral", sticky: false,
  }));
}

/** Everybody else has left: nobody is there to race against any more. */
export function isAlone(racers: readonly Racer[], ownId: number): boolean {
  return racers.length > 1 && racers.every(({ id, presence }) => id === ownId ? presence !== "gone" : presence === "gone");
}
