// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { act, createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildTurnRevealStages, movementBudgetMs } from "../../src/features/game/animation/turnMoments";
import { captureTurnPresentationPolicy } from "../../src/features/game/animation/turnMomentPolicy";
import { AnswerClock, DecisionClock } from "../../src/features/multiplayer/components/AnswerClock";
import { RaceBoard } from "../../src/features/multiplayer/components/RaceBoard";
import type { GameView } from "../../src/features/multiplayer/gameProtocol";
import type { Board } from "../../src/features/multiplayer/pieces";
import { isAlone, presenceNews, presenceOf, type Presence, presenceToasts, type Racer } from "../../src/features/multiplayer/presence";
import { newsToasts, rivalNews, standingsOf, timeoutText, waitingText } from "../../src/features/multiplayer/standings";
import { MOVE_DISPLAY_MS } from "../../src/features/multiplayer/useRoom";
import type { ItemTurnRecord } from "../../src/types/network";
import { type MountedReact, mountReact } from "./helpers/reactDom";

const PLAYERS = [{ id: 1, name: "あおい" }, { id: 2, name: "けんた" }, { id: 3, name: "ミナ" }].map((player) => ({ ...player, presence: "here" as Presence }));
const NAMES: Record<string, string> = { a: "新橋", b: "品川", c: "渋谷" };
const stationName = (id: string) => NAMES[id]!;
const REQUIRED = 30;
type Spot = [stationId: string, coveredSections: number, transfers?: number];
const record = (kind: string, toStationId: string) => ({ kind, turn: 7, toStationId }) as unknown as ItemTurnRecord;
const placesOf = (spots: Record<number, Spot>): Board["players"] =>
  Object.entries(spots).map(([id, [stationId, coveredSections, transfers = 0]]) => ({ id: Number(id), stationId, serviceId: "s", coveredSections, transfers }));
const boardOf = (before: Record<number, Spot>, after = before, moves: Record<number, ItemTurnRecord> = {}): Board => ({
  before: placesOf(before), players: placesOf(after), moves: Object.entries(moves).map(([id, move]) => ({ playerId: Number(id), record: move })),
});
const newsOf = (board: Board, ownId = 1) => rivalNews(board, { players: PLAYERS, ownId, goal: { requiredCount: REQUIRED, returnStationId: "a" }, goalStationName: "新橋" });

describe("the standings", () => {
  it("shares a rank between equal numbers and skips the next one", () => {
    const standings = standingsOf(boardOf({ 1: ["a", 4], 2: ["b", 9], 3: ["c", 4] }), PLAYERS, null);
    expect(standings.map(({ name, rank, coveredSections }) => [name, rank, coveredSections])).toEqual([["けんた", 1, 9], ["あおい", 2, 4], ["ミナ", 2, 4]]);
    expect(standings.map(({ index }) => index)).toEqual([1, 0, 2]);
  });

  it("puts fewer transfers first at the same number of sections", () => {
    const standings = standingsOf(boardOf({ 1: ["a", 9, 5], 2: ["b", 9, 3], 3: ["c", 4, 0] }), PLAYERS, null);
    expect(standings.map(({ name, rank, transfers }) => [name, rank, transfers])).toEqual([["けんた", 1, 3], ["あおい", 2, 5], ["ミナ", 3, 0]]);
  });

  it("takes the final ranking of the server", () => {
    const ranking = [{ playerId: 3, rank: 1, cleared: true, coveredSections: 30 }, { playerId: 1, rank: 2, cleared: false, coveredSections: 30 }] as unknown as GameView["ranking"];
    expect(standingsOf(boardOf({ 1: ["a", 30], 3: ["a", 30] }), PLAYERS, ranking).map(({ playerId, rank }) => [playerId, rank])).toEqual([[3, 1], [1, 2]]);
  });
});

describe("whom the game waits for", () => {
  const wait = (waiting: number[], players = PLAYERS, step: GameView["step"] = "choose") => waitingText({ step, waiting }, players, 1);
  it("names one, counts several and stays silent about nobody", () => {
    expect(wait([2])).toBe("けんたさんを待っています");
    expect(wait([2, 3])).toBe("2人を待っています");
    expect(wait([1])).toBe("");
    expect(wait([2], PLAYERS, "over")).toBe("");
  });
  it("leaves out who is away", () => expect(wait([2, 3], PLAYERS.map((player) => ({ ...player, presence: player.id === 2 ? "away" as const : player.presence })))).toBe("ミナさんを待っています"));
});

