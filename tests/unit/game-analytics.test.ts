// @vitest-environment jsdom
import { act, createElement, useLayoutEffect, useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildRailwayNetwork, createGame, type SavedGameState } from "../../src/features/game/engine";
import {
  clearParams,
  countRange,
  progressMilestonesBetween,
  segmentsBucket,
  settingsParams,
} from "../../src/features/analytics/gameAnalytics";
import { createGoalModel } from "../../src/features/game/goalModel";
import { createPresentationResolver } from "../../src/features/game/presentationResolver";
import type { GameSettings } from "../../src/features/game/gameSettings";
import { useGameApp, type GameAppControls } from "../../src/features/game/useGameApp";
import { useGameAnalytics, type UseGameAnalyticsInput } from "../../src/features/game/useGameAnalytics";
import type { GameSession } from "../../src/features/game/gameSession";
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

interface AnalyticsHookRecorder {
  setInput: (input: UseGameAnalyticsInput) => void;
  rerender: () => void;
}

const progressSegmentIds = Array.from({ length: 30 }, (_, index) => `target-${index + 1}`);

function progressGame(turn: number, completedCount: number): SavedGameState {
  return {
    ...createGame(config, "game-analytics-progress-seed", network),
    turn,
    completedSegmentIds: progressSegmentIds.slice(0, completedCount),
  };
}

function progressSession(sessionId: number, game: SavedGameState): GameSession {
  return { sessionId, game, phase: "idle", lastMove: null, animation: null };
}

function mountGameAnalyticsHook(initialInput: UseGameAnalyticsInput): AnalyticsHookRecorder {
  let updateInput: (input: UseGameAnalyticsInput) => void;
  let forceRerender: () => void;

  function Harness(): null {
    const [input, setInput] = useState(initialInput);
    const [, setRenderRevision] = useState(0);
    useGameAnalytics(input);
    useLayoutEffect(() => {
      updateInput = setInput;
      forceRerender = () => setRenderRevision((revision) => revision + 1);
    });
    return null;
  }

  mounted.push(mountReact(createElement(Harness)));
  return {
    setInput: (input) => act(() => updateInput(input)),
    rerender: () => act(() => forceRerender()),
  };
}

function countOf(required: ReadonlySet<string>): (ids: readonly string[]) => number {
  return (ids) => new Set(ids.filter((id) => required.has(id))).size;
}

