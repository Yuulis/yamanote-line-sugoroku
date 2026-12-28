// @vitest-environment jsdom
import { act, createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EditionApp } from "../../src/app/EditionApp";
import { reloadPage } from "../../src/app/reloadPage";
import { loadRailwayData } from "../../src/data/loaders";
import { networkFromData } from "../../src/features/game/networkFromData";
import type { EditionRegistry } from "../../src/features/editions/types";
import { FIXTURE_EDITION_A, fixtureFileResponses } from "./fixtures/editions";
import { dispatchReactEvent, flushReact, mountReact, type MountedReact } from "./helpers/reactDom";

vi.mock("../../src/features/map/RailwayMap", () => ({
  RailwayMap: (props: { mode?: string }) => createElement("div", {
    "data-testid": "railway-map",
    "data-mode": props.mode ?? "game",
  }, createElement("div", { className: "maplibregl-ctrl-attrib" }, "Map attribution")),
}));
vi.mock("../../src/app/reloadPage", () => ({ reloadPage: vi.fn() }));
// Pass-through spies: the timeout case awaits the real load and proves its late result is never used.
vi.mock("../../src/data/loaders", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/data/loaders")>();
  return { ...actual, loadRailwayData: vi.fn(actual.loadRailwayData) };
});
vi.mock("../../src/features/game/networkFromData", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/features/game/networkFromData")>();
  return { ...actual, networkFromData: vi.fn(actual.networkFromData) };
});

const RESPONSES = fixtureFileResponses("edition-title-states");
const EDITIONS: EditionRegistry = [FIXTURE_EDITION_A];

interface Deferred<T> {
  readonly promise: Promise<T>;
  readonly resolve: (value: T) => void;
}

function deferred<T>(): Deferred<T> {
  let resolvePromise: (value: T) => void = () => undefined;
  const promise = new Promise<T>((resolve) => { resolvePromise = resolve; });
  return { promise, resolve: resolvePromise };
}

function response(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status });
}

function installFetch(stations?: Promise<Response>): void {
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const file = String(input).split("/").at(-1) ?? "";
    if (file === "stations.json") stationSignal = init?.signal ?? undefined;
    if (file === "stations.json" && stations) return stations;
    if (file === "stations.json" && stations === undefined && failedStations) return response({}, 500);
    const body = RESPONSES[file];
    if (body === undefined) throw new Error(`Unexpected data request: ${file}`);
    return response(body);
  });
}

let mounted: MountedReact | null = null;
let failedStations = false;
let stationSignal: AbortSignal | undefined;

function renderEditionApp(): void {
  mounted = mountReact(createElement(EditionApp, {
    edition: EDITIONS[0],
    editions: EDITIONS,
    onEditionChange: vi.fn(),
    focusPicker: false,
    onPickerFocusRestored: vi.fn(),
  }));
}

function button(label: string): HTMLButtonElement | null {
  return [...(mounted?.container.querySelectorAll<HTMLButtonElement>("button") ?? [])]
    .find((candidate) => candidate.textContent?.trim() === label) ?? null;
}

function openRules(): void {
  const trigger = button("遊び方");
  if (!trigger) throw new Error("Missing 遊び方 button");
  dispatchReactEvent(trigger, new MouseEvent("click", { bubbles: true }));
}

