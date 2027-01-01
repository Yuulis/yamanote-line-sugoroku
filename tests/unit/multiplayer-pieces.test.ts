// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import type { Map as MapLibreMap } from "maplibre-gl";
import { act, createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loadRailwayData } from "../../src/data/loaders";
import { buildGeometryIndex } from "../../src/features/game/animation/movePath";
import { platformPosition } from "../../src/features/game/engine";
import { networkFromData } from "../../src/features/game/networkFromData";
import { type OwnMovement, RivalPieces } from "../../src/features/multiplayer/components/RivalPieces";
import { type Board, companionDurationMs, groupPieces, placePieces, ridePath } from "../../src/features/multiplayer/pieces";
import type { ItemTurnRecord } from "../../src/types/network";
import { type MountedReact, mountReact } from "./helpers/reactDom";

interface FakeMarkerInstance {
  options: { element: HTMLElement; anchor: string; offset: [number, number] };
  position: [number, number];
}

const { live } = vi.hoisted(() => ({ live: new Set<unknown>() }));
vi.mock("maplibre-gl", () => ({
  Marker: class {
    position: unknown;
    constructor(readonly options: { element: HTMLElement }) {}
    setLngLat(position: unknown) { this.position = position; return this; }
    addTo(map: { host: HTMLElement }) { live.add(this); map.host.append(this.options.element); return this; }
    remove() { live.delete(this); this.options.element.remove(); return this; }
  },
}));

const data = await loadRailwayData("", async (file) => JSON.parse(readFileSync(`public/data/${file}`, "utf8")));
const built = networkFromData(data);
if (!built.ok) throw new Error(built.reason);
const { network } = built;
const geometry = buildGeometryIndex(data.geometry.ok ? data.geometry.value : undefined);

const SERVICE = "jr-yamanote";
const service = network.servicesById.get(SERVICE)!;
const [A, B, C, D] = service.stationIds as [string, string, string, string];
const at = (stationId: string) => platformPosition(network, SERVICE, stationId)!;
const segmentBetween = (from: string, to: string): string =>
  [...network.segmentsById.values()].find((segment) => segment.serviceId === SERVICE
    && ((segment.from === from && segment.to === to) || (segment.from === to && segment.to === from)))!.id;

function ride(...stationIds: string[]): ItemTurnRecord {
  return {
    kind: "item-ride", turn: 1, fromStationId: stationIds[0], toStationId: stationIds.at(-1),
    traversedSegmentIds: stationIds.slice(1).map((to, index) => segmentBetween(stationIds[index]!, to)),
    resolvedRide: { serviceId: SERVICE, direction: 1 },
  } as unknown as ItemTurnRecord;
}
/** A deadhead train over these stops; over one alone it stays there. */
const deadhead = (...stationIds: string[]) => ({
  kind: "deadhead", turn: 1, fromStationId: stationIds[0], toStationId: stationIds.at(-1),
  traversedSegmentIds: stationIds.slice(1).map((to, index) => segmentBetween(stationIds[index]!, to)), resolvedRide: null,
}) as unknown as ItemTurnRecord;

/** Everybody stands where their record ends. */
function boardWith(moves: Record<number, ItemTurnRecord>, resting: Record<number, string> = {}): Board {
  const stations: Record<string, string> = { ...resting, ...Object.fromEntries(Object.entries(moves).map(([id, record]) => [id, record.toStationId])) };
  return {
    players: Object.entries(stations).map(([id, stationId]) => ({ id: Number(id), stationId, serviceId: SERVICE, coveredSections: 0, transfers: 0 })),
    before: Object.entries(stations).map(([id, stationId]) => ({ id: Number(id), stationId: moves[Number(id)]?.fromStationId ?? stationId, serviceId: SERVICE, coveredSections: 0, transfers: 0 })),
    moves: Object.entries(moves).map(([id, record]) => ({ playerId: Number(id), record })),
  };
}
const pathsOf = (board: Board) => new Map(board.moves.map(({ playerId, record }) => [playerId, ridePath(record, network, geometry)]));

describe("the way of a piece", () => {
  it("follows the tracks in either direction", () => {
    for (const stops of [[A, B, C], [C, B, A]]) {
      const path = ridePath(ride(...stops), network, geometry);
      expect(path.map(({ fromStationId, toStationId }) => [fromStationId, toStationId])).toEqual([[stops[0], stops[1]], [stops[1], stops[2]]]);
      expect(path.some(({ points }) => points.length > 2)).toBe(true);
    }
  });

  it("follows the route of a deadhead train, and is empty when that stays where it is", () => {
    expect(ridePath(deadhead(A, B, C), network, geometry).map(({ toStationId }) => toStationId)).toEqual([B, C]);
    expect(ridePath(deadhead(A), network, geometry)).toEqual([]);
  });

  it("takes a little less time than the own one, however long that is", () => {
    const one = ridePath(ride(A, B), network, geometry);
    expect(companionDurationMs(one, 450)).toBeLessThan(1200);
    expect(companionDurationMs(Array.from({ length: 40 }, () => one[0]!), 450)).toBe(5400);
    expect(companionDurationMs([], 450)).toBe(1000);
  });
});

