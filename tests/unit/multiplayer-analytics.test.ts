/** What a room reports to GA4. The hook that feeds the meter is tested at the end, with a real game. */
// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { act, createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createAnalytics } from "../../src/features/analytics/analytics";
import { loadRailwayData } from "../../src/data/loaders";
import { networkFromData } from "../../src/features/game/networkFromData";
import type { GameStepName, GameView, RankedPlayer } from "../../src/features/multiplayer/gameProtocol";
import { MAX_PLAYERS, type PlayerView, ROOM_ERRORS, type RoomPhase, type RoomView } from "../../src/features/multiplayer/protocol";
import { RoomMeter } from "../../src/features/multiplayer/roomMeter";
import { type RoomControls, useRoom } from "../../src/features/multiplayer/useRoom";
import { FakeRoomServer, ROOM_CODE } from "./helpers/fakeRoomServer";
import { type MountedReact, mountReact } from "./helpers/reactDom";

const { track } = vi.hoisted(() => ({ track: vi.fn() }));
vi.mock("../../src/features/analytics/analytics", async (original) => ({ ...await original<object>(), trackEvent: track }));

const MINUTE = 60_000;
const OWN = 1;
const GOAL = "osaka-loop";
let now = 0;
let meter: RoomMeter;

beforeEach(() => {
  now = 1_000_000;
  track.mockClear();
  meter = new RoomMeter(track, () => now);
});

const person = (id: number, changes: Partial<PlayerView> = {}): PlayerView => ({ id, name: `名前${id}`, connected: true, atResult: false, ...changes });
const roomOf = (phase: RoomPhase, players: PlayerView[], hostId: number | null = players[0]?.id ?? null): RoomView =>
  ({ code: ROOM_CODE, phase, hostId, goal: GOAL, players });
const placed = (playerId: number, cleared: boolean): RankedPlayer => ({ playerId, rank: playerId, cleared, gone: false, coveredSections: 0, transfers: 0 });

function view(turn: number, step: GameStepName, changes: Partial<GameView> = {}): GameView {
  const players = [1, 2].map((id) => ({ id, name: `名前${id}` })) as GameView["players"];
  return { startedAt: 7, goal: GOAL, turn, step, waiting: step === "over" ? [] : [1, 2], idle: [], gone: [], remainingMs: null, players, ranking: null, ...changes };
}

const joined = (room: RoomView, playerId = OWN) => meter.received({ type: "joined", playerId, key: "secret", room });
const step = (game: GameView) => meter.received({ type: "step", game, records: [], discarded: [] });
const game = (current: GameView) => meter.received({ type: "game", game: current, completedSegmentIds: [], history: [] });
const events = (name?: string) => track.mock.calls.filter(([sent]) => name === undefined || sent === name).map(([sent, params]) => name ? params : [sent, params]);

/** Two people in a race, as the page of player `own` sees it; player 1 is the host. */
function startRace(own = OWN): void {
  meter.entering(own === OWN ? "create" : "link");
  joined(roomOf("lobby", [person(1), person(2)]), own);
  meter.received({ type: "room", room: roomOf("playing", [person(1), person(2)]) });
  game(view(1, "choose"));
  track.mockClear();
}
function answers(turn: number, type: "adjust" | "choose" = "choose"): void {
  meter.answered(type === "choose" ? { type, turn, command: { items: [] } } : { type, turn, decision: null });
}

describe("getting into a room", () => {
  it.each(["create", "code", "link"] as const)("reports the way in once: %s", (way) => {
    meter.entering(way);
    joined(roomOf("lobby", [person(1)]));
    joined(roomOf("lobby", [person(1)])); // Back from a broken line.
    expect(events()).toEqual([["room_join", { way, join_result: "success" }]]);
  });

  it("reports why it failed", () => {
    meter.entering("code");
    meter.ended("room-full");
    expect(events()).toEqual([["room_join", { way: "code", join_result: "room-full" }]]);
  });

  it("says nothing about returning to a seat, whether it works or not", () => {
    meter.entering(null);
    joined(roomOf("lobby", [person(1)]));
    meter.entering(null);
    meter.ended("seat-lost");
    expect(events()).toEqual([]);
  });

  it("says nothing when the player gives up waiting for the answer", () => {
    meter.entering("create");
    meter.left();
    expect(events()).toEqual([]);
  });
});

