// @vitest-environment jsdom
// Every screen of a game whose goal is an operator (Issue #239), played on the shipped network. The loop's own
// screens are covered by their component tests; here nothing may fall back to the loop's words or counts.
import { readFileSync } from "node:fs";
import { act, createElement } from "react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { GameApp } from "../../src/app/GameApp";
import { loadRailwayData } from "../../src/data/loaders";
import { EDITIONS } from "../../src/features/editions/registry";
import type { Edition } from "../../src/features/editions/types";
import { createItemGame, playItemTurn, serializeGame, type SavedGameState } from "../../src/features/game/engine";
import { deriveClearResult } from "../../src/features/game/clearResult";
import { createGoalModel } from "../../src/features/game/goalModel";
import { buildGeometryIndex } from "../../src/features/game/animation/movePath";
import { networkFromData } from "../../src/features/game/networkFromData";
import { createPresentationResolver } from "../../src/features/game/presentationResolver";
import { buildRouteImageInput } from "../../src/features/game/routeImageInput";
import type { GameConfig, ItemGameState } from "../../src/types/network";
import { operatorGoalConfig } from "./fixtures/coverageGoal";
import { seedFirstPlayGuide, seedFirstTurnNotice } from "./helpers/notices";
import { dispatchReactEvent, type MountedReact, mountReact } from "./helpers/reactDom";

const { mapProps } = vi.hoisted(() => ({ mapProps: vi.fn() }));
vi.mock("../../src/features/map/RailwayMap", () => ({ RailwayMap: (props: object) => {
  mapProps(props);
  return createElement("div");
} }));

const SOTETSU_SECTIONS = 26;
const LOOP_WORDS = /山手線|外回り|全30|新橋/;
const TURN_CAP = 2000;
/** The shipped network is slow to draw when the whole suite runs at once. */
const TEST_TIMEOUT_MS = 20_000;

const data = await loadRailwayData("", async (file) => JSON.parse(readFileSync(`public/data/${file}`, "utf8")));
const loop = networkFromData(data);
if (!loop.ok) throw new Error(loop.reason);
const config = operatorGoalConfig(loop.network, "相模鉄道", "yokohama");
const built = networkFromData(data, config);
if (!built.ok) throw new Error(built.reason);
const { network } = built;
const presentation = createPresentationResolver(network, data.manifest.ok ? data.manifest.value.uiPresentation : undefined);
const goal = createGoalModel(config, network, presentation);
const edition: Edition = { ...EDITIONS[0], config, saveKey: "coverage-goal-screens" };

/** The settled states of one game without items, from the first turn to the clear. */
function playThrough(gameConfig: GameConfig): readonly ItemGameState[] {
  const policy = { ...gameConfig.itemPolicy!, dropChancePerMille: 0 };
  const states = [createItemGame({ ...gameConfig, itemPolicy: policy }, "coverage-screens", network)];
  while (states.at(-1)!.status === "playing" && states.length < TURN_CAP) {
    states.push(playItemTurn(states.at(-1)!, {}, network).state);
  }
  return states;
}

const states = playThrough(config);
const cleared = states.at(-1)!;
const beforeClear = states.at(-2)!;
let mounted: MountedReact | undefined;

function open(game: SavedGameState | null): HTMLElement {
  const savedEdition = game === null ? edition : { ...edition, config: game.config };
  if (game !== null) localStorage.setItem(edition.saveKey, serializeGame(game));
  mounted = mountReact(createElement(GameApp, {
    data, network, edition: savedEdition,
    picker: { editions: EDITIONS, editionId: edition.id, onEditionChange: vi.fn(), focusPicker: false, onPickerFocusRestored: vi.fn() },
  }));
  return mounted.container;
}

function click(container: HTMLElement, label: string): void {
  const button = [...container.querySelectorAll("button")]
    .find((entry) => `${entry.getAttribute("aria-label") ?? ""}${entry.textContent}`.includes(label));
  if (!button) throw new Error(`Missing button: ${label}`);
  dispatchReactEvent(button, new MouseEvent("click", { bubbles: true }));
}

/** Text and accessible names on screen, without the product's name and the list of every line in the settings. */
function words(container: HTMLElement): string {
  const copy = container.cloneNode(true) as HTMLElement;
  copy.querySelector(".game-panel__menu")?.remove();
  const labels = [...copy.querySelectorAll("*")].flatMap((element) =>
    ["aria-label", "title", "aria-valuetext"].map((name) => element.getAttribute(name) ?? ""));
  return [copy.textContent ?? "", ...labels].join("\n").replaceAll("山手線すごろく", "");
}

