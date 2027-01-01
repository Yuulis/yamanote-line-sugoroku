// @vitest-environment jsdom
import { act, createElement, createRef } from "react";
import { describe, expect, it } from "vitest";
import { GameHud, type GameHudProps } from "../../src/features/game/components/GameHud";
import { TargetProgressBar } from "../../src/features/game/components/TargetProgressBar";
import { ClearScreen } from "../../src/features/game/components/ClearScreen";
import { EDITIONS } from "../../src/features/editions/registry";
import type { GameState } from "../../src/types/network";
import { buildRailwayNetwork } from "../../src/features/game/engine";
import { createPresentationResolver } from "../../src/features/game/presentationResolver";
import type { MilestoneFlash } from "../../src/features/game/progressMilestones";
import { SERVICE_ID, yamanoteInput } from "./fixtures/yamanote";
import { mountReact } from "./helpers/reactDom";
import { clearResultFor } from "./helpers/clearScreen";

const FLASH: MilestoneFlash = { key: "session:turn:10", threshold: 10 };
const PROXIMITY = { hops: 7, trend: "closer", text: "山手線まで あと7駅（近づく）" } as const;
const COLLECTION = {
  visitedStations: 4, totalStations: 1_586, riddenLines: 2, totalLines: 134,
  stationsText: "訪れた駅 4/1,586", linesText: "乗った路線 2/134",
} as const;
const CLEAR_GAME = { turn: 61, movementHistory: [], config: { startStationId: "tokyo", targetServiceId: SERVICE_ID, targetDirection: 1 } } as unknown as GameState;
const CLEAR_NETWORK = buildRailwayNetwork(yamanoteInput());
const CLEAR_PRESENTATION = createPresentationResolver(CLEAR_NETWORK);

function hudProps(overrides: Partial<GameHudProps> = {}): GameHudProps {
  return {
    title: "山手線すごろく", subtitle: "東京・関西版", headingRef: createRef<HTMLHeadingElement>(),
    station: "東京", ride: "山手線", lineBadge: { groupId: "jr-yamanote", code: "JY", color: "#80c241", name: "山手線", textColor: "#000000" },
    direction: "外回り", turn: 5, completed: 10, required: 30, saveStatus: null,
    saveStatusMessage: "未保存", canRoll: true, canSkip: false, animating: false,
    draftSelected: false, rollButtonRef: createRef<HTMLButtonElement>(), onRoll: () => undefined,
    onSkip: () => undefined, effects: [], ...overrides,
  };
}

