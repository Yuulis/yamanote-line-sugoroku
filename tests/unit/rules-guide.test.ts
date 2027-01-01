import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { OPERATOR_GOALS } from "../../src/features/editions/operatorGoals";
import {
  ANIMATION_SPEEDS,
  CLASSIC_GAME_CONFIG,
  ITEM_GAME_CONFIG,
} from "../../src/features/game/gameConfig";
import { PRESENTATION_LEVELS } from "../../src/features/game/gameSettings";
import { ITEM_DESCRIPTIONS, itemTiming } from "../../src/features/game/itemPresentation";
import {
  buildRulesGuide,
  type RulesGuideItem,
  type RulesGuideModel,
  type RulesGuidePlay,
  type RulesGuideSection,
  type RulesSectionId,
} from "../../src/features/game/rulesGuide";
import { MAX_PLAYERS, MIN_PLAYERS } from "../../src/features/multiplayer/protocol";
import type { GameConfig, ItemKind, ItemPolicy } from "../../src/types/network";

const BASE_ITEM_POLICY = ITEM_GAME_CONFIG.itemPolicy as ItemPolicy;

function configWith(overrides: Partial<GameConfig>): GameConfig {
  return { ...ITEM_GAME_CONFIG, ...overrides };
}

function itemPolicyWith(overrides: Partial<ItemPolicy>): GameConfig {
  const beneficialKinds = overrides.beneficialKinds ?? BASE_ITEM_POLICY.beneficialKinds;
  const beneficialWeights = overrides.beneficialWeights ?? (overrides.beneficialKinds
    ? Array.from({ length: beneficialKinds.length }, () => 1)
    : BASE_ITEM_POLICY.beneficialWeights);
  return configWith({ itemPolicy: { ...BASE_ITEM_POLICY, ...overrides, beneficialKinds, beneficialWeights } });
}

function sectionOf(model: RulesGuideModel, id: RulesSectionId): RulesGuideSection {
  const section = model.sections.find((candidate) => candidate.id === id);
  if (!section) throw new Error(`Missing section ${id}`);
  return section;
}

/** Everything a section says, folded or not. */
function text(model: RulesGuideModel, id: RulesSectionId): string {
  const { paragraphs, details } = sectionOf(model, id);
  return [...paragraphs, ...(details?.paragraphs ?? [])].join("\n");
}

