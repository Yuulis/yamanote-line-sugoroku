// @vitest-environment jsdom
// The play screen of a single-player game, fed by a room server instead of the engine in this page.
import { readFileSync } from "node:fs";
import { act, createElement, StrictMode } from "react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { PlayScreen } from "../../src/app/PlayScreen";
import { type PlayScreenModel, type PlayScreenOptions, usePlayScreen } from "../../src/app/usePlayScreen";
import { loadRailwayData } from "../../src/data/loaders";
import { EDITIONS } from "../../src/features/editions/registry";
import { buildGeometryIndex } from "../../src/features/game/animation/movePath";
import { createItemGame, serializeGame } from "../../src/features/game/engine";
import { ITEM_DESCRIPTIONS } from "../../src/features/game/itemPresentation";
import { createGoalModel } from "../../src/features/game/goalModel";
import { networkFromData } from "../../src/features/game/networkFromData";
import { createPresentationResolver } from "../../src/features/game/presentationResolver";
import { buildRulesGuide } from "../../src/features/game/rulesGuide";
import { useGameSettings } from "../../src/features/game/useGameSettings";
import { REDUCED_MOTION_QUERY, usePrefersReducedMotion } from "../../src/features/game/usePrefersReducedMotion";
import { newsToasts } from "../../src/features/multiplayer/standings";
import { SEAT_STORAGE_KEY } from "../../src/features/multiplayer/loadMultiplayer";
import { MOVE_DISPLAY_MS, type RoomControls, useRoom } from "../../src/features/multiplayer/useRoom";
import { EMPTY_RECORDS } from "../../src/features/records/playerRecords";
import { FakeRoomServer, ROOM_CODE, SEAT_KEY } from "./helpers/fakeRoomServer";
import { seedFirstPlayGuide, seedFirstTurnNotice } from "./helpers/notices";
import { type MountedReact, mountReact } from "./helpers/reactDom";

const TEST_TIMEOUT_MS = 20_000;
const edition = EDITIONS[0];
const data = await loadRailwayData("", async (file) => JSON.parse(readFileSync(`public/data/${file}`, "utf8")));
const built = networkFromData(data);
if (!built.ok) throw new Error(built.reason);
const { network } = built;
const networkFor = () => network;
const presentation = createPresentationResolver(network, data.manifest.ok ? data.manifest.value.uiPresentation : undefined);
const goal = createGoalModel(edition.config, network, presentation);
const geometry = buildGeometryIndex(data.geometry.ok ? data.geometry.value : undefined);
const rulesModel = buildRulesGuide(edition.config);

let server: FakeRoomServer;
let room: RoomControls;
let screen: PlayScreenModel;
let settings: ReturnType<typeof useGameSettings>;
let mounted: MountedReact | undefined;
let news: PlayScreenOptions["news"];
let gameOver = false;

function Harness(): React.JSX.Element {
  settings = useGameSettings(localStorage);
  const reducedMotion = usePrefersReducedMotion();
  room = useRoom("https://rooms.example", network.dataVersion, networkFor, localStorage);
  screen = usePlayScreen({
    play: room.play, network, geometry, goal, presentation, settings, reducedMotion, storage: localStorage,
    records: EMPTY_RECORDS, confirmOpen: false, ticketTearing: false, news, gameOver,
  });
  return createElement(PlayScreen, {
    play: room.play, screen, network, presentation, display: edition.display, lines: [], requiredCount: goal.requiredCount,
    settings, reducedMotion, confirmOpen: false, rulesModel, onNewGame: vi.fn(), onShowTitle: vi.fn(),
  });
}

