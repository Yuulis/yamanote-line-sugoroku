// @vitest-environment jsdom
import { act, createElement, useLayoutEffect, useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildRailwayNetwork, createGame, type SavedGameState } from "../../src/features/game/engine";
import {
  countCompletedSegments,
  progressMilestonesBetween,
  segmentsBucket,
  settingsParams,
} from "../../src/features/analytics/gameAnalytics";
import type { GameSettings } from "../../src/features/game/gameSettings";
import { useGameApp, type GameAppControls } from "../../src/features/game/useGameApp";
import { multiConfig, multiServiceInput } from "./fixtures/multiService";
import { mountReact, type MountedReact } from "./helpers/reactDom";

const { trackEventMock } = vi.hoisted(() => ({ trackEventMock: vi.fn() }));

vi.mock("../../src/features/analytics/analytics", () => ({ trackEvent: trackEventMock }));

const network = buildRailwayNetwork(multiServiceInput());
const config = multiConfig();
const SAVE_KEY = "game-analytics-test";
const mounted: MountedReact[] = [];

interface HookRecorder {
  app: () => GameAppControls;
  setSettings: (settings: GameSettings) => void;
}

function mountGameAppHook(
  initialSettings: GameSettings,
  withAnalyticsContext = true,
  requiredIds: ReadonlySet<string> = new Set(),
): HookRecorder {
  let currentApp: GameAppControls;
  let updateSettings: (settings: GameSettings) => void;

  function Harness(): null {
    const [settings, setSettings] = useState(initialSettings);
    const app = withAnalyticsContext
      ? useGameApp(network, null, config, SAVE_KEY, { settings, requiredIds })
      : useGameApp(network, null, config, SAVE_KEY);
    useLayoutEffect(() => {
      currentApp = app;
      updateSettings = setSettings;
    });
    return null;
  }

  mounted.push(mountReact(createElement(Harness)));
  return {
    app: () => currentApp!,
    setSettings: (settings) => act(() => updateSettings(settings)),
  };
}

beforeEach(() => trackEventMock.mockClear());
afterEach(() => mounted.splice(0).forEach((mount) => mount.cleanup()));

describe("game analytics helpers", () => {
  it("counts only unique completed target segments", () => {
    const required = new Set(["target-a", "target-b"]);

    expect(countCompletedSegments(["target-a", "target-a", "other"], required)).toBe(1);
  });

  it("returns the largest segment bucket at each boundary", () => {
    expect(segmentsBucket(9)).toBe("0");
    expect(segmentsBucket(10)).toBe("10");
    expect(segmentsBucket(28)).toBe("25");
    expect(segmentsBucket(29)).toBe("29");
    expect(segmentsBucket(30)).toBe("29");
  });

  it("returns every crossed turn and segment threshold in one step", () => {
    expect(progressMilestonesBetween(
      { turn: 9, segments: 9 },
      { turn: 26, segments: 29 },
    )).toEqual([
      "turn_10",
      "turn_25",
      "segments_10",
      "segments_20",
      "segments_25",
      "segments_29",
    ]);
    expect(progressMilestonesBetween(
      { turn: 25, segments: 20 },
      { turn: 25, segments: 20 },
    )).toEqual([]);
    expect(progressMilestonesBetween(
      { turn: 26, segments: 21 },
      { turn: 9, segments: 9 },
    )).toEqual([]);
  });

  it("maps the follow setting to the whitelisted on/off values", () => {
    expect(settingsParams({ speedId: "fast", follow: true, presentationLevel: "important" })).toEqual({
      speed: "fast",
      follow: "on",
      presentation: "important",
    });
    expect(settingsParams({ speedId: "slow", follow: false, presentationLevel: "none" })).toEqual({
      speed: "slow",
      follow: "off",
      presentation: "none",
    });
  });
});

describe("game start analytics", () => {
  const initialSettings: GameSettings = { speedId: "slow", follow: true, presentationLevel: "all" };
  const latestSettings: GameSettings = { speedId: "fast", follow: false, presentationLevel: "important" };

  it("sends the latest settings without a segments bucket for a new game", () => {
    const recorder = mountGameAppHook(initialSettings);

    recorder.setSettings(latestSettings);
    act(() => recorder.app().newGame());

    expect(trackEventMock).toHaveBeenCalledWith("game_start", {
      mode: "new",
      speed: "fast",
      follow: "off",
      presentation: "important",
    });
  });

  it("sends the latest settings and the resumed game's segments bucket", () => {
    const requiredIds = new Set(["target-1", "target-2", "target-3", "target-4", "target-5",
      "target-6", "target-7", "target-8", "target-9", "target-10", "target-11"]);
    const recorder = mountGameAppHook(initialSettings, true, requiredIds);
    const savedGame: SavedGameState = {
      ...createGame(config, "saved-game-seed", network),
      completedSegmentIds: [...requiredIds, "unrelated-segment"],
    };

    recorder.setSettings(latestSettings);
    act(() => recorder.app().resume(savedGame));

    expect(trackEventMock).toHaveBeenCalledWith("game_start", {
      mode: "resume",
      speed: "fast",
      follow: "off",
      presentation: "important",
      segments_bucket: "10",
    });
  });

  it("keeps the legacy mode-only payload when called with four arguments", () => {
    const recorder = mountGameAppHook(latestSettings, false);

    act(() => recorder.app().newGame());

    expect(trackEventMock).toHaveBeenCalledWith("game_start", { mode: "new" });
  });
});