describe("a room in which nobody ever played", () => {
  const abandoned = () => events("room_abandon");

  it("is reported by the last one to leave, with the most people it had", () => {
    meter.entering("create");
    joined(roomOf("lobby", [person(1)]));
    meter.received({ type: "room", room: roomOf("lobby", [person(1), person(2), person(3)]) });
    meter.received({ type: "room", room: roomOf("lobby", [person(1), person(3, { connected: false })]) });
    meter.left();
    expect(abandoned()).toEqual([{ players: "3" }]);
    meter.left(); // The app leaves once more on its way to the title.
    expect(abandoned()).toHaveLength(1);
  });

  it("is not over while somebody else is there", () => {
    meter.entering("create");
    joined(roomOf("lobby", [person(1), person(2)]));
    meter.left();
    expect(abandoned()).toEqual([]);
  });

  it("counts when it closed by itself, but not when another tab took the seat", () => {
    for (const failure of ["room-closed", "replaced"] as const) {
      meter.entering("create");
      joined(roomOf("lobby", [person(1)]));
      meter.ended(failure);
    }
    expect(abandoned()).toEqual([{ players: "1" }]);
  });

  it("is no matter of a page that came back to the seat, or of a room with a game behind it", () => {
    meter.entering(null);
    joined(roomOf("lobby", [person(1)]));
    meter.left();
    startRace();
    step(view(1, "over", { ranking: [placed(1, true)] }));
    meter.received({ type: "room", room: roomOf("lobby", [person(1)]) });
    meter.left();
    expect(abandoned()).toEqual([]);
  });
});

describe("a race", () => {
  it("is reported by the host only", () => {
    for (const own of [1, 2]) {
      track.mockClear();
      meter.entering("code");
      joined(roomOf("lobby", [person(1), person(2)]), own);
      meter.received({ type: "room", room: roomOf("playing", [person(1), person(2)]) });
      game(view(1, "choose"));
      step(view(12, "over", { ranking: [placed(1, false), placed(2, true)] }));
      expect(events().map(([name]) => name)).toEqual(own === 1 ? ["room_join", "race_start", "race_end"] : ["room_join"]);
    }
  });

  it("tells a rematch from a first game, and starts counting anew", () => {
    startRace();
    step(view(2, "choose")); // One time-out.
    step(view(2, "over", { ranking: [placed(1, true)] }));
    meter.received({ type: "room", room: roomOf("over", [person(1, { atResult: true }), person(2, { atResult: true })]) });
    meter.received({ type: "room", room: roomOf("lobby", [person(1), person(2)]) });
    meter.received({ type: "room", room: roomOf("playing", [person(1), person(2)]) });
    game(view(1, "choose", { startedAt: 8 }));
    answers(1);
    step(view(1, "over", { startedAt: 8, ranking: [placed(1, true)] }));
    expect(events("race_start")).toEqual([{ players: "2", goal: GOAL, rematch: "yes" }]);
    expect(events("race_end").map(({ timeouts }) => timeouts)).toEqual(["1-2", "0"]);
  });

  it("reports the end with ranges of turns, minutes, time-outs and broken lines", () => {
    startRace();
    for (let turn = 1; turn <= 23; turn += 1) {
      if (turn > 3) answers(turn);
      step(view(turn, "adjust", { waiting: [2] })); // Turns 1 to 3 ran out of time.
      step(view(turn + 1, "choose"));
    }
    joined(roomOf("playing", [person(1), person(2)]));
    game(view(24, "choose"));
    answers(24);
    now += 11 * MINUTE + 1;
    step(view(24, "over", { ranking: [placed(1, false), placed(2, true)] }));
    expect(events()).toEqual([["race_end", {
      players: "2", goal: GOAL, end: "cleared", turns_range: "0020-0029", minutes_range: "0010-0014", timeouts: "3-5", reconnects: "1-2",
    }]]);
  });

  it("does not take waiting for the others, an answer refused and repeated, or idling for time-outs", () => {
    startRace();
    answers(1);
    meter.received({ type: "waiting", turn: 1, step: "choose", waiting: [2], idle: [], gone: [], remainingMs: 1 });
    step(view(2, "choose"));
    answers(2);
    meter.received({ type: "error", error: "illegal-decision" });
    answers(2);
    step(view(3, "choose", { idle: [1] }));
    step(view(4, "choose", { idle: [1] }));
    step(view(4, "over", { ranking: [placed(1, true)] }));
    expect(events("race_end")).toMatchObject([{ timeouts: "0" }]);
  });

  it.each([
    { end: "cleared_alone", gone: [2], cleared: true },
    { end: "stopped", gone: [2], cleared: false },
  ])("names an end without the others: $end", ({ end, gone, cleared }) => {
    startRace();
    meter.received({ type: "waiting", turn: 1, step: "choose", waiting: [1], idle: [], gone, remainingMs: null });
    step(view(1, "over", { gone, ranking: [placed(1, cleared), placed(2, false)] }));
    // Stopping in the middle of a step is no time-out.
    expect(events("race_end")).toMatchObject([{ end, timeouts: cleared ? "1-2" : "0" }]);
  });

  it("leaves out what a reloaded page cannot know, and does not start the race again", () => {
    meter.entering(null);
    joined(roomOf("playing", [person(1), person(2)]));
    game(view(5, "choose"));
    step(view(5, "over", { ranking: [placed(1, true)] }));
    expect(events()).toEqual([["race_end", { players: "2", goal: GOAL, end: "cleared", turns_range: "0000-0009" }]]);
  });

  it("does not report an end that was reached without this page", () => {
    startRace();
    joined(roomOf("over", [person(1, { atResult: true }), person(2, { atResult: true })]));
    game(view(9, "over", { ranking: [placed(1, true)] }));
    meter.left();
    expect(events()).toEqual([]);
  });

  it("is left by whoever leaves, and by nobody after its end or without a wish to", () => {
    startRace(2);
    step(view(31, "choose"));
    meter.left();
    expect(events()).toEqual([["race_leave", { players: "2", goal: GOAL, turns_range: "0030-0039" }]]);
    startRace(2);
    meter.ended("room-closed");
    startRace(2);
    step(view(3, "over", { ranking: [placed(1, true)] }));
    meter.left();
    expect(events()).toEqual([]);
  });
});