describe("rules guide model", () => {
  it("lists the five sections in a stable order", () => {
    const model = buildRulesGuide(ITEM_GAME_CONFIG);

    expect(model.sections.map((section) => section.id)).toEqual([
      "goal",
      "lottery",
      "items",
      "controls",
      "save",
    ]);
    expect(model.sections.every((section) => section.heading.length > 0)).toBe(true);
  });

  it("speaks of rooms where the app has them, and of no save where there is none", () => {
    const ids = (play?: RulesGuidePlay) => buildRulesGuide(ITEM_GAME_CONFIG, { play }).sections.map(({ id }) => id);
    expect(ids()).toEqual(ids("alone"));
    expect(ids("either")).toEqual([...ids("alone"), "together"]);
    expect(ids("together")).toEqual(["goal", "together", "lottery", "items", "controls"]);
  });

  it("tells the figures the room server plays by", () => {
    const together = text(buildRulesGuide(ITEM_GAME_CONFIG, { play: "together" }), "together");
    const settings = readFileSync("server/wrangler.jsonc", "utf8");
    const figure = (name: string) => Number(new RegExp(`"${name}": (\\d+)`).exec(settings)![1]);
    expect(together).toContain(`${MIN_PLAYERS}〜${MAX_PLAYERS}人`);
    expect(together).toContain(`振るまでの制限時間は${figure("CHOOSE_MS") / 1000}秒`);
    expect(together).toContain(`移動の演出を除いて${figure("ADJUST_MS") / 1000}秒`);
    expect(figure("DISCARD_MS")).toBe(figure("ADJUST_MS"));
    expect(together).toContain(`${figure("IDLE_TURNS")}ターン続けて`);
  });

  it("opens with a three-line summary of the whole game", () => {
    const model = buildRulesGuide(ITEM_GAME_CONFIG, {
      targetServiceName: "テスト環状線", startStationName: "起点駅", targetDirectionLabel: "右回り", targetSegmentCount: 12,
    });

    expect(model.sections[0]?.paragraphs).toEqual([
      "起点駅からスタートし、サイコロの出目の数だけ駅を進みます。",
      "乗換駅で止まると、次に乗る路線を抽選します。",
      "テスト環状線（右回り）の全12区間を踏破して、起点駅に着くとクリアです。",
    ]);
  });

  it("folds odds and exceptions away from what every player needs", () => {
    const model = buildRulesGuide(ITEM_GAME_CONFIG);
    const shown = model.sections.flatMap((section) => section.paragraphs).join("\n");

    expect(shown).not.toMatch(/%|確率|重み|分の/);
    expect(model.sections.map(({ id, details }) => [id, details?.label ?? null])).toEqual([
      ["goal", "止まり方の決まり"],
      ["lottery", "抽選の確率"],
      ["items", "拾う確率と、持ち物がいっぱいのとき"],
      ["controls", "端末で動きを減らしているとき"],
      ["save", null],
    ]);
  });

  it("derives share lottery figures from config", () => {
    const changed = buildRulesGuide(
      configWith({ serviceLottery: { ...ITEM_GAME_CONFIG.serviceLottery, target: { kind: "share", numerator: 3, denominator: 5 } } }),
    );
    const other = buildRulesGuide(
      configWith({ serviceLottery: { ...ITEM_GAME_CONFIG.serviceLottery, target: { kind: "share", numerator: 4, denominator: 7 } } }),
    );

    expect(text(changed, "lottery")).toContain("5分の3");
    expect(text(other, "lottery")).toContain("7分の4");
    expect(text(changed, "lottery")).not.toContain("2分の1");
  });

  it("describes weighted lottery without a fixed probability", () => {
    const model = buildRulesGuide(
      configWith({ serviceLottery: { ...ITEM_GAME_CONFIG.serviceLottery, target: { kind: "weight", weight: 4 } } }),
    );
    const lottery = text(model, "lottery");

    const neutral = text(
      buildRulesGuide(
        configWith({ serviceLottery: { ...ITEM_GAME_CONFIG.serviceLottery, target: { kind: "weight", weight: 1 } } }),
      ),
      "lottery",
    );

    expect(lottery).toContain("ほかの路線の4倍の重み");
    expect(lottery).not.toContain("分の");
    expect(lottery).not.toContain("%");
    expect(neutral).toContain("ほかの路線と同じ重み");
    expect(neutral).not.toContain("倍");
  });

  it("handles unequal route weights and direction exceptions", () => {
    const unequal = text(
      buildRulesGuide(
        configWith({
          serviceLottery: { kindWeights: { local: 2, rapid: 1 }, target: { kind: "share", numerator: 3, denominator: 5 } },
          directionLottery: { towardTargetWeight: 4, awayFromTargetWeight: 3 },
        }),
      ),
      "lottery",
    );
    const equal = text(
      buildRulesGuide(
        configWith({
          serviceLottery: { kindWeights: { local: 4, rapid: 4 }, target: { kind: "share", numerator: 3, denominator: 5 } },
          directionLottery: { towardTargetWeight: 1 },
        }),
      ),
      "lottery",
    );
    const awayDefault = text(
      buildRulesGuide(configWith({ directionLottery: { towardTargetWeight: 6 } })),
      "lottery",
    );

    expect(unequal).toContain("目標路線以外の路線は、各駅停車と快速が2:1の重み");
    expect(unequal).toContain("目標路線以外の路線では、目標路線に近づく向きと遠ざかる向きが4:3の重み");
    expect(unequal).toContain("距離が同じ");
    expect(unequal).toContain("向きが1つ");
    expect(equal).toContain("目標路線以外の路線どうしは、同じ確率");
    expect(equal).not.toContain("各駅停車と快速");
    expect(equal).toContain("目標路線以外の路線では、進む向きはどちらも同じ確率です");
    expect(awayDefault).toContain("6:1");
  });

  it("derives pickup and conditional harmful probability", () => {
    const model = buildRulesGuide(itemPolicyWith({ dropChancePerMille: 125, harmfulChancePercent: 40 }));
    const noHarm = buildRulesGuide(itemPolicyWith({ harmfulChancePercent: 0 }));
    const noHarmKinds = buildRulesGuide(itemPolicyWith({ harmfulKinds: [] }));

    expect(text(model, "items")).toContain("12.5%");
    expect(text(model, "items")).toContain("そのうち40%は不利なアイテムです。");
    expect(text(model, "items")).toContain("不利なアイテムは持ち物に入らず、自動で発動します。");
    expect(text(noHarm, "items")).not.toContain("不利なアイテム");
    expect(text(noHarmKinds, "items")).not.toContain("不利なアイテム");
  });

  it("derives the capacity and the activation limit", () => {
    const model = buildRulesGuide(
      itemPolicyWith({ inventoryCapacity: 4, maxActiveItemsPerTurn: 2 }),
    );
    const items = text(model, "items");

    expect(items).toContain("有利なアイテムは4個まで持つことができます");
    expect(items).toContain("1ターンに2個まで");
  });

  it("uses the supplied target service name in lottery sentences", () => {
    const named = text(buildRulesGuide(ITEM_GAME_CONFIG, { targetServiceName: "テスト環状線" }), "lottery");
    const fallback = text(buildRulesGuide(ITEM_GAME_CONFIG), "lottery");

    expect(named).toContain("テスト環状線");
    expect(named).not.toContain("目標路線");
    expect(fallback).toContain("目標路線");
  });

  it("keeps an unavailable items section when the config has no item policy", () => {
    const model = buildRulesGuide(CLASSIC_GAME_CONFIG);

    expect(text(model, "items")).toBe("このルールではアイテムはありません");
    expect(model.items).toEqual([]);
  });

  it("renders only configured item kinds", () => {
    const model = buildRulesGuide(
      itemPolicyWith({ beneficialKinds: ["double", "rapid"], harmfulKinds: ["detour"] }),
    );
    const noHarm = buildRulesGuide(itemPolicyWith({ beneficialKinds: ["double"], harmfulChancePercent: 0 }));

    expect(model.items.map((item) => item.kind)).toEqual(["double", "rapid", "detour"]);
    expect(model.items[0]).toEqual({
      kind: "double",
      name: ITEM_DESCRIPTIONS.double.name,
      effect: ITEM_DESCRIPTIONS.double.effect,
      timing: itemTiming("double"),
    });
    expect(noHarm.items.map((item) => item.kind)).toEqual(["double"]);
    expect(buildRulesGuide(ITEM_GAME_CONFIG).items).toHaveLength(
      BASE_ITEM_POLICY.beneficialKinds.length + BASE_ITEM_POLICY.harmfulKinds.length,
    );
  });

  it("uses automatic timing for harmful items", () => {
    const model = buildRulesGuide(ITEM_GAME_CONFIG);
    const byKind = new Map(model.items.map((item) => [item.kind, item]));

    for (const kind of BASE_ITEM_POLICY.harmfulKinds) {
      expect(byKind.get(kind)?.timing).toBe("拾うと自動で発動");
    }
    expect(byKind.get("roll-adjust")?.timing).toBe("出目を見てから使う");
    expect(byKind.get("delay-certificate")?.timing).toBe("持っていると自動で発動");
    expect(byKind.get("route-ticket")?.timing).toBe("サイコロを振る前に使う");
  });

  it("includes target count only when supplied", () => {
    const withCount = text(buildRulesGuide(ITEM_GAME_CONFIG, { targetSegmentCount: 12 }), "goal");
    const without = text(buildRulesGuide(ITEM_GAME_CONFIG), "goal");

    expect(withCount).toContain("全12区間");
    expect(without).toContain("すべての区間");
    expect(without).not.toMatch(/\d+区間/);
  });

  it("uses supplied names and the goal arrival policy in the goal section", () => {
    const names = { targetServiceName: "テスト環状線", startStationName: "起点駅", targetDirectionLabel: "右回り" };
    const goal = (config: GameConfig): string => text(buildRulesGuide(config, names), "goal");
    const truncate = goal(ITEM_GAME_CONFIG);

    expect(truncate).toContain("起点駅からスタートし");
    expect(truncate).toContain("テスト環状線（右回り）の");
    expect(truncate).toContain("踏破した後は、テスト環状線なら起点駅に着いた時点でクリア");
    expect(truncate).toContain("ほかの路線では、移動の最後にちょうど起点駅で止まる必要");
    expect(truncate).toContain("終点や収録範囲の端に着くと、出目が余っていても止まります");
    expect(goal(configWith({ goalArrivalPolicy: "exact-stop" }))).toContain("踏破した後は、どの路線でも、移動の最後にちょうど起点駅で止まる");
    expect(goal(configWith({ goalArrivalPolicy: "pass-through" }))).toContain("踏破した後は、どの路線でも、起点駅に着いた時点でクリア");
    expect(text(buildRulesGuide(ITEM_GAME_CONFIG, names), "lottery")).toContain("テスト環状線では、いつも右回りに進みます");
  });

  it("never hard-codes proper names when none are supplied", () => {
    const model = buildRulesGuide(ITEM_GAME_CONFIG);
    const all = [...model.sections.map((section) => text(model, section.id)), ...model.shortcuts].join("\n");

    for (const name of ["新橋", "山手線", "外回り"]) expect(all).not.toContain(name);
    expect(text(model, "goal")).toContain("出発駅");
  });

  it("says the direction is redrawn at every arrival station whatever the weights", () => {
    const weighted = text(buildRulesGuide(ITEM_GAME_CONFIG), "lottery");
    const equal = text(buildRulesGuide(configWith({ directionLottery: { towardTargetWeight: 1 } })), "lottery");
    const redraw = "乗換駅でなくても、止まるたびに進む向きを抽選します";

    expect(weighted).toContain(`目標路線以外の路線では、${redraw}`);
    expect(equal).toContain(`目標路線以外の路線では、${redraw}`);
    expect(equal).toContain("目標路線以外の路線では、進む向きはどちらも同じ確率です。");
  });

  it("says for every kind of goal that a line that parts draws its destination too", () => {
    const coverage = OPERATOR_GOALS[0]!.config;

    for (const config of [ITEM_GAME_CONFIG, coverage]) {
      expect(text(buildRulesGuide(config), "lottery")).toContain("枝分かれする路線では、行き先も抽選します。");
    }
  });

  it("says that the current line can be drawn again", () => {
    expect(text(buildRulesGuide(ITEM_GAME_CONFIG), "lottery")).toContain("いまの路線も候補に入る");
  });

  it("uses settings labels from their existing tables", () => {
    const controls = text(buildRulesGuide(ITEM_GAME_CONFIG), "controls");

    expect(controls).toContain(ANIMATION_SPEEDS.map(({ label }) => label).join("→"));
    expect(controls).toContain(PRESENTATION_LEVELS.map(({ label }) => label).join("→"));
    expect(controls).not.toContain("おまかせ");
    expect(controls).toContain("「スキップ」で、移動の演出を飛ばせます。");
    expect(controls).toContain("アニメーションは省略され、「駒の速さ」と「演出」は選べません");
    expect(controls).toContain("「現在地を追う」");
  });

  it("overrides delay and suspension durations from config", () => {
    const changed = buildRulesGuide(itemPolicyWith({ delayTurns: 2, suspensionTurns: 7 }));
    const effect = (model: RulesGuideModel, kind: string): string | undefined =>
      model.items.find((item) => item.kind === kind)?.effect;

    expect(effect(changed, "delay")).toBe("2ターン後の出目が1");
    expect(effect(changed, "suspension")).toBe("その路線が7ターン乗れない");
    expect(effect(buildRulesGuide(ITEM_GAME_CONFIG), "delay")).toBe(ITEM_DESCRIPTIONS.delay.effect);
    expect(effect(buildRulesGuide(ITEM_GAME_CONFIG), "suspension")).toBe(ITEM_DESCRIPTIONS.suspension.effect);
  });

  it("lists harmful items with the automatic timing and policy turn counts", () => {
    const model = buildRulesGuide(itemPolicyWith({ delayTurns: 4, suspensionTurns: 9 }));
    const row = (kind: ItemKind): RulesGuideItem | undefined => model.items.find((item) => item.kind === kind);

    for (const kind of ["delay", "suspension", "detour", "oversleep"] as const) {
      expect(row(kind)?.timing, kind).toBe("拾うと自動で発動");
    }
    expect(row("delay")?.effect).toBe("4ターン後の出目が1");
    expect(row("suspension")?.effect).toBe("その路線が9ターン乗れない");
  });

  it("describes saving and lists the shortcuts", () => {
    const model = buildRulesGuide(ITEM_GAME_CONFIG);

    expect(text(model, "save")).toContain("自動で保存されます");
    expect(text(model, "save")).toContain("タイトル画面の「つづきから」で再開できます");
    expect(model.shortcuts).toEqual([
      "Space / Enter：サイコロを振る",
      "S / Escape：演出をスキップ",
      "Escape：選んだアイテムの選択を解除",
      "Escape：出目調整の画面で「そのまま」を選ぶ",
    ]);
  });
});
