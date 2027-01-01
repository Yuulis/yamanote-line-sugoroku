import { beforeAll, describe, expect, it } from "vitest";
import { ITEM_GAME_CONFIG } from "../../src/features/game/gameConfig";
import { createItemGame, type RailwayNetwork, type SavedGameState } from "../../src/features/game/engine";
import { createPresentationResolver, type PresentationResolver } from "../../src/features/game/presentationResolver";
import {
  achievedByLatestTurn, achievementNames, ACHIEVEMENTS, metAchievementIds,
} from "../../src/features/records/achievements";
import { coverageId, deriveCoverage } from "../../src/features/records/coverage";
import { loadBundle } from "../e2e/fixtures/bundle";
import type { ItemEvent, ItemTurnRecord } from "../../src/types/network";

let network: RailwayNetwork;
let presentation: PresentationResolver;
beforeAll(async () => {
  const bundle = await loadBundle("real");
  if (!bundle.data.manifest.ok) throw new Error("manifest failed to load");
  network = bundle.network;
  presentation = createPresentationResolver(network, bundle.data.manifest.value.uiPresentation);
});

interface Turn { readonly to?: string; readonly segments?: readonly string[]; readonly events?: readonly ItemEvent[] }

/** A game with the parts of its history that achievements read. */
function game(turns: readonly Turn[], status: "playing" | "completed" = "playing", turn = turns.length): SavedGameState {
  const movementHistory = turns.map(({ to = "shimbashi", segments = [], events = [] }, index) => (
    { turn: index + 1, toStationId: to, traversedSegmentIds: [...segments], itemEvents: [...events] } as unknown as ItemTurnRecord));
  return { ...createItemGame(ITEM_GAME_CONFIG, "achievements", network), status, turn, movementHistory };
}

function met(state: SavedGameState | null, { clears = 0, segmentIds = [] as readonly string[] } = {}): string[] {
  return metAchievementIds({ clears, network, game: state, coverage: deriveCoverage(segmentIds.map(coverageId), network, presentation) });
}

function segmentsOf(match: (serviceId: string, operator: string) => boolean): string[] {
  return [...network.segmentsById.values()]
    .filter(({ serviceId }) => match(serviceId, network.servicesById.get(serviceId)!.operator!)).map(({ id }) => id);
}

const harmful = (item: string): ItemEvent => ({ type: "harmful-scheduled", item, effect: item } as unknown as ItemEvent);
const HARMFUL = ["delay", "suspension", "detour", "oversleep"].map(harmful);
const CONSUMED = { type: "consumed", item: { id: "i", kind: "double" } } as const;