describe("who is there", () => {
  const seat = (id: number, connected = true) => ({ id, name: "", connected, atResult: false });
  const racers = (...presence: Presence[]): Racer[] => PLAYERS.map((player, index) => ({ ...player, presence: presence[index]! }));

  it("puts leaving before a lost line, and that before idling", () => {
    const players = [seat(1), seat(2, false), seat(3)];
    const attendance = { idle: [2, 3, 4], gone: [4] };
    expect([1, 2, 3, 4].map((id) => presenceOf(id, attendance, players))).toEqual(["here", "away", "idle", "gone"]);
  });

  it("tells every change of the others and nothing of the own", () => {
    const texts = (before: Racer[], now: Racer[]) => presenceNews(before, now, 1).map(({ text }) => text);
    expect(texts(racers("here", "here", "idle"), racers("away", "away", "here"))).toEqual(["けんたさんの接続が切れました", "ミナさんが戻りました"]);
    expect(texts(racers("here", "here", "here"), racers("here", "idle", "gone"))).toEqual(["けんたさんを自動で進めます", "ミナさんが抜けました"]);
    expect(texts(racers("here", "away", "here"), racers("here", "away", "here"))).toEqual([]);
    expect(presenceToasts([{ playerId: 2, key: "1", text: "x", detail: "y" }], 4)).toMatchObject([{ key: "4:presence:1", sessionId: 4, text: "x", topic: "presence:2", sticky: false }]);
  });

  it("knows when nobody else is left, but not merely because lines broke", () => {
    expect(isAlone(racers("idle", "gone", "gone"), 1)).toBe(true);
    expect(isAlone(racers("here", "gone", "away"), 1)).toBe(false);
    expect(isAlone(racers("gone", "gone", "gone"), 1)).toBe(false);
    expect(isAlone([], 1)).toBe(false);
  });
});

describe("news of others", () => {
  it("tells the last section, but nothing of rides, relocations or the own turn", () => {
    const before: Record<number, Spot> = { 1: ["a", 29], 2: ["a", 28], 3: ["a", 5] };
    const after: Record<number, Spot> = { 1: ["b", 30], 2: ["b", 30], 3: ["c", 5] };
    const board = boardOf(before, after, { 1: record("deadhead", "b"), 2: record("item-ride", "b"), 3: record("deadhead", "c") });
    expect(newsOf(board).map(({ text, detail }) => [text, detail])).toEqual([
      ["けんたさんが全30区間を踏破！", "新橋に着くとゴールです"],
    ]);
    expect(newsOf(boardOf(after, after, { 2: record("item-ride", "b") }))).toEqual([]);
    // Without a way back to go, the last section ends the game.
    expect(rivalNews(board, { players: PLAYERS, ownId: 1, goal: { requiredCount: REQUIRED, returnStationId: null }, goalStationName: "新橋" })).toEqual([]);
  });

  it("becomes toasts that come after the own ones and have keys of their own", () => {
    const board = boardOf({ 2: ["a", 29], 3: ["a", 29] }, { 2: ["b", 30], 3: ["c", 30] }, { 2: record("item-ride", "b"), 3: record("item-ride", "c") });
    const toasts = newsToasts(newsOf(board), 5);
    expect(toasts.map(({ sessionId, turn, sticky }) => [sessionId, turn, sticky])).toEqual([[5, 7, false], [5, 7, false]]);
    expect(toasts.every(({ eventIndex }) => eventIndex! >= 2000)).toBe(true);
    expect(new Set(toasts.map(({ key }) => key)).size).toBe(2);
    expect(toasts[0]!.eventIndex).toBeLessThan(toasts[1]!.eventIndex!);
  });
});