describe("where the pieces are", () => {
  const board = boardWith({ 2: ride(A, B), 3: deadhead(C) }, { 4: D });
  const place = (departed: boolean, arrived: boolean) => placePieces(board, [2, 3, 4], departed, () => arrived, pathsOf(board), network);

  it("keeps everybody where they were until the ride begins", () =>
    expect(place(false, false).map(({ stationId }) => stationId)).toEqual([A, C, D]));
  it("moves who rides and leaves who stays where they are", () => expect(place(true, false).map(({ stationId }) => stationId)).toEqual([null, C, D]));
  it("ends at the platforms", () => expect(place(true, true)).toEqual([
    { playerId: 2, stationId: B, position: at(B) }, { playerId: 3, stationId: C, position: at(C) }, { playerId: 4, stationId: D, position: at(D) },
  ]));
  it("shares one tag at a station and none on the way", () => {
    const piece = (playerId: number, stationId: string | null) => ({ playerId, stationId, position: at(A) });
    expect(groupPieces([piece(2, A), piece(3, null), piece(4, A), piece(5, null)]).map(({ playerIds }) => playerIds)).toEqual([[2, 4], [3], [5]]);
  });
});

describe("the tags on the map", () => {
  const PLAYERS = [{ id: 1, name: "あおい" }, { id: 2, name: "けんた" }, { id: 3, name: "<b>みお</b>" }, { id: 4, name: "そら" }]
    .map((player) => ({ ...player, presence: "here" as const }));
  const REST: OwnMovement = { held: false, riding: false, stepMs: 450, stationId: A, position: at(A) };
  const RIDING: OwnMovement = { ...REST, riding: true, stationId: null };
  const HELD: OwnMovement = { ...REST, held: true };
  let mounted: MountedReact | undefined;
  let host: HTMLElement;
  let map: MapLibreMap;

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["requestAnimationFrame", "cancelAnimationFrame", "performance"] });
    host = document.createElement("div");
    const canvas = document.createElement("canvas");
    canvas.tabIndex = 0;
    host.append(canvas);
    document.body.append(host);
    map = { host, getCanvas: () => canvas } as unknown as MapLibreMap;
  });
  afterEach(() => {
    mounted?.cleanup();
    mounted = undefined;
    host.remove();
    vi.useRealTimers();
  });

  function show(board: Board, own: OwnMovement, bubbleStationIds: string[] = [], shownMap: MapLibreMap | null = map): void {
    const element = createElement(RivalPieces, {
      map: shownMap, board, ownId: 1, players: PLAYERS, own, network, geometry, bubbleStationIds, stationName: (id) => network.stationsById.get(id)!.name,
    });
    // Not `mounted.render`, which mounts anew.
    if (mounted) { const { root } = mounted; act(() => root.render(element)); }
    else mounted = mountReact(element);
  }
  const markers = () => [...live] as FakeMarkerInstance[];
  const labels = () => [...host.querySelectorAll("button")].map((button) => button.getAttribute("aria-label"));
  const name = (stationId: string) => network.stationsById.get(stationId)!.name;
  const pass = (ms: number) => act(() => { vi.advanceTimersByTime(ms); });
  const all = boardWith({ 1: ride(A, B, C), 2: ride(A, B), 3: ride(A, B, C, D), 4: ride(A, B) });

  it("puts everybody at one station into one tag above the own piece", () => {
    show(boardWith({}, { 1: A, 2: A, 3: A, 4: A }), REST);
    expect(labels()).toEqual([`けんたさん、<b>みお</b>さん、そらさん：${name(A)}`]);
    expect(host.querySelectorAll(".piece-tag .player-mark")).toHaveLength(3);
    expect(markers()[0]).toMatchObject({ position: at(A), options: { anchor: "bottom", offset: [0, -25] } });
  });

  it("hangs below a station that has a bubble", () => {
    show(boardWith({}, { 1: A, 2: B }), REST, [B]);
    expect(markers()[0]!.options).toMatchObject({ anchor: "top", offset: [0, 8] });
  });

  it("shows the names on a press, as text, and puts them away again", () => {
    show(boardWith({}, { 1: A, 2: B, 3: B }), REST);
    const tag = host.querySelector("button")!;
    const pressed = vi.fn();
    host.addEventListener("click", pressed);
    act(() => tag.click());
    expect(tag.textContent).toBe("けんた<b>みお</b>");
    expect(pressed).not.toHaveBeenCalled();
    act(() => { document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })); });
    expect(tag.textContent).toBe("");
    act(() => tag.click());
    act(() => { document.body.dispatchEvent(new Event("pointerdown", { bubbles: true })); });
    expect(tag.textContent).toBe("");
  });

  it("waits for the own die, then lets everybody arrive before the own piece", () => {
    show(all, HELD);
    expect(labels()).toEqual([`けんたさん、<b>みお</b>さん、そらさん：${name(A)}`]);
    pass(3000);
    expect(labels()).toHaveLength(1);

    show(all, RIDING);
    expect(labels()).toEqual(["けんたさん：移動中", "<b>みお</b>さん：移動中", "そらさん：移動中"]);
    pass(150);
    const [longitude, latitude] = markers()[0]!.position;
    expect([longitude, latitude]).not.toEqual(at(A));
    pass(companionDurationMs(pathsOf(all).get(1)!, 450));
    expect(labels()).toEqual([`けんたさん、そらさん：${name(B)}`, `<b>みお</b>さん：${name(D)}`]);
  });

  it("puts everybody at their destination when the own ride is skipped", () => {
    show(all, RIDING);
    pass(100);
    show(all, { ...REST, stationId: C, position: at(C) });
    expect(labels()).toEqual([`けんたさん、そらさん：${name(B)}`, `<b>みお</b>さん：${name(D)}`]);
    const before = markers().map(({ position }) => position);
    pass(3000);
    expect(markers().map(({ position }) => position)).toEqual(before);
  });

  it("does not animate with reduced motion", () => {
    show(all, { ...RIDING, stepMs: 0 });
    expect(labels()).toEqual([`けんたさん、そらさん：${name(B)}`, `<b>みお</b>さん：${name(D)}`]);
  });

  it("rides although the own piece is relocated", () => {
    const board = boardWith({ 1: deadhead(A), 2: ride(A, B) });
    show(board, { ...REST, stationId: D, position: at(D) });
    expect(labels()).toEqual(["けんたさん：移動中"]);
    pass(1100);
    expect(labels()).toEqual([`けんたさん：${name(B)}`]);
  });

  it("stays at the destination when the next die or another speed comes", () => {
    show(all, RIDING);
    show(all, { ...RIDING, stepMs: 0 });
    show(all, RIDING);
    expect(labels()).toEqual([`けんたさん、そらさん：${name(B)}`, `<b>みお</b>さん：${name(D)}`]);
  });

  it("waits at the platform it stands on, not at that of the next ride", () => {
    const [otherService, station] = [...network.servicesById.values()].filter(({ id }) => id !== SERVICE)
      .flatMap(({ id, stationIds }) => stationIds.map((stationId) => [id, stationId] as const))
      .find(([id, stationId]) => service.stationIds.includes(stationId) && String(platformPosition(network, id, stationId)) !== String(at(stationId)))!;
    const next = service.stationIds[service.stationIds.indexOf(station) + 1] ?? service.stationIds[service.stationIds.indexOf(station) - 1]!;
    const board = boardWith({ 2: ride(station, next) }, { 1: A });
    const before = board.before.map((place) => place.id === 2 ? { ...place, serviceId: otherService } : place);
    show({ ...board, before }, HELD);
    expect(markers()[0]!.position).toEqual(platformPosition(network, otherService, station));
  });

  it("goes on riding while the map is loaded again", () => {
    show(all, RIDING);
    pass(300);
    const before = markers()[0]!.position;
    show(all, RIDING, [], null);
    expect(labels()).toEqual([]);
    show(all, RIDING);
    expect(markers()[0]!.position).toEqual(before);
    show(all, RIDING, [], null);
    pass(companionDurationMs(pathsOf(all).get(1)!, 450));
    show(all, RIDING);
    expect(labels()).toEqual([`けんたさん、そらさん：${name(B)}`, `<b>みお</b>さん：${name(D)}`]);
  });

  it("keeps the focus when the tag changes sides", () => {
    const board = boardWith({}, { 1: A, 2: B });
    show(board, REST);
    const tag = host.querySelector("button")!;
    act(() => tag.focus());
    show(board, REST, [B]);
    expect(markers()[0]!.options.anchor).toBe("top");
    expect(document.activeElement).toBe(tag);
  });

  it("gives the focus to the map when a focused tag goes", () => {
    show(boardWith({}, { 1: A, 2: B }), REST);
    act(() => host.querySelector("button")!.focus());
    show(boardWith({}, { 1: A, 2: C }), REST);
    expect(document.activeElement).toBe(map.getCanvas());
    expect(labels()).toEqual([`けんたさん：${name(C)}`]);
  });
});