beforeAll(() => {
  for (const name of ["show", "showModal"]) {
    Object.defineProperty(HTMLDialogElement.prototype, name, { configurable: true,
      value(this: HTMLDialogElement): void { this.setAttribute("open", ""); } });
  }
  Object.defineProperty(HTMLDialogElement.prototype, "close", { configurable: true,
    value(this: HTMLDialogElement): void { this.removeAttribute("open"); } });
});
beforeEach(() => {
  // Reduced motion publishes a turn's result at once.
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: query.includes("prefers-reduced-motion"), media: query, addEventListener: vi.fn(), removeEventListener: vi.fn(),
  }));
  seedFirstTurnNotice(localStorage);
});
afterEach(() => {
  mounted?.cleanup();
  mounted = undefined;
  localStorage.clear();
  mapProps.mockClear();
  vi.unstubAllGlobals();
});

describe("a game that covers an operator", { timeout: TEST_TIMEOUT_MS }, () => {
  it("starts with the operator's goal in the first hint", () => {
    const container = open(null);
    click(container, "はじめから");
    expect(container.querySelector(".first-play-hint")?.textContent)
      .toContain(`相鉄の全${SOTETSU_SECTIONS}区間を踏破するとクリアです。`);
    expect(words(container)).not.toMatch(LOOP_WORDS);
  });

  it("shows progress, distance and what is left in the operator's terms", () => {
    seedFirstPlayGuide(localStorage);
    const game = states.find((state) => goal.completedCount(state.completedSegmentIds) >= 5
      && !presentation.serviceName(state.currentServiceId).includes("山手線"))!;
    const completed = goal.completedCount(game.completedSegmentIds);
    const container = open(game);
    expect(container.textContent).toContain(`踏破\u00a0${completed}/${SOTETSU_SECTIONS}`);
    click(container, "つづきから");

    const bar = container.querySelector("[role=progressbar]")!;
    expect(bar.getAttribute("aria-label")).toBe("相鉄の踏破区間");
    expect(bar.getAttribute("aria-valuetext")).toBe(`${completed}/${SOTETSU_SECTIONS}`);
    const remaining = container.querySelector('section[aria-label="相鉄の未踏破区間"]')!;
    expect(remaining.querySelector("h2")?.textContent).toBe(`相鉄の未踏破区間（${SOTETSU_SECTIONS - completed}）`);
    expect(remaining.querySelectorAll(".remaining-line").length).toBeGreaterThan(1);
    expect(remaining.textContent).toContain(" ↔ ");
    expect(mapProps.mock.calls.at(-1)?.[0].goalStationId).toBeNull();
    expect(words(container)).not.toMatch(LOOP_WORDS);
  });

  it("clears on the last section and says so, without a return to the start", () => {
    seedFirstPlayGuide(localStorage);
    const container = open(beforeClear);
    click(container, "つづきから");
    act(() => click(container, "サイコロを振る"));

    const screen = container.querySelector(".clear-screen")!;
    expect(screen.querySelector(".clear-screen__summary")?.textContent).toBe(`相鉄の全${SOTETSU_SECTIONS}区間を踏破しました。`);
    expect(screen.querySelector(".clear-screen__head-mark")?.textContent).toBe(`全${SOTETSU_SECTIONS}区間踏破`);
    expect(screen.textContent).not.toContain("に戻りました");
    expect(screen.textContent).not.toMatch(/以外）|全30/);
    expect(mapProps.mock.calls.at(-1)?.[0].goalStationId).toBeNull();
  });

  it("shares the operator, the count and both ends of the route", () => {
    expect(cleared.status).toBe("completed");
    const geometry = buildGeometryIndex(data.geometry.ok ? data.geometry.value : undefined);
    const { display } = edition;
    const result = deriveClearResult({ game: cleared, network, geometry, presentation, display });
    expect(result.shareText.split("\n")[0]).toBe("山手線すごろく 東京・関西版を相鉄全線踏破でクリア！");
    const input = buildRouteImageInput({ game: cleared, result, network, presentation, display,
      railwayCredit: { source: "test", licenseName: "test", licenseUrl: null } })!;
    expect(input).toMatchObject({
      headline: "相鉄", mark: { label: `全${SOTETSU_SECTIONS}区間`, value: "踏破" }, outcome: "クリア！", goalName: "横浜",
      finishName: `クリア：${presentation.stationName(cleared.currentStationId)}`,
    });
    expect(input.targetLine).toMatchObject({ code: null, color: null });
  });
});