describe("the time to show a move", () => {
  it("is what the server adds to the time limit", () => {
    const config = readFileSync("server/wrangler.jsonc", "utf8");
    expect(Number(/"DISPLAY_MS":\s*"?(\d+)/.exec(config)?.[1])).toBe(MOVE_DISPLAY_MS);
  });

  it.each(["slow", "normal", "fast", "very-fast"] as const)("covers the longest turn at the speed %s", (speedId) => {
    const policy = captureTurnPresentationPolicy({ speedId, presentationLevel: "all" });
    const services = ["a", "b"].map((serviceId) => ({ serviceId, directions: [1, -1] }));
    const longest = { kind: "item-ride", landing: { serviceId: "a" }, landingSnapshot: { services }, itemEvents: [{ type: "pickup-retained" }] } as unknown as Parameters<typeof movementBudgetMs>[1];
    const stages = buildTurnRevealStages({ record: longest, restored: false, newlyCompletedTargetSegmentIds: ["x"], hasRenderableNewTargetSegments: true, omitted: false }, policy);
    expect(stages.length).toBeGreaterThanOrEqual(4);
    const rest = policy.timing.tumbleMs + policy.timing.stampsMs + stages.reduce((sum, { durationMs }) => sum + durationMs, 0);
    // Seven stages start up to a frame late.
    expect(rest + movementBudgetMs(MOVE_DISPLAY_MS, longest, ["x"], policy)).toBeLessThanOrEqual(MOVE_DISPLAY_MS - 7 * 17);
  });

  it("leaves the rest of the turn to the ride, but never next to nothing", () => {
    const policy = captureTurnPresentationPolicy({ speedId: "normal", presentationLevel: "all" });
    const ride = { kind: "item-ride", turn: 1, traversedSegmentIds: ["x"], itemEvents: [] } as unknown as Parameters<typeof movementBudgetMs>[1];
    const budget = movementBudgetMs(MOVE_DISPLAY_MS, ride, [], policy);
    expect(budget).toBeLessThan(MOVE_DISPLAY_MS);
    expect(budget).toBeGreaterThan(MOVE_DISPLAY_MS / 2);
    expect(movementBudgetMs(100, ride, [], policy)).toBe(800);
  });
});

describe("on screen", () => {
  let mounted: MountedReact | undefined;
  let compact = false;
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
    compact = false;
    localStorage.clear();
    vi.stubGlobal("matchMedia", (media: string) => ({ media, matches: compact, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
    vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  });
  afterEach(() => {
    mounted?.cleanup();
    mounted = undefined;
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });
  const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

  const onLocate = vi.fn();
  const onBack = vi.fn();
  type Props = React.ComponentProps<typeof RaceBoard>;
  const REST = boardOf({ 1: ["a", 3], 2: ["b", 5], 3: ["a", 0] });
  const game = (changes: Partial<GameView> = {}) => ({ turn: 7, step: "choose", waiting: [1, 2, 3], idle: [], gone: [], remainingMs: 20_000, ranking: null, ...changes }) as unknown as GameView;
  function show(changes: Partial<Props> = {}): void {
    const element = createElement(RaceBoard, {
      game: game(), board: REST, players: PLAYERS, ownId: 1, answered: false, answerBy: null, turnShown: true, goal: { requiredCount: REQUIRED, returnStationId: "a" },
      goalStationName: "新橋", stationName, onLocate, storage: localStorage, presenceNews: [], onBack, ...changes,
    });
    if (mounted) act(() => mounted!.root.render(element));
    else mounted = mountReact(element);
  }
  const rows = () => [...mounted!.container.querySelectorAll<HTMLButtonElement>(".race-row")];
  const labels = () => rows().map((row) => row.getAttribute("aria-label"));
  const note = () => mounted!.container.querySelector(".race-board__note")!.textContent;
  const places = () => labels().map((label) => label!.replace(/、(選んだ|選択中)/, ""));
  const spoken = () => [...mounted!.container.querySelectorAll("[role=status]")].map(({ textContent }) => textContent).join("");

  it("lists everybody, says who has chosen and what happens without an answer", () => {
    show({ game: game({ waiting: [1, 3] }) });
    expect(labels()).toEqual([
      "1位、けんたさん、品川、30区間のうち5区間、乗換0回、選んだ、地図で見る",
      "2位、あおいさん（あなた）、新橋、30区間のうち3区間、乗換0回、選択中、地図で見る",
      "3位、ミナさん、新橋、30区間のうち0区間、乗換0回、選択中、地図で見る",
    ]);
    expect(note()).toBe(timeoutText("choose"));
    // The own answer counts at once, before the server confirms it.
    show({ game: game({ waiting: [1, 3] }), answered: true });
    expect(labels()[1]).toContain("選んだ");
    expect(note()).toBe("ミナさんを待っています");
    show({ players: PLAYERS.map((player) => ({ ...player, presence: player.id === 3 ? "away" as const : player.presence })) });
    expect(labels()[2]).toContain("切断中");
  });

  it("says who is played automatically or has left, also while the own move is shown", () => {
    const players = PLAYERS.map((player) => ({ ...player, presence: ([, "here", "idle", "gone"] as const)[player.id]! }));
    show({ players, turnShown: false });
    expect(labels()).toEqual([expect.stringContaining("自動"), expect.not.stringContaining("自動"), expect.stringContaining("抜けました")]);
  });

  it("offers the way out inside a decision that cannot be answered", () => {
    const onLeave = vi.fn();
    mounted = mountReact(createElement(DecisionClock, { answerBy: performance.now() + 4000, step: "discard", onLeave }));
    expect(mounted.container.textContent).toContain("つなぎ直しています");
    expect(mounted.container.textContent).not.toContain("残り");
    act(() => mounted!.container.querySelector("button")!.click());
    expect(onLeave).toHaveBeenCalledOnce();
  });

  it("offers the way back only to a player nobody waits for", () => {
    const button = () => [...mounted!.container.querySelectorAll("button")].find(({ textContent }) => textContent!.includes("操作に戻る"));
    show({ game: game({ idle: [2] }) });
    expect(button()).toBeUndefined();
    show({ game: game({ idle: [1] }) });
    expect(button()!.textContent).toContain("自動で進行中");
    expect(spoken()).toContain("「操作に戻る」で戻れます");
    act(() => button()!.click());
    expect(onBack).toHaveBeenCalledOnce();
    show({ game: game({ idle: [1, 2, 3], remainingMs: null }) });
    expect(button()!.textContent).toContain("止まっています");
    expect(mounted!.container.textContent).toContain("停止中");
    show({ game: game({ idle: [1], step: "over" }) });
    expect(button()).toBeUndefined();
  });

  it("keeps the result of a turn secret until it has been shown", () => {
    show();
    const before = places();
    const next = boardOf({ 1: ["a", 3], 2: ["b", 5], 3: ["a", 0] }, { 1: ["b", 8], 2: ["b", 30], 3: ["c", 0] }, { 2: record("item-ride", "b"), 3: record("deadhead", "c") });
    show({ board: next, turnShown: false });
    expect(places()).toEqual(before);
    expect(spoken()).toBe("");
    show({ board: next, turnShown: true });
    expect(labels()[0]).toContain("30区間のうち30区間");
    expect(spoken()).toBe("けんたさんが全30区間を踏破！新橋に着くとゴールです。");
  });

  it("does not give the end or the winner away before the last move", () => {
    show();
    const looks = () => mounted!.container.textContent;
    show({ board: boardOf({ 1: ["a", 3], 2: ["b", 5], 3: ["a", 0] }), answerBy: performance.now() + 28_000, turnShown: false });
    const goesOn = looks();
    expect(goesOn).toContain("結果を表示中");
    expect(goesOn).not.toMatch(/残り|選/);
    const ranking = [3, 1, 2].map((playerId, index) => ({ playerId, rank: index + 1, cleared: index === 0, coveredSections: 0 })) as unknown as GameView["ranking"];
    const board = boardOf({ 1: ["a", 3], 2: ["b", 5], 3: ["a", 0] });
    // The ranking comes a moment before the last moves do.
    show({ game: game({ step: "over", waiting: [], ranking }), turnShown: false });
    expect(looks()).toBe(goesOn);
    show({ board, game: game({ step: "over", waiting: [], ranking }), turnShown: false });
    expect(looks()).toBe(goesOn);
    show({ board, game: game({ step: "over", waiting: [], ranking }), turnShown: true });
    expect(labels()[0]).toContain("1位、ミナさん");
    expect(note()).toBe("");
  });

  it("counts the seconds down, marks the last five and speaks of them once", async () => {
    show({ answerBy: performance.now() + 20_000 });
    const clock = () => mounted!.container.querySelector(".answer-clock")!;
    expect(clock().textContent).toBe("残り20秒");
    expect(clock().closest("[aria-live], [role=status], [role=timer]")).toBeNull();
    const texts: string[] = [];
    await pass(20); // just after each change of the second
    for (let second = 0; second < 21; second += 1) {
      await pass(1000);
      const last = clock().classList.contains("answer-clock--last");
      expect(last).toBe(second >= 14);
      if (texts.at(-1) !== spoken()) texts.push(spoken());
    }
    expect(clock().textContent).toBe("残り0秒");
    expect(texts).toEqual(["", `残り5秒です。${timeoutText("choose")}`, ""]);
  });

  it("does not hurry who has answered", async () => {
    show({ answerBy: performance.now() + 4000, answered: true });
    await pass(1000);
    expect(spoken()).toBe("");
  });

  it("leaves the last call to an open dialog, and nobody repeats it", async () => {
    const answerBy = performance.now() + 7000;
    const dialog = document.createElement("dialog");
    dialog.setAttribute("open", "");
    document.body.append(dialog);
    const inside = mountReact(createElement(DecisionClock, { answerBy, step: "choose", onLeave: null }));
    dialog.append(inside.container);
    show({ answerBy });
    await pass(2100);
    const text = `残り5秒です。${timeoutText("choose")}`;
    expect(inside.container.querySelector("[role=status]")!.textContent).toBe(text);
    expect(spoken()).toBe("");
    inside.cleanup();
    dialog.remove();
    await pass(1000);
    expect(spoken()).toBe("");
  });

  it("catches up when a dialog without a clock closes in the last seconds", async () => {
    const dialog = document.createElement("dialog");
    dialog.setAttribute("open", "");
    document.body.append(dialog);
    show({ answerBy: performance.now() + 6000 });
    await pass(2100);
    expect(spoken()).toBe("");
    dialog.remove();
    await pass(1000);
    expect(spoken()).toBe(`残り3秒です。${timeoutText("choose")}`);
  });

  it("covers the map with the same element in both layouts, for those who measure it", () => {
    let change = () => {};
    vi.stubGlobal("matchMedia", (media: string) => ({ media, get matches() { return compact; }, addEventListener: (_: string, listener: () => void) => { change = listener; }, removeEventListener: vi.fn() }));
    show();
    const cover = () => mounted!.container.querySelectorAll("[data-map-top-cover]");
    const [before] = cover();
    compact = true;
    act(() => change());
    expect(mounted!.container.querySelector(".race-board__toggle")).not.toBeNull();
    expect([...cover()]).toEqual([before]);
  });

  it("has no clock without a limit, and one for the dialogs that says what happens", () => {
    mounted = mountReact(createElement(AnswerClock, { answerBy: null }));
    expect(mounted.container.textContent).toBe("");
    act(() => mounted!.root.render(createElement(DecisionClock, { answerBy: performance.now() + 9500, step: "adjust", onLeave: null })));
    expect(mounted.container.textContent).toBe("残り10秒時間切れ：出目を変えない");
  });

  it("folds to one line with the own rank on a large screen too, and stays as the player left it", () => {
    const toggle = () => mounted!.container.querySelector<HTMLButtonElement>(".race-board__toggle")!;
    const list = () => mounted!.container.querySelector<HTMLElement>(".race-board__list")!;
    show();
    expect(list().hidden).toBe(false);
    expect(toggle().textContent).not.toContain("2位/3人");
    toggle().focus();
    act(() => toggle().click());
    expect(document.activeElement).toBe(toggle());
    expect(toggle().getAttribute("aria-expanded")).toBe("false");
    expect(list().hidden).toBe(true);
    expect(toggle().textContent).toContain("2位/3人");
    expect(note()).toBe(timeoutText("choose"));
    // Neither a press on the map nor the next game opens or closes it.
    act(() => { document.body.dispatchEvent(new Event("pointerdown", { bubbles: true })); });
    mounted!.cleanup();
    mounted = undefined;
    show();
    expect(list().hidden).toBe(true);
    act(() => toggle().click());
    act(() => { document.body.dispatchEvent(new Event("pointerdown", { bubbles: true })); });
    expect(list().hidden).toBe(false);
  });

  it("folds to one line on a small screen and closes by Escape, a press outside or a choice", () => {
    compact = true;
    show();
    const toggle = mounted!.container.querySelector<HTMLButtonElement>(".race-board__toggle")!;
    const open = () => toggle.getAttribute("aria-expanded") === "true" && !mounted!.container.querySelector<HTMLElement>(".race-board__list")!.hidden;
    expect(toggle.textContent).toContain("2位/3人");
    expect(open()).toBe(false);
    for (const close of [
      () => document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })),
      () => document.body.dispatchEvent(new Event("pointerdown", { bubbles: true })),
      () => rows()[0]!.click(),
    ]) {
      act(() => toggle.click());
      expect(open()).toBe(true);
      act(close);
      expect(open()).toBe(false);
    }
    expect(onLocate).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ playerId: 2, stationId: "b", serviceId: "s" }));
  });
});
