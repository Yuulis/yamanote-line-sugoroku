// @vitest-environment jsdom
// Choosing a goal on the title screen (Issue #239), on the shipped data: what changes and what must stay.
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../../src/app/App";
import { goalChoiceKey, startChoiceKey } from "../../src/features/editions/goalChoice";
import { EDITIONS } from "../../src/features/editions/registry";
import { RECORDS_STORAGE_KEY } from "../../src/features/records/recordsStore";
import { seedFirstPlayGuide, seedFirstTurnNotice } from "./helpers/notices";
import { dispatchReactEvent, flushReact, type MountedReact, mountReact } from "./helpers/reactDom";

const { mapProps } = vi.hoisted(() => ({ mapProps: vi.fn() }));
vi.mock("../../src/features/map/RailwayMap", () => ({ RailwayMap: (props: object) => {
  mapProps(props);
  return createElement("div");
} }));

/** The shipped data takes a while to load when the whole suite runs at once. */
const LOAD_TIMEOUT_MS = 15_000;
const TEST_TIMEOUT_MS = 20_000;
const edition = EDITIONS[0];
const goalOf = (id: string) => edition.goals!.find((goal) => goal.id === id)!;
const LOOP = goalOf("yamanote-loop");
const SOTETSU = goalOf("sotetsu");
const files = new Map<string, unknown>();
let mounted: MountedReact | undefined;
const fetchFile = vi.fn(async (input: RequestInfo | URL) => {
  const file = String(input).split("/").at(-1)!;
  if (!files.has(file)) files.set(file, JSON.parse(readFileSync(`public/data/${file}`, "utf8")));
  return { ok: true, json: async () => files.get(file) };
});

beforeEach(() => {
  localStorage.clear();
  seedFirstPlayGuide(localStorage);
  seedFirstTurnNotice(localStorage);
  vi.stubGlobal("fetch", fetchFile);
  fetchFile.mockClear();
  mapProps.mockClear();
});
afterEach(() => {
  mounted?.cleanup();
  mounted = undefined;
  vi.unstubAllGlobals();
});

async function open(): Promise<HTMLElement> {
  mounted = mountReact(createElement(App));
  await vi.waitFor(async () => {
    await flushReact();
    if (!buttons("はじめから").length) throw new Error("still loading");
  }, { timeout: LOAD_TIMEOUT_MS });
  return mounted.container;
}

function buttons(label: string): HTMLButtonElement[] {
  return [...mounted!.container.querySelectorAll("button")].filter(({ textContent }) => textContent?.includes(label));
}

function click(label: string): void {
  dispatchReactEvent(buttons(label)[0]!, new MouseEvent("click", { bubbles: true }));
}

function picker(): HTMLSelectElement {
  return mounted!.container.querySelector<HTMLSelectElement>(".goal-picker select")!;
}

function choose(goalId: string): void {
  picker().value = goalId;
  dispatchReactEvent(picker(), new Event("change", { bubbles: true }));
}

const startPicker = () => mounted!.container.querySelector<HTMLSelectElement>(".title-ticket__start select");

function chooseStart(stationId: string): void {
  startPicker()!.value = stationId;
  dispatchReactEvent(startPicker()!, new Event("change", { bubbles: true }));
}

const lastMapProps = () => mapProps.mock.calls.at(-1)![0] as Record<string, unknown>;
const ticketText = () => mounted!.container.querySelector(".title-ticket__journey")!.textContent;