function closeRulesWithEscape(): void {
  act(() => window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
}

beforeEach(() => {
  failedStations = false;
  stationSignal = undefined;
  localStorage.clear();
  vi.mocked(reloadPage).mockClear();
});

afterEach(() => {
  mounted?.cleanup();
  mounted = null;
  vi.useRealTimers();
  vi.unstubAllGlobals();
  localStorage.clear();
});

describe("EditionApp title states", () => {
  it("single-edition loading shows title without play actions and with rules", async () => {
    const stationResponse = deferred<Response>();
    installFetch(stationResponse.promise);
    renderEditionApp();
    await flushReact();

    expect(mounted!.container.querySelector(".title-screen")).not.toBeNull();
    expect(mounted!.container.querySelectorAll(".title-map-placeholder")).toHaveLength(0);
    expect(mounted!.container.textContent).toContain("読み込み中…");
    expect(button("はじめから")).toBeNull();
    expect(button("つづきから")).toBeNull();
    expect(button("遊び方")).not.toBeNull();
  });

  it("shows the slow-load notice at 3 seconds", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const stationResponse = deferred<Response>();
    installFetch(stationResponse.promise);
    renderEditionApp();
    await flushReact();

    act(() => vi.advanceTimersByTime(2_999));
    expect(mounted!.container.querySelector('[role="status"]')?.textContent).toBe("読み込み中…");

    act(() => vi.advanceTimersByTime(1));
    expect(mounted!.container.querySelector('[role="status"]')?.textContent)
      .toBe("大きなデータを読み込んでいます…");
  });

  it("times out at 20 seconds, aborts the fetch, and discards a late result", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const stationResponse = deferred<Response>();
    installFetch(stationResponse.promise);
    renderEditionApp();
    await flushReact();

    act(() => vi.advanceTimersByTime(19_999));
    expect(mounted!.container.querySelector('[role="status"]')?.textContent)
      .toBe("大きなデータを読み込んでいます…");
    expect(mounted!.container.textContent).not.toContain("データの読み込みがタイムアウトしました");
    expect(button("再読み込み")).toBeNull();

    act(() => vi.advanceTimersByTime(1));
    expect(mounted!.container.querySelector('[role="alert"]')?.textContent)
      .toContain("データの読み込みがタイムアウトしました");
    expect(button("再読み込み")).not.toBeNull();
    expect(stationSignal?.aborted).toBe(true);

    vi.mocked(networkFromData).mockClear();
    stationResponse.resolve(response(RESPONSES["stations.json"]));
    const lateLoad = vi.mocked(loadRailwayData).mock.results.at(-1)?.value as Promise<unknown>;
    await act(async () => { await lateLoad; });
    await flushReact();
    expect(networkFromData).not.toHaveBeenCalled();
    expect(mounted!.container.querySelector('[role="alert"]')?.textContent)
      .toContain("データの読み込みがタイムアウトしました");
    expect(mounted!.container.querySelector("[data-testid='railway-map']")).toBeNull();
  });

  it("calls reloadPage when the timeout reload button is activated", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const stationResponse = deferred<Response>();
    installFetch(stationResponse.promise);
    renderEditionApp();
    await flushReact();
    act(() => vi.advanceTimersByTime(20_000));

    expect(button("再読み込み")).not.toBeNull();
    dispatchReactEvent(button("再読み込み")!, new MouseEvent("click", { bubbles: true }));
    expect(reloadPage).toHaveBeenCalledOnce();
  });

  it("network failure preserves rules, attribution, and the error presentation", async () => {
    failedStations = true;
    installFetch();
    renderEditionApp();
    await flushReact();

    expect(mounted!.container.querySelector("[data-testid='railway-map']")?.getAttribute("data-mode")).toBe("title");
    expect(mounted!.container.querySelectorAll(".title-map-placeholder")).toHaveLength(0);
    expect(mounted!.container.querySelector(".title-screen")).not.toBeNull();
    expect(mounted!.container.querySelector(".maplibregl-ctrl-attrib")?.textContent).toBe("Map attribution");
    expect(mounted!.container.textContent).toContain("ゲームを開始できません");
    expect(mounted!.container.textContent).toContain("データの読み込みに失敗しました");
    expect(button("再読み込み")).not.toBeNull();
    expect(button("遊び方")).not.toBeNull();
    expect(button("はじめから")?.disabled).toBe(true);
  });

  it("unknown target count is omitted until network availability", async () => {
    const stationResponse = deferred<Response>();
    installFetch(stationResponse.promise);
    renderEditionApp();
    await flushReact();
    openRules();
    const goal = mounted!.container.querySelector("#title-rules-goal");
    expect(goal?.textContent).toContain("出発駅");
    expect(goal?.textContent).toContain("目標路線");
    expect(goal?.textContent).not.toMatch(/全\d+区間/);

    stationResponse.resolve(response(RESPONSES["stations.json"]));
    await flushReact();
    expect(mounted!.container.querySelector("#title-rules-goal")?.textContent).not.toMatch(/全\d+区間/);
    closeRulesWithEscape();
    await flushReact();
    openRules();
    expect(mounted!.container.querySelector("#title-rules-goal")?.textContent).toMatch(/全\d+区間/);
  });

  it("loading completion while rules are open defers the switch and restores focus", async () => {
    const stationResponse = deferred<Response>();
    installFetch(stationResponse.promise);
    renderEditionApp();
    await flushReact();
    openRules();
    stationResponse.resolve(response(RESPONSES["stations.json"]));
    await flushReact();

    expect(mounted!.container.querySelector(".title-screen__rules-screen")).not.toBeNull();
    expect(mounted!.container.querySelector("#title-rules-goal")?.textContent).not.toMatch(/全\d+区間/);
    expect(mounted!.container.querySelectorAll(".title-map-placeholder")).toHaveLength(0);
    expect(mounted!.container.querySelector(".title-screen__rules-screen h1")).not.toBeNull();
    closeRulesWithEscape();
    await flushReact();

    expect(mounted!.container.querySelector(".title-screen")).not.toBeNull();
    expect(document.activeElement?.textContent).toBe("遊び方");
  });

  it.each(["遊び方", "クレジット", "更新情報"])("keeps focus on %s when loading completes", async (label) => {
    const stationResponse = deferred<Response>();
    installFetch(stationResponse.promise);
    renderEditionApp();
    await flushReact();
    const focused = () => [...mounted!.container.querySelectorAll("button")].find(({ textContent }) => textContent?.endsWith(label))!;
    const loadingButton = focused();
    loadingButton.focus();
    stationResponse.resolve(response(RESPONSES["stations.json"]));
    await flushReact();

    expect(button("はじめから")).not.toBeNull();
    expect(loadingButton.isConnected).toBe(false);
    expect(document.activeElement).toBe(focused());
  });

  it("keeps focus on 遊び方 when loading fails or times out", async () => {
    failedStations = true;
    installFetch();
    renderEditionApp();
    button("遊び方")!.focus();
    await flushReact();
    expect(mounted!.container.querySelector('[role="alert"]')).not.toBeNull();
    expect(document.activeElement).toBe(button("遊び方"));
    mounted!.cleanup();

    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    installFetch(deferred<Response>().promise);
    renderEditionApp();
    await flushReact();
    button("遊び方")!.focus();
    act(() => vi.advanceTimersByTime(20_000));
    expect(mounted!.container.querySelector('[role="alert"]')).not.toBeNull();
    expect(document.activeElement).toBe(button("遊び方"));
  });

  it("moves no focus when none of the title's buttons had it", async () => {
    installFetch();
    renderEditionApp();
    await flushReact();
    expect(button("はじめから")).not.toBeNull();
    expect(document.activeElement).toBe(document.body);
  });

  it("defers the timeout title until loading rules close and restores focus", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const stationResponse = deferred<Response>();
    installFetch(stationResponse.promise);
    renderEditionApp();
    await flushReact();
    openRules();

    act(() => vi.advanceTimersByTime(20_000));
    expect(mounted!.container.querySelector(".title-screen__rules-screen")).not.toBeNull();
    expect(mounted!.container.textContent).not.toContain("データの読み込みがタイムアウトしました");

    closeRulesWithEscape();
    await flushReact();
    expect(mounted!.container.querySelector('[role="alert"]')?.textContent ?? "")
      .toContain("データの読み込みがタイムアウトしました");
    expect(document.activeElement?.textContent).toBe("遊び方");
  });
});
