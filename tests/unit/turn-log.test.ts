import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { DiceFaceIcon } from "../../src/features/game/components/DiceFaceIcon";
import { TurnLogSummary } from "../../src/features/game/components/TurnLogSummary";
import type { LastMove } from "../../src/features/game/gameSession";
import { turnLogRoll } from "../../src/features/game/turnLog";
import type { TurnMomentDisplay } from "../../src/features/game/turnMomentPresentation";
import type { ItemRideRecord } from "../../src/types/network";

function lastMove(overrides: Partial<LastMove> = {}): LastMove {
  return {
    roll: 4, unusedPips: 0, stopReason: "completed", stopStationId: "a", serviceId: "line", direction: 1,
    endpointKind: null, landing: null, ...overrides,
  } as LastMove;
}

function itemMove(overrides: Partial<ItemRideRecord> = {}): LastMove {
  const itemRecord = {
    kind: "item-ride", rawRoll: 4, effectiveFace: 4, adjustment: null, reroll: null, movementMode: "normal", pips: 4, hopBudget: 4,
    physicalHops: 5, unusedPips: 0, stopReason: "completed", command: { items: [] }, ...overrides,
  } as unknown as ItemRideRecord;
  return lastMove({ itemRecord });
}

describe("turnLogRoll", () => {
  it("has no die before the first roll and on a deadhead turn", () => {
    expect(turnLogRoll(null)).toEqual({ faces: [], modifier: null, note: "—" });
    expect(turnLogRoll(lastMove({ roll: null, stopReason: "relocation" })))
      .toEqual({ faces: [], modifier: null, note: "回送（サイコロなし）" });
  });

  it("shows the rolled die alone, also when a classic move did not use every pip", () => {
    expect(turnLogRoll(lastMove())).toEqual({ faces: [4], modifier: null, note: "" });
    expect(turnLogRoll(lastMove({ unusedPips: 2 }))).toEqual({ faces: [4], modifier: null, note: "" });
  });

  it("shows an ordinary item-mode roll as the die alone, even when it passed more stations than pips", () => {
    expect(turnLogRoll(itemMove())).toEqual({ faces: [4], modifier: null, note: "" });
  });

  it("shows the rolled die and the die it became when a ticket or a delay changed it", () => {
    expect(turnLogRoll(itemMove({ effectiveFace: 5, pips: 5, adjustment: { instanceId: "x", delta: 1 } as ItemRideRecord["adjustment"], physicalHops: 6 })))
      .toEqual({ faces: [4, 5], modifier: "調整+1", note: "" });
    expect(turnLogRoll(itemMove({ effectiveFace: 1, pips: 1, physicalHops: 1 }))).toEqual({ faces: [4, 1], modifier: "遅延", note: "" });
  });

  it("adds the distance only when neither the die nor the modifier tells it", () => {
    expect(turnLogRoll(itemMove({ movementMode: "rapid" }))).toEqual({ faces: [4], modifier: "快速", note: "4駅" });
    expect(turnLogRoll(itemMove({ command: { items: [{ kind: "double", instanceId: "d" }] } as unknown as ItemRideRecord["command"], pips: 8, unusedPips: 3 })))
      .toEqual({ faces: [4], modifier: "×2", note: "" });
    expect(turnLogRoll(itemMove({ movementMode: "oversleep", physicalHops: 6 }))).toMatchObject({ modifier: "寝過ごし", note: "6駅" });
  });
});

describe("DiceFaceIcon", () => {
  it.each([1, 2, 3, 4, 5, 6])("draws %i pips, hidden from assistive technology", (face) => {
    const markup = renderToStaticMarkup(createElement(DiceFaceIcon, { face }));
    expect(markup.match(/<circle/g)).toHaveLength(face);
    expect(markup).toContain('aria-hidden="true"');
    expect(markup).toContain(`data-face="${face}"`);
  });

  it("falls back to the number outside a die's range", () => {
    expect(renderToStaticMarkup(createElement(DiceFaceIcon, { face: 7 }))).toBe('<span class="dice-face dice-face--text" aria-hidden="true">7</span>');
  });
});

describe("TurnLogSummary", () => {
  const ride = {
    prefix: "抽選", serviceName: "常磐線", directionText: "北千住方面", text: "常磐線",
    lineBadge: { groupId: "joban", code: "JJ", color: "#00b261", name: "常磐線", textColor: "#000000" },
  } as const;
  function render(overrides: Partial<TurnMomentDisplay>): string {
    return renderToStaticMarkup(createElement(TurnLogSummary, { display: {
      turn: 6, phase: "published", rollText: "出目4（4マス、5駅移動）", arrivalText: "上野に到着。踏破 5/30",
      lotteryDisplayText: "上野：常磐線・山手線から抽選 → 常磐線",
      logRoll: { faces: [4], modifier: null, note: "" },
      logArrival: { stationName: "上野", completed: 5, required: 30, goal: false }, logRide: ride, ...overrides,
    } as TurnMomentDisplay }));
  }

  it("draws the die, the station and the line, and keeps each full sentence for assistive technology", () => {
    const markup = render({});
    expect(markup).toMatch(/turn-log__turn-number">6<\/span>ターン目/);
    expect(markup).toContain('data-face="4"');
    expect(markup).toContain('data-stat="roll">出目4（4マス、5駅移動）<');
    expect(markup).toContain('item-arrival visually-hidden">上野に到着。踏破 5/30<');
    expect(markup).toContain('game-panel__lottery visually-hidden">上野：常磐線・山手線から抽選 → 常磐線<');
    expect(markup).toContain("踏破 5 / 30</span>");
    expect(markup).toMatch(/<dt>抽選<\/dt>/);
    expect(markup).toMatch(/turn-log__ride" aria-hidden="true"><[^>]*line-badge/);
    // The visible draw row is the line alone, without the direction or the candidates.
    expect(markup).not.toContain("北千住方面");
  });

  it("names the row 乗車 when nothing was drawn, and marks the goal", () => {
    const markup = render({ logRide: { ...ride, prefix: "乗車" }, logArrival: { stationName: "新橋", completed: 30, required: 30, goal: true } });
    expect(markup).toContain("<dt>乗車</dt>");
    expect(markup).toContain("踏破 30 / 30・ゴール");
  });

  it.each([["moving", "移動中…"], ["lottery-flip", "抽選中…"], ["published", "—"]] as const)(
    "shows %s as %s while the ride is not published", (phase, text) => {
      const markup = render({ phase: phase as TurnMomentDisplay["phase"], logRide: null, logArrival: null });
      expect(markup).toContain(`turn-log__ride" aria-hidden="true">${text}<`);
      expect(markup).not.toContain("<dt>到着</dt>");
    });

  it("says that nothing has started before the first turn", () => {
    expect(render({ turn: 0, logArrival: null, logRide: null })).toContain("まだ始まっていません");
  });
});