describe("HUD progress components", () => {
  it.each([
    ["closer", "（近づく）"], ["farther", "（遠ざかる）"],
  ] as const)("shows a %s distance by fill and keeps the words for assistive technology", (trend, words) => {
    const mount = mountReact(createElement(GameHud, hudProps({ proximity: { ...PROXIMITY, trend }, collection: COLLECTION })));
    try {
      const pill = mount.container.querySelector<HTMLElement>("[data-stat=proximity]")!;
      expect(pill.previousElementSibling?.textContent).toBe("山手線まで");
      expect(pill.firstChild?.textContent).toBe("あと");
      expect(pill.textContent).toBe(`あと7駅${words}`);
      expect(pill.querySelector(".visually-hidden")?.textContent).toBe(words);
      expect(pill.classList.contains(`hud-pill--${trend}`)).toBe(true);
    } finally {
      mount.cleanup();
    }
  });

  it("leaves the distance unfilled without a trend, and shows the turn and both collection counters", () => {
    const mount = mountReact(createElement(GameHud, hudProps({ proximity: { ...PROXIMITY, trend: null }, collection: COLLECTION })));
    try {
      const pill = mount.container.querySelector<HTMLElement>("[data-stat=proximity]")!;
      expect(pill.className).toBe("hud-pill");
      expect(pill.textContent).toBe("あと7駅");
      expect(mount.container.querySelector("[data-stat=turn]")?.textContent).toBe("5");
      expect(mount.container.querySelector("[data-stat=stations]")?.textContent).toBe("4/1,586");
      expect(mount.container.querySelector("[data-stat=lines]")?.textContent).toBe("2/134");
    } finally {
      mount.cleanup();
    }
  });

  it("keeps the counters when proximity is absent, and leaves them to the menu on the compact panel", () => {
    const mount = mountReact(createElement(GameHud, hudProps({ proximity: null, collection: COLLECTION })));
    try {
      expect(mount.container.querySelector("[data-stat=proximity]")).toBeNull();
      expect(mount.container.querySelector("[data-stat=stations]")?.textContent).toBe("4/1,586");
      expect(mount.container.querySelector("[data-stat=lines]")?.textContent).toBe("2/134");
      act(() => mount.root.render(createElement(GameHud, hudProps({ compact: true, collection: COLLECTION }))));
      expect(mount.container.querySelector(".hud-numbers")).toBeNull();
    } finally {
      mount.cleanup();
    }
  });

  it("keeps the progressbar mounted while keyed flash nodes follow the milestone key", () => {
    const mount = mountReact(createElement(TargetProgressBar, { completed: 10, required: 30, milestoneFlash: FLASH }));
    try {
      const progressbar = mount.container.querySelector<HTMLElement>("[role=progressbar]");
      const firstFlash = mount.container.querySelector<HTMLElement>(".target-progress__flash");
      expect(firstFlash?.getAttribute("aria-hidden")).toBe("true");

      act(() => mount.root.render(createElement(TargetProgressBar, {
        completed: 10, required: 30, milestoneFlash: { ...FLASH },
      })));
      expect(mount.container.querySelector(".target-progress__flash")).toBe(firstFlash);
      expect(mount.container.querySelector("[role=progressbar]")).toBe(progressbar);
      expect(progressbar?.getAttribute("aria-valuenow")).toBe("10");

      act(() => mount.root.render(createElement(TargetProgressBar, {
        completed: 11, required: 30, milestoneFlash: { key: "session:turn:20", threshold: 20 },
      })));
      expect(mount.container.querySelector(".target-progress__flash")).not.toBe(firstFlash);
      expect(mount.container.querySelector("[role=progressbar]")).toBe(progressbar);
      expect(progressbar?.getAttribute("aria-valuenow")).toBe("11");
    } finally {
      mount.cleanup();
    }
  });

  it("draws one bar for a goal with more sections than the loop, with the same accessible values", () => {
    const mount = mountReact(createElement(TargetProgressBar, { completed: 45, required: 180, label: "東京メトロの踏破区間" }));
    try {
      const progressbar = mount.container.querySelector("[role=progressbar]")!;
      expect(progressbar.getAttribute("aria-label")).toBe("東京メトロの踏破区間");
      expect(progressbar.getAttribute("aria-valuetext")).toBe("45/180");
      expect(progressbar.querySelectorAll(".target-progress__segment")).toHaveLength(0);
      expect(progressbar.querySelector<HTMLElement>(".target-progress__fill")?.style.width).toBe("25%");
    } finally {
      mount.cleanup();
    }
  });

  it("omits a null flash, and at 30 replaces the distance by the goal while the full bar stays", () => {
    const mount = mountReact(createElement(GameHud, hudProps({ milestoneFlash: null })));
    try {
      expect(mount.container.querySelector(".target-progress__flash")).toBeNull();
      act(() => mount.root.render(createElement(GameHud, hudProps({ milestoneFlash: FLASH }))));
      expect(mount.container.querySelector(".target-progress__flash")).not.toBeNull();
      act(() => mount.root.render(createElement(GameHud, hudProps({
        completed: 30, milestoneFlash: FLASH, proximity: PROXIMITY, goalGuidance: { stationName: "新橋", text: "目標区間達成！ 新橋駅へ向かおう" },
      }))));
      const goal = mount.container.querySelector("[data-stat=goal-guidance]")!;
      expect(goal.querySelector("[aria-hidden=true]")?.textContent).toBe("新橋へ");
      expect(goal.querySelector(".visually-hidden")?.textContent).toBe("目標区間達成！ 新橋駅へ向かおう");
      expect(mount.container.querySelector("[data-stat=proximity]")).toBeNull();
      expect(mount.container.querySelector("[role=progressbar]")?.getAttribute("aria-valuenow")).toBe("30");
    } finally {
      mount.cleanup();
    }
  });

  it("renders both clear-screen collection totals", () => {
    const mount = mountReact(createElement(ClearScreen, {
      game: CLEAR_GAME, network: CLEAR_NETWORK, presentation: CLEAR_PRESENTATION,
      result: clearResultFor(CLEAR_GAME, CLEAR_NETWORK, CLEAR_PRESENTATION, EDITIONS[0]!.display),
      collection: COLLECTION, saveStatus: "saved",
      onPlayAgain: () => undefined, onShowTitle: () => undefined,
    }));
    try {
      const stats = mount.container.querySelector(".clear-screen__stats");
      expect(Array.from(stats?.querySelectorAll("dt") ?? []).map((item) => item.textContent)).toContain("訪れた駅");
      expect(Array.from(stats?.querySelectorAll("dt") ?? []).map((item) => item.textContent)).toContain("乗った路線");
      expect(Array.from(stats?.querySelectorAll("dd") ?? []).map((item) => item.textContent)).toContain("4/1,586");
      expect(Array.from(stats?.querySelectorAll("dd") ?? []).map((item) => item.textContent)).toContain("2/134");
    } finally {
      mount.cleanup();
    }
  });
});
