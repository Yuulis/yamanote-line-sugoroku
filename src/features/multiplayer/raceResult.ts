/** What the end of a race says to one player. Pure. */
import type { EditionDisplay } from "../editions/types";
import type { ResultCopy } from "../game/resultCopy";
import { shareTextOf } from "../game/shareText";
import type { GameView, RankedPlayer } from "./gameProtocol";
import type { RoomView } from "./protocol";
import type { RoomFailure } from "./roomServer";
import { problemText } from "./roomText";

export interface RaceResultRow extends RankedPlayer {
  /** Place in the game, which picks the sign. */
  readonly index: number;
  readonly name: string;
  readonly tied: boolean;
}

export interface RaceResult {
  readonly rows: readonly RaceResultRow[];
  readonly own: RaceResultRow;
  /** 「3位」 or 「1位（同着）」. */
  readonly title: string;
  /** Who went round, in a sentence. Names others, so it stays on this screen. */
  readonly summary: string;
  /** Somebody went round. Otherwise the last one left has ended the game. */
  readonly decided: boolean;
  /** Players with the same number of sections were told apart by their transfers. */
  readonly byTransfers: boolean;
  /** For the picture and the text to share: the own rank and the number of players, but nobody's name. */
  readonly copy: ResultCopy;
}

const level = (left: RankedPlayer, right: RankedPlayer): boolean =>
  left.cleared === right.cleared && left.gone === right.gone && (left.cleared || left.coveredSections === right.coveredSections);

const joinNames = (rows: readonly RaceResultRow[]): string => rows.map(({ name }) => `${name}さん`).join("と");

function summaryOf(rows: readonly RaceResultRow[], own: RaceResultRow): string {
  if (!rows.some(({ cleared }) => cleared)) return "ほかの人が全員抜けたので、ここで終わりました。";
  const others = rows.filter((row) => row.cleared && row !== own);
  if (!own.cleared) return `${joinNames(others)}が山手線を一周しました。`;
  return others.length === 0 ? "山手線を一周しました。" : `${joinNames(others)}と同じターンに山手線を一周しました。`;
}

/** Null until the game is over. */
export function raceResult(
  { players, ranking }: Pick<GameView, "players" | "ranking">, ownId: number, requiredCount: number, display: Pick<EditionDisplay, "title" | "subtitle">,
): RaceResult | null {
  if (!ranking) return null;
  const rows = ranking.map((entry): RaceResultRow => {
    const index = players.findIndex(({ id }) => id === entry.playerId);
    return { ...entry, index, name: players[index]?.name ?? "", tied: ranking.some((other) => other !== entry && other.rank === entry.rank) };
  });
  const own = rows.find(({ playerId }) => playerId === ownId);
  if (!own) return null;
  const title = `${own.rank}位${own.tied ? "（同着）" : ""}`;
  const sections = `${own.coveredSections}/${requiredCount}`;
  const place = `${rows.length}人中${title}`;
  return {
    rows, own, title, summary: summaryOf(rows, own), decided: rows.some(({ cleared }) => cleared),
    byTransfers: rows.some((row, index) => index > 0 && row.rank !== rows[index - 1]!.rank && level(row, rows[index - 1]!)),
    copy: {
      title, headline: `${rows.length}人中`,
      mark: own.cleared ? { label: `全${requiredCount}区間`, value: "踏破" } : { label: "踏破した区間", value: sections },
      finishWord: own.cleared ? null : "到着",
      shareText: ({ turns, transfers }) => shareTextOf(
        `${display.title} ${display.subtitle}をみんなで遊んで、${place}${own.rank === 1 ? "！" : "でした"}`,
        `踏破した区間 ${sections}・ターン数 ${turns}・乗換回数 ${transfers}`),
    },
  };
}

/** What stands under 「同じメンバーでもう一度」; empty when there is nothing to know. */
export function againNote({ players }: Pick<RoomView, "players">, ownId: number, failure: RoomFailure | null): string {
  if (failure === "already-started") return "次のゲームが始まっています。このルームにはもう戻れません。";
  if (failure) return `${problemText(failure).title}。このルームにはもう戻れません。`;
  const others = players.filter(({ id }) => id !== ownId);
  if (others.length === 0) return "ほかの人はルームを抜けました。";
  const back = others.filter(({ connected, atResult }) => connected && !atResult);
  if (back.length === 0) return "";
  return `${back.length === 1 ? `${back[0]!.name}さん` : `${back.length}人`}が待合室で待っています。`;
}