beforeAll(() => {
  for (const name of ["show", "showModal"] as const) {
    Object.defineProperty(HTMLDialogElement.prototype, name, { configurable: true, value(this: HTMLDialogElement) { this.setAttribute("open", ""); } });
  }
  Object.defineProperty(HTMLDialogElement.prototype, "close", { configurable: true, value(this: HTMLDialogElement) { this.removeAttribute("open"); } });
});
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "requestAnimationFrame", "cancelAnimationFrame", "performance", "Date"] });
  localStorage.clear();
  seedFirstTurnNotice(localStorage);
  seedFirstPlayGuide(localStorage);
});
afterEach(() => {
  mounted?.cleanup();
  mounted = undefined;
  news = undefined;
  gameOver = false;
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const wait = (ms = 0) => act(() => vi.advanceTimersByTimeAsync(ms));

function reduceMotion(): void {
  vi.stubGlobal("matchMedia", (media: string) => ({ media, matches: media === REDUCED_MOTION_QUERY, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
}

async function startGame(seed?: string, idleTurns?: number): Promise<void> {
  server = new FakeRoomServer(network, seed, idleTurns);
  vi.stubGlobal("WebSocket", server.WebSocket);
  mounted = mountReact(createElement(StrictMode, null, createElement(Harness)));
  act(() => room.join(ROOM_CODE, "A", "code"));
  await wait();
  act(() => room.start());
  await wait();
}

function pressRoll(): void {
  const button = [...mounted!.container.querySelectorAll("button")].find(({ textContent }) => textContent?.includes("サイコロを振る"));
  if (!button) throw new Error("no roll button");
  act(() => button.click());
}
const dice = () => mounted!.container.querySelector(".turn-moment-host") !== null;
/** Until the presentation of the last step is over. Each part of it starts from a render, so go in small steps. */
async function settle(): Promise<void> {
  for (let passed = 0; passed < 20_000; passed += 250) {
    await wait(250);
    if (screen.turnDisplay?.phase === "published" && !dice() && room.play.session?.phase !== "animating") return;
  }
  throw new Error("the presentation did not end");
}
/** The other player answers for as long as the game waits for them alone. */
function rivalAnswers(): void {
  act(() => { while (server.match!.waiting.length === 1 && server.match!.waiting[0] === 2) server.rivalAnswers(); });
}

describe("playing in a room", () => {
  it("shows the lobby, then the same screen as a single-player game", async () => {
    await startGame();
    expect(room).toMatchObject({ status: "online", failure: null, playerId: 1, game: { turn: 1, step: "choose" } });
    expect(room.answerBy! - performance.now()).toBe(20_000);
    expect(mounted!.container.querySelector(".game-panel")).not.toBeNull();
    expect(screen.turnDisplay).toMatchObject({ canRoll: true, phase: "published" });
  }, TEST_TIMEOUT_MS);

  it("waits for the others after the press, and rolls the dice when the results arrive", async () => {
    await startGame();
    pressRoll();
    await wait(3000);
    expect(room.game).toMatchObject({ turn: 1, waiting: [2] });
    expect(dice()).toBe(false);
    expect(screen.turnDisplay).toMatchObject({ canRoll: false, phase: "published" });

    rivalAnswers();
    await wait(100);
    expect(dice()).toBe(true);
    expect(screen.turnDisplay).toMatchObject({ phase: "pre-move", progress: { stationId: "shimbashi" } });
    await settle();
    const own = server.match!.players[0]!.state;
    expect(room.play.session!.game).toMatchObject({ turn: 1, currentStationId: own.currentStationId });
    expect(screen.turnDisplay).toMatchObject({ canRoll: true, phase: "published", progress: { stationId: own.currentStationId } });
  }, TEST_TIMEOUT_MS);

  it("plays the turn also when the time limit answered for the player", async () => {
    await startGame();
    act(() => server.timeLimitPasses());
    await wait(100);
    expect(dice()).toBe(true);
    await settle();
    expect(screen.turnDisplay).toMatchObject({ canRoll: true, turn: 1 });
  }, TEST_TIMEOUT_MS);

  it("goes straight to the newest turn when two arrive during one presentation", async () => {
    await startGame();
    act(() => server.timeLimitPasses());
    await wait(100);
    act(() => server.timeLimitPasses());
    await wait(100);
    expect(dice()).toBe(true);
    expect(room.play.session!.game.turn).toBeGreaterThanOrEqual(1);
    await settle();
    const own = server.match!.players[0]!.state;
    expect(screen.turnDisplay).toMatchObject({ phase: "published", progress: { stationId: own.currentStationId } });
    expect(room.play.session!.game.movementHistory.length).toBe(own.turn);
  }, TEST_TIMEOUT_MS);

  it("comes back to the latest state without replaying what was missed", async () => {
    await startGame();
    act(() => server.timeLimitPasses());
    await wait(100);
    server.reachable = false;
    act(() => server.socket.drop(1006, ""));
    expect(room.status).toBe("reconnecting");
    // The game went on without this player.
    act(() => { while (server.match!.turn < 4) server.timeLimitPasses(); });
    await wait(5000);
    server.reachable = true;
    await wait(20_000);
    expect(room.status).toBe("online");
    const own = server.match!.players[0]!.state;
    expect(dice()).toBe(false);
    expect(room.play.session).toMatchObject({ animation: null, game: { currentStationId: own.currentStationId } });
    expect(screen.turnDisplay).toMatchObject({ canRoll: true, phase: "published", turn: 3, toastInputs: expect.anything() });
    expect(screen.visibleToasts).toEqual([]);
    pressRoll();
    rivalAnswers();
    await wait(100);
    expect(dice()).toBe(true);
  }, TEST_TIMEOUT_MS);

  it("shows the dice of a turn that starts together with the return", async () => {
    await startGame();
    // A paused game goes on at once when its last player is back: both messages arrive in one go.
    act(() => {
      server.sendsGameAgain();
      server.timeLimitPasses();
    });
    await wait(100);
    expect(dice()).toBe(true);
    expect(screen.turnDisplay).toMatchObject({ phase: "pre-move", progress: { stationId: "shimbashi" } });
  }, TEST_TIMEOUT_MS);

  it("lets a move end when the others only gave up a ticket meanwhile", async () => {
    // With this seed the case comes up in the fourth turn.
    await startGame("game-7");
    const playTurn = () => act(() => {
      const { turn } = server.match!;
      while (server.match!.turn === turn && server.match!.step !== "discard") server.timeLimitPasses();
    });
    // Until only the other player has a ticket to give up.
    for (;;) {
      playTurn();
      if (server.match!.step === "discard" && !server.match!.waiting.includes(1)) break;
      act(() => { while (server.match!.step === "discard") server.timeLimitPasses(); });
      await settle();
    }
    await wait(100);
    const own = server.match!.players[0]!.state;
    act(() => server.rivalAnswers());
    expect(server.match!.step).toBe("choose");
    await wait(100);
    expect(room.play.session!.phase).toBe("animating");
    const shown = new Set<string>();
    for (let passed = 0; passed < 20_000 && screen.turnDisplay!.phase !== "published"; passed += 50) {
      await wait(50);
      shown.add(screen.turnDisplay!.phase);
    }
    expect(shown).toContain("moving");
    expect(screen.turnDisplay).toMatchObject({ canRoll: true, progress: { stationId: own.currentStationId } });
  }, TEST_TIMEOUT_MS);

  it("closes the choice of a ticket when the time limit plays the turn", async () => {
    // With this seed the ticket can be used after five turns.
    await startGame("game-10");
    const { container } = mounted!;
    const choosable = () => room.play.itemView!.usableItems.some(({ kind, usable }) => usable && kind === "route-ticket");
    while (server.match!.step !== "choose" || !choosable()) {
      act(() => server.timeLimitPasses());
      await settle();
    }
    const slot = [...container.querySelectorAll(".item-slot")]
      .find((entry) => entry.querySelector("h3")?.textContent === ITEM_DESCRIPTIONS["route-ticket"].name)!;
    act(() => slot.querySelector("button")!.click());
    act(() => container.querySelector<HTMLButtonElement>(".item-card__action")!.click());
    expect(container.querySelector(".item-dialog")).not.toBeNull();
    act(() => server.timeLimitPasses());
    await wait(100);
    expect(container.querySelector(".item-dialog")).toBeNull();
    expect(room.play.itemView!.draft.items).toEqual([]);
  }, TEST_TIMEOUT_MS);

  it.each(["slow", "normal"] as const)("shows every turn within the time the server adds for it, at the speed %s", async (speedId) => {
    // Nobody wins within these turns with this seed.
    await startGame("game-1");
    act(() => settings.selectSpeed(speedId));
    let hurried = 0;
    for (let turn = 0; turn < 12; turn += 1) {
      act(() => { const { turn: before } = server.match!; while (server.match!.turn === before && server.match!.step !== "over") server.timeLimitPasses(); });
      expect(server.match!.step).not.toBe("over");
      await wait(200);
      expect(screen.turnShown).toBe(false);
      if (screen.movement.maxMs! < 5400) hurried += 1;
      // The parts of a presentation start from renders, so allow a few of these steps.
      for (let passed = 200; passed < MOVE_DISPLAY_MS + 800 && !screen.turnShown; passed += 200) await wait(200);
      expect(screen.turnShown).toBe(true);
    }
    expect(hurried).toBeGreaterThan(0);
  }, TEST_TIMEOUT_MS);

  it("tells the news of others after the own turn, and only once it has been shown", async () => {
    await startGame();
    const { sessionId } = room.play.session!;
    act(() => server.timeLimitPasses());
    news = newsToasts([{ key: "2:covered", order: 2, turn: 1, text: "Bさんが全30区間を踏破！" }], sessionId);
    await wait(100);
    const NEWS = "Bさんが全30区間を踏破！";
    const told = () => mounted!.container.querySelector(".toast-host")?.textContent ?? "";
    expect(screen.turnShown).toBe(false);
    expect(told()).not.toContain(NEWS);
    for (let passed = 0; passed < MOVE_DISPLAY_MS && !screen.turnShown; passed += 200) {
      expect(told()).not.toContain(NEWS);
      await wait(200);
    }
    await wait(1000);
    expect(told()).toContain(NEWS);
  }, TEST_TIMEOUT_MS);

  it("is over for the player who leaves, whatever the server still says", async () => {
    await startGame();
    const { socket } = server;
    server.handle = () => {}; // The answer to the goodbye is lost.
    act(() => room.leave());
    expect(room).toMatchObject({ status: "idle", failure: null, room: null, game: null });
    expect(localStorage.getItem(SEAT_STORAGE_KEY)).toBeNull();
    act(() => { socket.deliver({ type: "room", room: server.room }); });
    await wait(5000);
    expect(room).toMatchObject({ status: "idle", failure: null, room: null });
    // The goodbye is said again, without a word of it here.
    expect(server.sockets.at(-1)).not.toBe(socket);
    expect(localStorage.getItem(SEAT_STORAGE_KEY)).toBeNull();
  }, TEST_TIMEOUT_MS);

  it("is played automatically after two turns without an answer, until the player acts", async () => {
    reduceMotion();
    await startGame("game-7", 2);
    const turnPasses = () => act(() => {
      const { turn } = server.match!;
      server.rivalAnswers();
      while (server.match!.turn === turn) server.timeLimitPasses();
    });
    turnPasses();
    await settle();
    expect(room.game!.idle).toEqual([]);
    turnPasses();
    await settle();
    expect(room.game).toMatchObject({ idle: [1] });
    expect(room.racers[0]!.presence).toBe("idle");
    act(() => room.back());
    expect(room.game!.idle).toEqual([]);
    expect(room.racers[0]!.presence).toBe("here");
  }, TEST_TIMEOUT_MS);

  it("tells once that another has lost the line and then left, and lets the last one end the game", async () => {
    reduceMotion();
    await startGame();
    act(() => server.rivalDisconnects());
    expect(room.racers[1]!.presence).toBe("away");
    expect(room.presenceNews).toEqual([]);
    await wait(2000);
    expect(room.presenceNews).toMatchObject([{ text: "Bさんの接続が切れました" }]);
    act(() => server.rivalLeaves());
    await wait(2000);
    expect(room.presenceNews).toMatchObject([{ text: "Bさんが抜けました" }]);
    expect(room.racers.map(({ name, presence }) => [name, presence])).toEqual([["A", "here"], ["B", "gone"]]);
    act(() => room.finish());
    expect(room.game).toMatchObject({ step: "over", ranking: [{ playerId: 1, rank: 1, cleared: false }, { playerId: 2, rank: 2, gone: true }] });
  }, TEST_TIMEOUT_MS);

  it("does not tell the same again after a broken line", async () => {
    await startGame();
    act(() => server.rivalLeaves());
    await wait(2000);
    expect(room.presenceNews).toHaveLength(1);
    act(() => server.socket.drop(1006, ""));
    await wait(5000);
    expect(room.status).toBe("online");
    expect(room.presenceNews).toEqual([]);
  }, TEST_TIMEOUT_MS);

  it("ends at once when the last one gives up with a die on the table", async () => {
    reduceMotion();
    await startGame("game-7");
    act(() => server.rivalLeaves());
    act(() => { while (server.match!.step !== "adjust") server.timeLimitPasses(); });
    await settle();
    expect(room.play.session!.phase).toBe("awaiting-adjust");
    const { turn } = server.match!;
    act(() => room.finish());
    gameOver = true;
    act(() => mounted!.root.render(createElement(StrictMode, null, createElement(Harness))));
    await wait(250);
    expect(room.game).toMatchObject({ step: "over", turn: turn - 1 });
    expect(room.play.session!.game).toMatchObject({ turn: turn - 1, pending: null });
    expect(screen).toMatchObject({ showClear: true, panelShown: false });
  }, TEST_TIMEOUT_MS);

  it("remembers that a room ended under the player", async () => {
    await startGame();
    act(() => server.refuse("room-closed"));
    expect(room).toMatchObject({ failure: "room-closed", interrupted: true, game: null });
    act(() => room.leave());
    expect(room.interrupted).toBe(false);
  }, TEST_TIMEOUT_MS);

  it("returns to the seat this browser already has instead of taking a second one", async () => {
    await startGame();
    act(() => room.join(ROOM_CODE, "A", "code"));
    await wait();
    expect(server.received.at(-1)).toMatchObject({ type: "resume", key: SEAT_KEY });
    expect(room).toMatchObject({ status: "online", game: { turn: 1 } });
  }, TEST_TIMEOUT_MS);

  it("neither reads nor writes the save of the single-player game", async () => {
    const saved = serializeGame(createItemGame(edition.config, "single-player", network));
    localStorage.setItem(edition.saveKey, saved);
    const read = vi.spyOn(Storage.prototype, "getItem");
    const write = vi.spyOn(Storage.prototype, "setItem");
    reduceMotion();
    await startGame();
    for (let turn = 0; turn < 3; turn += 1) {
      act(() => server.timeLimitPasses());
      await settle();
    }
    expect(JSON.parse(localStorage.getItem(SEAT_STORAGE_KEY)!)).toEqual({ code: ROOM_CODE, key: SEAT_KEY, owner: expect.any(String) });
    act(() => room.leave());
    await wait();
    expect(room).toMatchObject({ status: "idle", failure: null, room: null, game: null });
    expect(localStorage.getItem(SEAT_STORAGE_KEY)).toBeNull();
    const used = [...read.mock.calls, ...write.mock.calls].map(([key]) => key);
    expect(used).toContain(SEAT_STORAGE_KEY);
    expect(used).not.toContain(edition.saveKey);
    vi.restoreAllMocks();
    expect(localStorage.getItem(edition.saveKey)).toBe(saved);
  }, TEST_TIMEOUT_MS);

  it("takes every kind of decision through the screen, and shows the end", async () => {
    reduceMotion();
    await startGame("game-1");
    const kinds = new Set<string>();
    while (kinds.size < 3) {
      const { step, waiting } = server.match!;
      if (step === "over") throw new Error("the game ended before every kind of decision came up");
      if (waiting.includes(1)) {
        kinds.add(step);
        if (step === "choose") pressRoll();
        else {
          const { decision } = room.play.itemView!;
          expect(decision?.kind).toBe(step);
          expect(screen.turnDisplay!.decision?.kind).toBe(step);
          act(() => decision?.kind === "discard" ? screen.guardedDiscardItem(decision.candidates[0]!.id) : screen.guardedAdjustItemRoll(null));
        }
        expect(server.match!.waiting.includes(1) && server.match!.step === step).toBe(false);
      } else act(() => server.rivalAnswers());
      await wait(50);
    }
    act(() => { while (server.match!.step !== "over") server.timeLimitPasses(); });
    await settle();
    const own = server.match!.players[0]!.state;
    expect(room).toMatchObject({ answerBy: null, game: { step: "over", ranking: server.match!.ranking } });
    expect(room.play.session!.game).toMatchObject({ status: own.status, turn: own.turn, currentStationId: own.currentStationId });
    expect(screen.showClear).toBe(own.status === "completed");
  }, TEST_TIMEOUT_MS);

  describe("after the end", () => {
    async function playToTheEnd(): Promise<void> {
      reduceMotion();
      await startGame("game-1");
      act(() => { while (server.match!.step !== "over") server.timeLimitPasses(); });
      await settle();
    }

    it("shows the result to everybody, also to whoever did not finish", async () => {
      gameOver = false;
      await playToTheEnd();
      expect(server.match!.players.map(({ state }) => state.status).sort()).toEqual(["completed", "playing"]);
      // Without the word of the shell the panel of an unfinished game would stay.
      const finished = server.match!.players[0]!.state.status === "completed";
      expect(screen.showClear).toBe(finished);
      gameOver = true;
      act(() => mounted!.root.render(createElement(StrictMode, null, createElement(Harness))));
      expect(screen).toMatchObject({ showClear: true, panelShown: false });
    }, TEST_TIMEOUT_MS);

    it("keeps the result while another goes back to the lobby, and starts anew in the same seat", async () => {
      await playToTheEnd();
      const { session } = room.play;
      act(() => server.rivalReturns());
      expect(room.room).toMatchObject({ phase: "lobby", players: [{ atResult: true }, { atResult: false }] });
      expect(room.play.session).toBe(session);
      act(() => room.again());
      expect(room).toMatchObject({ status: "online", game: null, board: null, racers: [], room: { phase: "lobby", code: ROOM_CODE } });
      expect(room.play.session).toBeNull();
      act(() => room.start());
      await wait();
      expect(room.game).toMatchObject({ turn: 1, step: "choose", ranking: null });
      expect(room.play.session!.game).toMatchObject({ turn: 0, movementHistory: [] });
      expect(room.play.session!.sessionId).toBeGreaterThan(session!.sessionId);
      expect(screen.turnDisplay).toMatchObject({ canRoll: true });
    }, TEST_TIMEOUT_MS);

    it("keeps the result when the room goes on without the player, and says so", async () => {
      await playToTheEnd();
      const { session } = room.play;
      act(() => server.refuse("already-started"));
      expect(room).toMatchObject({ status: "idle", failure: "already-started", game: { step: "over" }, room: { code: ROOM_CODE } });
      expect(room.play.session).toBe(session);
      expect(localStorage.getItem(SEAT_STORAGE_KEY)).toBeNull();
      act(() => room.leave());
      expect(room).toMatchObject({ failure: null, room: null, game: null });
    }, TEST_TIMEOUT_MS);
  });
});
