/** What the room screens say. */
import { MAX_PLAYERS, type RoomView } from "./protocol";
import { raceGoal } from "./raceGoals";
import type { RoomFailure } from "./roomServer";

/** `invalid-code`: an invitation whose code cannot be one. */
export type RoomProblem = RoomFailure | "invalid-code";

export interface ProblemText {
  readonly title: string;
  readonly detail: string;
  /** What the player can do about it here; null when only another room helps. */
  readonly remedy: "retry" | "reload" | "take-over" | null;
}

const UNEXPECTED: ProblemText = {
  title: "うまくつながりませんでした", detail: "再読み込みしてから、もう一度試してください。", remedy: "reload",
};

const PROBLEMS: Partial<Record<RoomProblem, ProblemText>> = {
  "invalid-code": {
    title: "招待リンクが正しくありません", detail: "リンクの一部が欠けているかもしれません。もう一度送ってもらってください。", remedy: null,
  },
  "room-not-found": {
    title: "ルームが見つかりません", detail: "ルームコードが異なるか、そのルームが存在しません。", remedy: null,
  },
  "room-full": {
    title: "このルームは満員です", detail: `${MAX_PLAYERS}人そろっています。誰かが抜けると入れます。`, remedy: "retry",
  },
  "already-started": {
    title: "もう出発しています", detail: "途中からは入れません。次のルームに呼んでもらってください。", remedy: null,
  },
  "version-mismatch": {
    title: "新しい版が出ています", detail: "再読み込みすると入れます。変わらないときは、数分待ってから試してください。", remedy: "reload",
  },
  "seat-lost": { title: "席がなくなっていました", detail: "席が空いていれば、入り直せます。", remedy: null },
  "room-closed": { title: "ルームが閉じました", detail: "全員が離れてしばらくたつか、時間の上限になると閉じます。", remedy: null },
  replaced: {
    title: "ほかの画面で開いています", detail: "同じ席を、別のタブやウインドウで使っています。", remedy: "take-over",
  },
  unreachable: {
    title: "サーバーにつながりません", detail: "通信の状態を確かめてください。", remedy: "retry",
  },
  unavailable: {
    title: "いまはルームを使えません", detail: "今日は混み合っています。時間をおいて試してください。", remedy: "retry",
  },
  suspended: {
    title: "いまは新しいルームを作成できません", detail: "一時的に止めています。1人では、いつもどおり遊べます。", remedy: null,
  },
  "too-many-requests": {
    title: "続けてつなぎすぎました", detail: "1分ほど待ってから、もう一度試してください。", remedy: "retry",
  },
};

const CLOSED: ProblemText = {
  title: "ルームが閉じました", detail: "サーバーが更新されたか、時間の上限になりました。このルームの続きは遊べません。", remedy: null,
};

/** The same problems for somebody who was already in the room. */
const INTERRUPTIONS: Partial<Record<RoomProblem, ProblemText>> = {
  "room-not-found": CLOSED,
  "room-closed": CLOSED,
  "seat-lost": CLOSED,
  "already-started": {
    title: "ルームは先に出発しました", detail: "離れているあいだに、次のゲームが始まりました。", remedy: null,
  },
  "version-mismatch": {
    title: "ゲームが新しくなりました", detail: "このルームの続きは遊べません。再読み込みしてから、ルームを作り直してください。", remedy: "reload",
  },
  unavailable: {
    title: "ルームが止まっています", detail: "サーバーが混み合っています。時間をおくと、続きから遊べることがあります。", remedy: "retry",
  },
};

export function problemText(problem: RoomProblem, interrupted = false): ProblemText {
  return (interrupted && INTERRUPTIONS[problem]) || (PROBLEMS[problem] ?? UNEXPECTED);
}

/** Two groups of three are easier to read out. */
export function spacedCode(code: string): string {
  return `${code.slice(0, 3)} ${code.slice(3)}`;
}

/** What changed in the room, for a screen reader; empty when nothing did. */
export function lobbyNews(before: RoomView, now: RoomView, ownId: number | null): string {
  const news: string[] = [];
  for (const player of now.players) {
    const earlier = before.players.find(({ id }) => id === player.id);
    if (!earlier) news.push(`${player.name}さんが入りました`);
    else if (earlier.connected && !player.connected) news.push(`${player.name}さんの接続が切れました`);
    else if (!earlier.connected && player.connected) news.push(`${player.name}さんが戻りました`);
    else if (earlier.atResult && !player.atResult) news.push(`${player.name}さんが待合室に戻りました`);
  }
  for (const player of before.players) {
    if (!now.players.some(({ id }) => id === player.id)) news.push(`${player.name}さんが抜けました`);
  }
  if (news.length > 0) news.push(`参加者は${now.players.length}人です`);
  if (now.goal !== before.goal) news.push(`目標は${raceGoal(now.goal).label}になりました`);
  if (now.hostId === ownId && before.hostId !== ownId) news.push("あなたがホストになりました");
  return news.map((text) => `${text}。`).join("");
}