describe("achievements", () => {
  it("has 23 with their own id and name", () => {
    expect(ACHIEVEMENTS).toHaveLength(23);
    expect(new Set(ACHIEVEMENTS.map(({ id }) => id)).size).toBe(23);
    expect(new Set(ACHIEVEMENTS.map(({ name }) => name)).size).toBe(23);
  });

  it("can all be reached with the shipped lines", () => {
    const everything = [...network.segmentsById.keys()];
    const quick = met(game([{ segments: everything }, ...[...network.stationsById.keys()].map((to) => ({ to }))], "completed", 20),
      { clears: 10, segmentIds: everything });
    const slow = met(game([{ events: HARMFUL }], "completed", 200));
    expect(new Set([...quick, ...slow])).toEqual(new Set(ACHIEVEMENTS.map(({ id }) => id)));
  });

  it("gives nothing for a lap when another goal is cleared", () => {
    const lap = game([{}], "completed", 20);
    const covered = { ...lap, config: { ...lap.config, coverServiceIds: ["sotetsu-main"] } } as SavedGameState;
    expect(met(lap)).toEqual(["within-50-turns", "within-20-turns", "no-items-used"]);
    expect(met(covered)).toEqual([]);
    expect(met({ ...covered, turn: 200 })).toEqual([]);
    const osakaLap = { ...lap, config: { ...lap.config, targetServiceId: "jrw-osaka-loop" } } as SavedGameState;
    expect(met(osakaLap)).toEqual([]);
  });

  it("needs nothing less than its condition", () => {
    expect(met(null)).toEqual([]);
    expect(met(null, { clears: 9 })).toEqual(["first-clear"]);
    expect(met(game([{ events: HARMFUL.slice(1) }, { events: [CONSUMED] }], "completed", 199))).toEqual([]);
    expect(met(game([], "completed", 51))).toEqual(["no-items-used"]);
    expect(met(game([], "completed", 50))).toEqual(["within-50-turns", "no-items-used"]);
    expect(met(game([], "playing", 10))).toEqual([]);
  });

  it("asks for a stop at the end of a turn, not for passing through", () => {
    const intoAtami = [...network.segmentsById.values()].find(({ to }) => to === "atami")!;
    expect(met(game([{ segments: [intoAtami.id] }]))).toEqual([]);
    expect(met(game([{ segments: [intoAtami.id], to: "atami" }]))).toEqual(["stop-atami"]);
  });

  it("asks for a whole line, loop and Hikarigaoka for the Oedo Line, and every line of an operator", () => {
    expect(met(null, { segmentIds: segmentsOf((id) => id === "toei-oedo").filter((id) => id.startsWith("toei-oedo-loop:")) })).toEqual([]);
    expect(met(null, { segmentIds: segmentsOf((id) => id.startsWith("toei-oedo")) })).toEqual(["line-oedo"]);
    expect(met(null, { segmentIds: segmentsOf((_, operator) => operator === "東京都交通局") })).toEqual(["line-oedo", "operator-toei"]);
    // The subway alone is enough: the tram and the guideway line of the same operator are not part of it.
    expect(met(null, { segmentIds: segmentsOf((id) => id.startsWith("toei-")) })).toEqual(["line-oedo", "operator-toei"]);
    expect(met(null, { segmentIds: segmentsOf((id) => ["toden-arakawa", "nippori-toneri"].includes(id)) })).toEqual([]);
    expect(met(null, { segmentIds: segmentsOf((_, operator) => operator === "東京地下鉄") })).toEqual(["operator-metro"]);
  });

  it("asks for eight operators within one game", () => {
    const firstOf = [...new Map([...network.segmentsById.values()]
      .map(({ id, serviceId }) => [network.servicesById.get(serviceId)!.operator, id])).values()];
    expect(met(game([{ segments: firstOf.slice(0, 7) }]))).toEqual([]);
    expect(met(game([{ segments: firstOf.slice(0, 4) }, { segments: firstOf.slice(4, 8) }]))).toEqual(["operators-8"]);
  });

  it("names them in the order shown and skips unknown ids", () => {
    expect(achievementNames(["stop-choshi", "gone", "first-clear"])).toEqual(["はじめての一周", "銚子で途中下車"]);
  });

  it("tells the condition of a hidden one with its name", () => {
    expect(achievementNames(["over-200-turns"])).toEqual(["果てしない一周（200ターン以上かけて山手線一周をクリアする）"]);
  });
});

describe("achievedByLatestTurn", () => {
  const nothing = { clears: 0, segmentIds: [], achievedIds: new Set<string>() };
  const ids = (state: SavedGameState, records = nothing): string[] =>
    achievedByLatestTurn(state, records, network, presentation).map(({ id }) => id);

  it("names what the last turn reached, once", () => {
    expect(ids(game([{}, { to: "atami" }]))).toEqual(["stop-atami"]);
    expect(ids(game([{ to: "atami" }, {}]))).toEqual([]);
    expect(ids(game([{ to: "atami" }, { to: "atami" }]))).toEqual([]);
    expect(ids(game([]))).toEqual([]);
  });

  it("leaves out what a clear already confirmed", () => {
    expect(ids(game([{ to: "atami" }]), { ...nothing, achievedIds: new Set(["stop-atami"]) })).toEqual([]);
  });

  it("adds the running game to the lines covered so far", () => {
    const oedo = segmentsOf((id) => id.startsWith("toei-oedo"));
    // Either direction is enough: leave out one segment both ways.
    const missing = coverageId(oedo[0]!);
    const segmentIds = oedo.map(coverageId).filter((id) => id !== missing);
    expect(ids(game([{ segments: [oedo[0]!] }]), { ...nothing, segmentIds: segmentIds as never[] })).toEqual(["line-oedo"]);
  });

  it("never names one that needs the clear itself", () => {
    expect(ids(game(Array.from({ length: 200 }, () => ({}))), { ...nothing, clears: 9 })).toEqual([]);
  });
});
