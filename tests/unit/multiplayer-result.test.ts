// @vitest-environment jsdom
import { createElement } from "react";
import { describe, expect, it } from "vitest";
import { RaceStandings } from "../../src/features/multiplayer/components/RaceStandings";
import { coverageGoalCopy, LOOP_GOAL_COPY } from "../../src/features/game/goalCopy";
import type { GameView } from "../../src/features/multiplayer/gameProtocol";
import { againNote, raceResult } from "../../src/features/multiplayer/raceResult";
import { rankPlayers } from "../../src/features/multiplayer/ranking";
import { mountReact } from "./helpers/reactDom";

const NAMES = ["あおい", "けんた", "ミナ", "そら"];
const DISPLAY = { title: "山手線すごろく", subtitle: "東京・関西版" };
const REQUIRED = 30;
const SUMMARY = { turns: 28, moves: 96, transfers: 11 };

/** One [sections, transfers] per player; 30 sections are a lap. */
function endOf(...figures: [coveredSections: number, transfers: number, gone?: boolean][]) {
  const ranking = rankPlayers(figures.map(([coveredSections, transfers, gone = false], index) => ({ playerId: index + 1, cleared: coveredSections === REQUIRED, coveredSections, transfers, gone })));
  const players = figures.map((_, index) => ({ id: index + 1, name: NAMES[index] })) as unknown as GameView["players"];
  return (ownId: number) => raceResult({ goal: "yamanote-loop", players, ranking }, ownId, { requiredCount: REQUIRED, copy: LOOP_GOAL_COPY }, DISPLAY)!;
}

describe("the result of a race", () => {
  const ordinary = endOf([30, 11], [9, 6], [24, 8], [18, 14]);

  it("congratulates the winner", () => {
    const { title, summary, copy, byTransfers } = ordinary(1);
    expect([title, summary, byTransfers]).toEqual(["1位", "山手線を一周しました。", false]);
    expect(copy).toMatchObject({ title: "1位", headline: "4人中", mark: { label: "全30区間", value: "踏破" }, finishWord: null });
    expect(copy.shareText(SUMMARY).split("\n").slice(0, 2)).toEqual([
      "山手線すごろく 東京・関西版をみんなで遊んで、4人中1位！", "踏破した区間 30/30・ターン数 28・乗換回数 11",
    ]);
  });

  it("speaks of no clear to whoever did not finish", () => {
    const { title, summary, copy } = ordinary(4);
    expect([title, summary]).toEqual(["3位", "あおいさんが山手線を一周しました。"]);
    expect(copy).toMatchObject({ mark: { label: "踏破した区間", value: "18/30" }, finishWord: "到着" });
    expect(copy.shareText({ ...SUMMARY, transfers: 14 }).split("\n")[0]).toBe("山手線すごろく 東京・関西版をみんなで遊んで、4人中3位でした");
  });

  it("says how it ended when nobody went round", () => {
    const { title, summary, decided, rows } = endOf([5, 2], [24, 8, true], [9, 1, true])(1);
    expect([title, summary, decided]).toEqual(["1位", "ほかの人が全員抜けたので、ここで終わりました。", false]);
    expect(rows.map(({ name, gone }) => [name, gone])).toEqual([["あおい", false], ["けんた", true], ["ミナ", true]]);
    expect(ordinary(1).decided).toBe(true);
  });

  it("does not credit the transfers with a place above somebody who left", () => {
    expect(endOf([30, 3], [9, 2], [9, 6, true])(2).byTransfers).toBe(false);
  });

  it("tells a tie from a draw that the transfers decided", () => {
    const tie = endOf([30, 9], [30, 9], [24, 8]);
    expect(tie(2)).toMatchObject({ title: "1位（同着）", summary: "あおいさんと同じターンに山手線を一周しました。", byTransfers: false });
    expect(tie(3)).toMatchObject({ title: "3位", summary: "あおいさんとけんたさんが山手線を一周しました。" });
    const decided = endOf([30, 11], [30, 9], [24, 8]);
    expect([decided(1).title, decided(2).title, decided(1).byTransfers]).toEqual(["2位", "1位", true]);
    expect(endOf([30, 0], [12, 4], [12, 5])(3)).toMatchObject({ title: "3位", byTransfers: true });
  });

  it("never puts the name of another into what is shared", () => {
    for (const end of [ordinary, endOf([30, 9], [30, 9], [30, 9], [3, 3])]) {
      for (const ownId of [1, 2, 3, 4]) {
        const { copy } = end(ownId);
        const shared = JSON.stringify(copy) + copy.shareText(SUMMARY);
        expect(NAMES.filter((name) => shared.includes(name))).toEqual([]);
      }
    }
  });

  it("names the goal of any other race than the lap", () => {
    const copy = coverageGoalCopy("新快速", 22, "新快速");
    const players = [{ id: 1, name: NAMES[0] }, { id: 2, name: NAMES[1] }] as unknown as GameView["players"];
    const ranking = rankPlayers([{ playerId: 1, cleared: true, coveredSections: 22, transfers: 4, gone: false }, { playerId: 2, cleared: false, coveredSections: 8, transfers: 2, gone: false }]);
    const end = raceResult({ goal: "special-rapid", players, ranking }, 1, { requiredCount: 22, copy }, DISPLAY)!;
    expect([end.summary, end.clearedMark]).toEqual(["新快速の全区間を踏破しました。", "全線踏破"]);
    expect(end.copy.shareText(SUMMARY).split("\n").slice(0, 2)).toEqual([
      "山手線すごろく 東京・関西版をみんなで遊んで、2人中1位！", "目標 新快速・踏破した区間 22/22・ターン数 28・乗換回数 11",
    ]);
  });

  it("lists everybody, those who left the room too", () => {
    const { container, cleanup } = mountReact(createElement(RaceStandings, { result: endOf([30, 9], [30, 9], [24, 8], [24, 10])(4), requiredCount: REQUIRED }));
    expect([...container.querySelectorAll("li")].map(({ textContent }) => textContent)).toEqual([
      "1位同着あおい一周踏破した区間30/30乗換9回", "1位同着けんた一周踏破した区間30/30乗換9回",
      "3位ミナ踏破した区間24/30乗換8回", "4位そらあなた踏破した区間24/30乗換10回",
    ]);
    expect(container.textContent).toContain("乗換の少ない人が上の順位です");
    cleanup();
  });
});

describe("what to know before playing again", () => {
  const seat = (id: number, atResult: boolean, connected = true) => ({ id, name: NAMES[id - 1]!, connected, atResult });
  const note = (...others: ReturnType<typeof seat>[]) => againNote({ players: [seat(1, true), ...others] }, 1, null);

  it("names who waits in the lobby, or says that nobody is left", () => {
    expect(note(seat(2, true), seat(3, true))).toBe("");
    expect(note(seat(2, false), seat(3, true))).toBe("けんたさんが待合室で待っています。");
    expect(note(seat(2, false), seat(3, false))).toBe("2人が待合室で待っています。");
    expect(note(seat(2, false, false))).toBe("");
    expect(note()).toBe("ほかの人はルームを抜けました。");
  });

  it("explains why there is no way back", () => {
    expect(againNote({ players: [] }, 1, "already-started")).toContain("次のゲームが始まっています");
    expect(againNote({ players: [] }, 1, "room-not-found")).toContain("ルームが見つかりません");
  });
});
