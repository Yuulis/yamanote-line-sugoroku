// @vitest-environment jsdom
import { createElement } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { buildRailwayNetwork, type SavedGameState } from "../../src/features/game/engine";
import { createPresentationResolver } from "../../src/features/game/presentationResolver";
import { createToastQueue, toastQueueReducer, type ToastInput } from "../../src/features/game/toastQueue";
import { EMPTY_RECORDS } from "../../src/features/records/playerRecords";
import { type TurnAchievementsOptions, useTurnAchievements } from "../../src/features/records/useTurnAchievements";
import { multiServiceInput } from "./fixtures/multiService";
import { mountReact, type MountedReact } from "./helpers/reactDom";

const network = buildRailwayNetwork(multiServiceInput());
const presentation = createPresentationResolver(network);

const mounted: MountedReact[] = [];
afterEach(() => { mounted.splice(0).forEach((mount) => mount.cleanup()); });

function game(stops: readonly string[], extra: object = {}): SavedGameState {
  return { status: "playing", turn: stops.length, ...extra,
    movementHistory: stops.map((toStationId) => ({ toStationId, traversedSegmentIds: [] })) } as unknown as SavedGameState;
}

function toastsFor(options: Partial<TurnAchievementsOptions>): readonly ToastInput[] {
  let toasts: readonly ToastInput[] = [];
  const Harness = (): null => {
    toasts = useTurnAchievements({ sessionId: 7, game: null, records: EMPTY_RECORDS, published: true, entryTurn: 0, network, presentation, ...options });
    return null;
  };
  mounted.push(mountReact(createElement(Harness)));
  return toasts;
}

describe("useTurnAchievements", () => {
  it("offers a toast for the turn that reached an achievement", () => {
    expect(toastsFor({ game: game(["a", "atami"]) })).toMatchObject([
      { key: "7:achievement:stop-atami", turn: 2, text: "実績：熱海で途中下車", achievement: true, sticky: false },
    ]);
  });

  it.each([
    ["before the result is on screen", { published: false }],
    ["for the turn the session was entered with", { entryTurn: 2 }],
    ["for a game that is not on record", { records: null }],
    ["outside a session", { sessionId: null }],
    ["on the clearing turn", { game: game(["a", "atami"], { status: "completed" }) }],
    ["while an item waits to be discarded", { game: game(["a", "atami"], { inventory: [], pending: { kind: "discard" }, config: { itemPolicy: {} } }) }],
    ["when a clear confirmed it before", { records: { ...EMPTY_RECORDS, achievements: { "stop-atami": "2026-12-27" } } }],
  ])("offers none %s", (_, options) => {
    expect(toastsFor({ game: game(["a", "atami"]), ...options })).toEqual([]);
  });
});

describe("achievement toasts in the queue", () => {
  const toast = (turn: number, eventIndex: number): ToastInput => (
    { key: `7:${turn}:${eventIndex}`, sessionId: 7, turn, eventIndex, text: "", tone: "neutral", sticky: false });

  it("waits for its turn on screen while later turns drop waiting item toasts", () => {
    const achievement = toastsFor({ game: game(["a", "atami"]) })[0]!;
    const first = [toast(2, 0), toast(2, 1), toast(2, 2), achievement];
    const queue = [first, [toast(3, 0)]].reduce(
      (state, inputs) => toastQueueReducer(state, { type: "enqueue", scope: 7, inputs }), createToastQueue(7));
    expect(queue.items.map(({ key }) => key)).toEqual(["7:2:0", "7:2:1", "7:achievement:stop-atami", "7:3:0"]);
  });
});
