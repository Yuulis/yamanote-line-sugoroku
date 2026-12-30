/** What the race board says about a game. Pure. */
import type { ToastInput } from "../game/toastQueue";
import type { GameView } from "./gameProtocol";
import type { Board } from "./pieces";
import type { PlayerView } from "./protocol";
import { rankPlayers } from "./ranking";

/** Somebody in the game, who may have left the room since. */
export type Racer = Pick<PlayerView, "id" | "name" | "connected">;

export interface Standing {
  readonly playerId: number;
  /** Place in the room, which picks the sign. */
  readonly index: number;
  readonly name: string;
  readonly connected: boolean;
  readonly rank: number;
  readonly coveredSections: number;
  readonly transfers: number;
  readonly stationId: string;
  readonly serviceId: string;
}

/** Best first; those with the same rank keep the order of the room. */
export function standingsOf(board: Board, players: readonly Racer[], ranking: GameView["ranking"]): Standing[] {
  const ranks = ranking ?? rankPlayers(board.players.map(({ id, coveredSections, transfers }) => ({ playerId: id, cleared: false, coveredSections, transfers })));
  return ranks.flatMap(({ playerId, rank, coveredSections, transfers }): Standing[] => {
    const index = players.findIndex(({ id }) => id === playerId);
    const place = board.players.find(({ id }) => id === playerId);
    if (index < 0 || !place) return [];
    const { name, connected } = players[index]!;
    return [{ playerId, index, name, connected, rank, coveredSections, transfers, stationId: place.stationId, serviceId: place.serviceId }];
  });
}

const TIMEOUT_TEXT = {
  choose: "時間切れ：券を使わずに振る", adjust: "時間切れ：出目を変えない", discard: "時間切れ：新しい券を捨てる", over: "",
} as const;

export function timeoutText(step: GameView["step"]): string {
  return TIMEOUT_TEXT[step];
}

/** Whom the game waits for once the own answer is in. Nobody waits for those who are away. */
export function waitingText({ step, waiting }: Pick<GameView, "step" | "waiting">, players: readonly Racer[], ownId: number): string {
  if (step === "over") return "";
  const others = players.filter(({ id, connected }) => id !== ownId && connected && waiting.includes(id));
  if (others.length === 0) return "";
  return others.length === 1 ? `${others[0]!.name}さんを待っています` : `${others.length}人を待っています`;
}

interface NewsContext {
  readonly players: readonly Racer[];
  readonly ownId: number;
  readonly requiredCount: number;
  readonly goalStationName: string;
  readonly stationName: (stationId: string) => string;
}

export type RivalNews = Pick<ToastInput, "text" | "detail" | "itemKind" | "milestone"> & { readonly turn: number; readonly key: string; readonly order: number };

/** The turns of others worth a word: a relocation, and the last section of the loop. */
export function rivalNews(board: Board, { players, ownId, requiredCount, goalStationName, stationName }: NewsContext): RivalNews[] {
  return players.flatMap(({ id, name }, index): RivalNews[] => {
    const record = board.moves.find(({ playerId }) => playerId === id)?.record;
    if (id === ownId || !record) return [];
    const covered = (places: Board["players"]) => places.find((place) => place.id === id)?.coveredSections ?? 0;
    const base = { turn: record.turn };
    const news: RivalNews[] = [];
    if (record.kind === "deadhead") {
      news.push({ ...base, key: `${id}:deadhead`, order: index * 2, itemKind: "deadhead", text: `${name}さんが回送で${stationName(record.toStationId)}へ` });
    }
    if (covered(board.before) < requiredCount && covered(board.players) >= requiredCount) {
      news.push({ ...base, key: `${id}:covered`, order: index * 2 + 1, milestone: true, text: `${name}さんが全${requiredCount}区間を踏破！`,
        detail: `${goalStationName}に着くとゴールです` });
    }
    return news;
  });
}

/** After everything the own turn can say. */
const FIRST_NEWS_EVENT_INDEX = 2000;

export function newsToasts(news: readonly RivalNews[], sessionId: number): ToastInput[] {
  return news.map(({ key, order, turn, ...content }) => ({
    ...content, key: `${sessionId}:rival:${turn}:${key}`, sessionId, turn, eventIndex: FIRST_NEWS_EVENT_INDEX + order, tone: "neutral", sticky: false,
  }));
}