describe("goal switching", { timeout: TEST_TIMEOUT_MS }, () => {
  it("lists every goal with its length, the lap first", async () => {
    await open();
    expect(picker().labels![0]!.textContent).toBe("目標");
    expect([...picker().options].slice(0, 5).map(({ text }) => text)).toEqual(["山手線一周（約100ターン）",
      "東西の環状線（約110ターン）", "大阪環状線一周（約80ターン）", "新快速（約110ターン）", "東京メトロ（約320ターン）"]);
    expect(picker().value).toBe(LOOP.id);
    expect(ticketText()).toBe("スタート 新橋ゴール 新橋山手線 外回り 全30区間");
  });

  it("reprints the ticket and redraws the goal without loading or rebuilding the map", async () => {
    await open();
    const before = lastMapProps();
    const requests = fetchFile.mock.calls.length;
    picker().focus();
    choose(SOTETSU.id);
    expect(ticketText()).toBe("スタート 横浜ゴール 全線どちら向きも 全26区間");
    expect(document.activeElement).toBe(picker());
    const after = lastMapProps();
    expect(after.goalTrack).toBe(SOTETSU.config.coverServiceIds);
    expect(after.startStationId).toBe("yokohama");
    // A change to any of these builds the map anew.
    for (const key of ["data", "presentation", "targetServiceId"]) expect(after[key]).toBe(before[key]);
    expect(fetchFile).toHaveBeenCalledTimes(requests);
    choose(LOOP.id);
    expect(lastMapProps().goalTrack).toBe(before.goalTrack);
  });

  it("keeps one game per goal and shows the last goal after a reload", async () => {
    await open();
    click("はじめから");
    click("メニュー");
    click("タイトル");
    const loopSave = localStorage.getItem(LOOP.saveKey);
    expect(loopSave).not.toBeNull();
    expect(buttons("つづきから")).toHaveLength(1);

    choose(SOTETSU.id);
    expect(buttons("つづきから")).toHaveLength(0);
    click("はじめから");
    expect(mounted!.container.textContent).toContain("踏破した区間0/26");
    expect(localStorage.getItem(SOTETSU.saveKey)).not.toBeNull();
    expect(localStorage.getItem(LOOP.saveKey)).toBe(loopSave);
    mounted!.cleanup();

    await open();
    expect(picker().value).toBe(SOTETSU.id);
    expect(buttons("つづきから")).toHaveLength(1);
    choose(LOOP.id);
    expect(buttons("つづきから")).toHaveLength(1);
  });

  it("plays a lap of the Osaka Loop in its own words, drawn as a line of its own colour", async () => {
    await open();
    const before = lastMapProps();
    choose("osaka-loop");
    expect(ticketText()).toBe("スタート 大阪ゴール 大阪外回り 全19区間");
    expect(lastMapProps().goalTrack).toEqual(["jrw-osaka-loop"]);
    expect(lastMapProps().targetServiceId).toBe(before.targetServiceId);
    click("はじめから");
    const game = mounted!.container.cloneNode(true) as HTMLElement;
    // The settings there list every line.
    game.querySelector(".game-panel__menu")?.remove();
    expect(game.textContent).toContain("踏破した区間0/19");
    expect(game.textContent!.replaceAll("山手線すごろく", "")).not.toMatch(/山手線|新橋|全30/);
  });

  it("offers both loops from Osaka or Shimbashi, and remembers the choice", async () => {
    await open();
    expect(startPicker()).toBeNull();
    choose("both-loops");
    const before = lastMapProps();
    expect(startPicker()!.labels![0]!.textContent).toBe("スタート");
    expect([...startPicker()!.options].map(({ text }) => text)).toEqual(["大阪", "新橋"]);
    expect(startPicker()!.value).toBe("osaka");
    startPicker()!.focus();
    chooseStart("shimbashi");
    expect(document.activeElement).toBe(startPicker());
    expect(lastMapProps().startStationId).toBe("shimbashi");
    for (const key of ["data", "presentation", "targetServiceId", "goalTrack"]) expect(lastMapProps()[key]).toBe(before[key]);
    choose(SOTETSU.id);
    expect(startPicker()).toBeNull();
    expect(lastMapProps().startStationId).toBe("yokohama");
    mounted!.cleanup();

    localStorage.setItem(goalChoiceKey(edition.id), "both-loops");
    await open();
    expect(startPicker()!.value).toBe("shimbashi");
  });

  it("keeps one game for both starts and goes on from where it began", async () => {
    const { saveKey } = goalOf("both-loops");
    const savedStart = () => (JSON.parse(localStorage.getItem(saveKey)!) as { config: { startStationId: string } }).config.startStationId;
    await open();
    choose("both-loops");
    chooseStart("shimbashi");
    click("はじめから");
    expect(savedStart()).toBe("shimbashi");
    click("メニュー");
    click("タイトル");
    chooseStart("osaka");
    expect(buttons("つづきから")).toHaveLength(1);
    mounted!.cleanup();

    // Read from storage this time, under the rules of the other start.
    await open();
    expect(startPicker()!.value).toBe("osaka");
    expect(buttons("つづきから")).toHaveLength(1);
    click("つづきから");
    expect(savedStart()).toBe("shimbashi");
    expect(localStorage.getItem(startChoiceKey(edition.id))).toBe("shimbashi");
    click("メニュー");
    click("タイトル");
    expect(startPicker()!.value).toBe("shimbashi");
    chooseStart("osaka");
    click("はじめから");
    expect(savedStart()).toBe("osaka");
  });

  it("starts from the lap when the remembered goal no longer exists", async () => {
    localStorage.setItem(goalChoiceKey(edition.id), "gone");
    await open();
    expect(picker().value).toBe(LOOP.id);
  });

  it("shows the best of the chosen goal and lists the other cleared ones", async () => {
    const best = (clears: number, bestTurns: number) => ({ clears, bestTurns, lastClear: null });
    localStorage.setItem(RECORDS_STORAGE_KEY, JSON.stringify({ version: 1, segmentIds: [], achievements: {}, bests: {
      [`${edition.id}/${LOOP.config.rulesetVersion}`]: best(3, 64),
      [`${edition.id}:${SOTETSU.id}/${SOTETSU.config.rulesetVersion}`]: best(1, 41),
    } }));
    const container = await open();
    choose(SOTETSU.id);
    click("記録");
    expect(container.querySelector("#records-bests")!.textContent).toBe("自己記録相鉄");
    expect(container.querySelector(".records-screen__bests")!.textContent).toBe("最短ターン数41ターンクリア回数1回");
    expect([...container.querySelectorAll(".records-screen__other-goals li")].map(({ textContent }) => textContent))
      .toEqual(["山手線一周最短64ターン・3回"]);
  });
});