const loopGoal = { kind: "loop", requiredCount: 30, completedCount: countOf(new Set(progressSegmentIds)) } as const;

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
      ? useGameApp(network, null, config, SAVE_KEY, { settings, completedCount: countOf(requiredIds) })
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
    const goal = createGoalModel(config, network, createPresentationResolver(network));
    const [first] = goal.sectionIds;

    expect(goal.completedCount([first!, first!, "other"])).toBe(1);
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
      { turn: 9, segments: 9, coverage: 0 },
      { turn: 26, segments: 29, coverage: 0 },
    )).toEqual([
      "turn_10",
      "turn_25",
      "segments_10",
      "segments_20",
      "segments_25",
      "segments_29",
    ]);
    expect(progressMilestonesBetween(
      { turn: 25, segments: 20, coverage: 0 },
      { turn: 25, segments: 20, coverage: 0 },
    )).toEqual([]);
    expect(progressMilestonesBetween(
      { turn: 26, segments: 21, coverage: 0 },
      { turn: 9, segments: 9, coverage: 0 },
    )).toEqual([]);
  });

  it("puts a count in a zero-padded range at each boundary", () => {
    expect(countRange(0, 10)).toBe("0000-0009");
    expect(countRange(9, 10)).toBe("0000-0009");
    expect(countRange(10, 10)).toBe("0010-0019");
    expect(countRange(1375, 50)).toBe("1350-1399");
  });

  it("sends each clear count with its range", () => {
    expect(clearParams({ turns: 47, moves: 183, transfers: 8 })).toEqual({
      turns: 47,
      moves: 183,
      transfers: 8,
      turns_range: "0040-0049",
      moves_range: "0150-0199",
      transfers_range: "0000-0009",
    });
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

describe("game progress analytics", () => {
  const goal = loopGoal;

  it("uses the resumed session as a baseline, then sends each newly crossed threshold once", () => {
    const recorder = mountGameAnalyticsHook({
      session: progressSession(70, progressGame(60, 21)),
      goal,
      clearVisible: false,
      presentation: undefined,
    });

    expect(trackEventMock).not.toHaveBeenCalledWith("game_progress", expect.anything());

    recorder.setInput({
      session: progressSession(70, progressGame(100, 25)),
      goal,
      clearVisible: false,
      presentation: undefined,
    });

    const progressEvents = trackEventMock.mock.calls.filter(([name]) => name === "game_progress");
    expect(progressEvents).toEqual([
      ["game_progress", { milestone: "turn_100" }],
      ["game_progress", { milestone: "segments_25" }],
    ]);
  });

  it("ignores pending discard progress, re-renders and reversals, then starts a fresh baseline for a new session", () => {
    const recorder = mountGameAnalyticsHook({
      session: progressSession(80, progressGame(9, 9)),
      goal,
      clearVisible: false,
      presentation: undefined,
    });
    const provisional = progressGame(25, 25);
    const committed = progressGame(9, 9);
    const pendingDiscardGame = {
      ...committed,
      pending: { kind: "discard", position: provisional },
    } as unknown as SavedGameState;

    recorder.setInput({
      session: progressSession(80, pendingDiscardGame),
      goal,
      clearVisible: false,
      presentation: undefined,
    });
    recorder.rerender();
    expect(trackEventMock.mock.calls.filter(([name]) => name === "game_progress")).toEqual([]);

    recorder.setInput({
      session: progressSession(80, progressGame(10, 10)),
      goal,
      clearVisible: false,
      presentation: undefined,
    });
    recorder.setInput({
      session: progressSession(80, progressGame(8, 8)),
      goal,
      clearVisible: false,
      presentation: undefined,
    });
    recorder.setInput({
      session: progressSession(80, progressGame(15, 15)),
      goal,
      clearVisible: false,
      presentation: undefined,
    });
    expect(trackEventMock.mock.calls.filter(([name]) => name === "game_progress")).toEqual([
      ["game_progress", { milestone: "turn_10" }],
      ["game_progress", { milestone: "segments_10" }],
    ]);

    recorder.setInput({
      session: progressSession(81, progressGame(24, 24)),
      goal,
      clearVisible: false,
      presentation: undefined,
    });
    recorder.setInput({
      session: progressSession(81, progressGame(25, 25)),
      goal,
      clearVisible: false,
      presentation: undefined,
    });
    expect(trackEventMock.mock.calls.filter(([name]) => name === "game_progress")).toEqual([
      ["game_progress", { milestone: "turn_10" }],
      ["game_progress", { milestone: "segments_10" }],
      ["game_progress", { milestone: "turn_25" }],
      ["game_progress", { milestone: "segments_25" }],
    ]);
  });
});

describe("goal analytics", () => {
  it("reports turns and the covered share, but not the lap's section steps, for an operator goal", () => {
    const goal = { ...loopGoal, kind: "coverage", requiredCount: 40 } as const;
    const input = { goal, goalId: "tokyo-metro", clearVisible: false, presentation: undefined };
    const recorder = mountGameAnalyticsHook({ ...input, session: progressSession(91, progressGame(0, 0)) });
    recorder.setInput({ ...input, session: progressSession(91, progressGame(9, 19)) });
    recorder.setInput({ ...input, session: progressSession(91, progressGame(10, 30)) });
    const cleared = { ...progressGame(10, 30), status: "completed" } as SavedGameState;
    recorder.setInput({ ...input, session: progressSession(91, cleared), clearVisible: true });

    expect(trackEventMock.mock.calls).toEqual([
      ["game_progress", { goal: "tokyo-metro", milestone: "coverage_25" }],
      ["game_progress", { goal: "tokyo-metro", milestone: "turn_10" }],
      ["game_progress", { goal: "tokyo-metro", milestone: "coverage_50" }],
      ["game_progress", { goal: "tokyo-metro", milestone: "coverage_75" }],
      ["game_clear", { goal: "tokyo-metro", ...clearParams({ turns: 10, moves: 0, transfers: 0 }) }],
    ]);
  });
});

describe("game clear analytics", () => {
  it("sends the committed game summary once when clear becomes visible", () => {
    const game = { ...progressGame(23, 30), status: "completed" } as SavedGameState;
    const recorder = mountGameAnalyticsHook({
      session: progressSession(90, progressGame(22, 30)),
      goal: loopGoal,
      clearVisible: false,
      presentation: undefined,
    });

    recorder.setInput({
      session: progressSession(90, game),
      goal: loopGoal,
      clearVisible: true,
      presentation: undefined,
    });
    recorder.rerender();
    recorder.setInput({
      session: progressSession(90, { ...game }),
      goal: loopGoal,
      clearVisible: true,
      presentation: undefined,
    });

    expect(trackEventMock.mock.calls.filter(([name]) => name === "game_clear")).toEqual([
      ["game_clear", clearParams({ turns: 23, moves: 0, transfers: 0 })],
    ]);
  });

  it("does not send the clear again when the result of a cleared save is reopened", () => {
    const game = { ...progressGame(23, 30), status: "completed" } as SavedGameState;
    mountGameAnalyticsHook({
      session: progressSession(91, game),
      goal: loopGoal,
      clearVisible: true,
      presentation: undefined,
    });

    expect(trackEventMock).not.toHaveBeenCalled();
  });
});
