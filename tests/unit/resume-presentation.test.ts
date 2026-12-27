import { describe, expect, it } from "vitest";
import {
  beginItemTurn,
  createGame,
  createItemGame,
  playItemTurn,
  type SavedGameState,
  targetSegmentIds,
} from "../../src/features/game/engine";
import { createGoalModel } from "../../src/features/game/goalModel";
import { createPresentationResolver } from "../../src/features/game/presentationResolver";
import { ITEM_GAME_CONFIG } from "../../src/features/game/gameConfig";
import {
  buildResumePresentation,
  overwriteProgressText,
  resumeTurn,
} from "../../src/features/game/resumePresentation";
import { loadBundle } from "../e2e/fixtures/bundle";
import { itemScenario } from "../e2e/fixtures/itemScenarios";
import { LEGACY_CAPITAL_REGION_CONFIG } from "./fixtures/legacyConfig";

const { network } = await loadBundle("fixture");

const presentationNames = createPresentationResolver(network);
const goalOf = (game: SavedGameState) => createGoalModel(game.config, network, presentationNames);

describe("resume presentation", () => {
  it("plays the turn after the last completed turn", () => {
    const game = { ...createGame(LEGACY_CAPITAL_REGION_CONFIG, "resume-next", network), turn: 4 };

    expect(resumeTurn(game)).toBe(5);
    expect(buildResumePresentation(game, network, goalOf(game))).toEqual({
      title: "つづきから",
      detail: "新橋・5ターン目・踏破\u00a00/30",
      nextTurn: 5,
      stationText: "新橋",
      completedCount: 0,
      requiredCount: 30,
    });
    expect(overwriteProgressText(game)).toBe("5ターン目から再開");
  });

  it("uses pending roll turn", () => {
    const game = createItemGame(ITEM_GAME_CONFIG, "resume-pending-roll", network);
    const pending = beginItemTurn(game, { items: [] }, network).state;

    expect(pending.pending?.kind).toBe("roll");
    expect(resumeTurn(pending)).toBe(pending.pending?.turn);
    expect(buildResumePresentation(pending, network, goalOf(pending))).toMatchObject({
      title: "つづきから",
      detail: "新橋・1ターン目・踏破\u00a00/30",
      nextTurn: pending.pending?.turn,
    });
  });

  it("uses pending discard turn and arrival position", () => {
    const pendingGame = playItemTurn(itemScenario("discard", network), {}, network).state;
    if (pendingGame.pending?.kind !== "discard") throw new Error("Expected the engine-built discard decision");
    const requiredIds = new Set(targetSegmentIds(pendingGame.config, network));
    const { position } = pendingGame.pending;
    const expectedStation = network.stationsById.get(position.currentStationId)?.name ?? position.currentStationId;
    const completedCount = new Set(position.completedSegmentIds.filter((id) => requiredIds.has(id))).size;

    expect(position.currentStationId).not.toBe(pendingGame.currentStationId);
    expect(resumeTurn(pendingGame)).toBe(pendingGame.pending.turn);
    expect(buildResumePresentation(pendingGame, network, goalOf(pendingGame))).toMatchObject({
      nextTurn: pendingGame.pending.turn,
      stationText: expectedStation,
      completedCount,
      title: "つづきから",
      detail: `${expectedStation}・${pendingGame.pending.turn}ターン目・踏破\u00a0${completedCount}/${requiredIds.size}`,
    });
  });

  it("counts unique completed target segments only", () => {
    const initial = createGame(LEGACY_CAPITAL_REGION_CONFIG, "resume-progress", network);
    const required = targetSegmentIds(initial.config, network);
    const game = {
      ...initial,
      completedSegmentIds: [required[0]!, required[0]!, required[1]!, "outside-target"],
    };
    const presentation = buildResumePresentation(game, network, goalOf(game));

    expect(presentation.completedCount).toBe(2);
    expect(presentation.requiredCount).toBe(required.length);
    expect(presentation.detail).toContain(`踏破\u00a02/${required.length}`);
  });

  it("preserves the completed resume label", () => {
    const game = {
      ...createGame(LEGACY_CAPITAL_REGION_CONFIG, "resume-completed", network),
      status: "completed" as const,
      turn: 96,
    };

    expect(resumeTurn(game)).toBeNull();
    expect(buildResumePresentation(game, network, goalOf(game))).toMatchObject({
      title: "クリア結果を見る",
      detail: "96ターンでクリア",
    });
    expect(overwriteProgressText(game)).toBe("96ターンでクリア");
  });
});