describe("what GA4 receives", () => {
  function sentBy(name: Parameters<ReturnType<typeof createAnalytics>["trackEvent"]>[0], params: Record<string, string | number>): boolean {
    const page = window as Window & { dataLayer?: unknown[]; gtag?: unknown };
    delete page.dataLayer;
    delete page.gtag;
    const analytics = createAnalytics({ measurementId: "G-ABCD1234", production: true, release: "1.0.0", window, document });
    analytics.initAnalytics();
    analytics.trackEvent(name, params);
    return (page.dataLayer ?? []).some((entry) => (entry as ArrayLike<unknown>)[1] === name);
  }

  it("knows every reason of the server and every number of players", () => {
    for (const reason of ["success", "unreachable", ...ROOM_ERRORS]) expect(sentBy("room_join", { way: "link", join_result: reason }), reason).toBe(true);
    for (let players = 1; players <= MAX_PLAYERS; players += 1) expect(sentBy("room_abandon", { players: String(players) })).toBe(true);
  });

  it("takes every event of the meter, and nothing with a name or a code in it", () => {
    startRace();
    joined(roomOf("playing", [person(1), person(2)]));
    now += 7 * MINUTE;
    step(view(4, "over", { ranking: [placed(1, true)] }));
    startRace();
    meter.left();
    meter.entering("create");
    joined(roomOf("lobby", [person(1)]));
    meter.left();
    expect(events()).not.toHaveLength(0);
    for (const [name, params] of events()) expect(sentBy(name, params), name).toBe(true);
    expect(sentBy("race_start", { players: "2", rematch: "no", name: "名前1" })).toBe(false);
    expect(sentBy("room_join", { way: "link", join_result: ROOM_CODE })).toBe(false);
    expect(sentBy("race_end", { players: "2", minutes_range: "12 minutes" })).toBe(false);
  });
});

describe("the room hook", () => {
  let mounted: MountedReact | undefined;
  afterEach(() => {
    mounted?.cleanup();
    vi.unstubAllGlobals();
    localStorage.clear();
  });

  it("reports the way in, the start, and leaving, and never a name or the code", async () => {
    const built = networkFromData(await loadRailwayData("", async (file) => JSON.parse(readFileSync(`public/data/${file}`, "utf8"))));
    if (!built.ok) throw new Error(built.reason);
    const { network } = built;
    vi.stubGlobal("WebSocket", new FakeRoomServer(network).WebSocket);
    let room!: RoomControls;
    const networkFor = () => network;
    mounted = mountReact(createElement(function Harness() {
      room = useRoom("https://rooms.example", network.dataVersion, networkFor, localStorage);
      return null;
    }));
    await act(async () => room.join(ROOM_CODE, "あおい", "link"));
    await act(async () => room.start());
    act(() => room.play.roll());
    await act(async () => room.leave());
    expect(events()).toEqual([
      ["room_join", { way: "link", join_result: "success" }],
      ["race_start", { players: "2", goal: "yamanote-loop", rematch: "no" }],
      ["race_leave", { players: "2", goal: "yamanote-loop", turns_range: "0000-0009" }],
    ]);
    expect(JSON.stringify(track.mock.calls)).not.toMatch(new RegExp(`あおい|${ROOM_CODE}`));
  });
});
