import type { ItemKind } from "../../types/network";

/** Every sentence that names the goal, so a screen never spells out a line of its own. */
export interface GoalCopy {
  /** What the goal is about: the loop line, or an operator. */
  readonly name: string;
  readonly progressLabel: string;
  readonly remainingLabel: string;
  /** Label of the distance on the HUD, followed by 「あと3駅」. */
  readonly distanceLabel: string;
  /** Lines that belong to the goal show a distance too, because their direction is drawn like any other. */
  readonly distanceOnGoalLines: boolean;
  readonly distanceHint: string;
  readonly noDistanceText: string;
  readonly atGoalText: string;
  /** A direction's distance as a spoken phrase. */
  readonly directionDistance: (hops: number) => string;
  readonly closerDirection: string;
  readonly fartherDirection: string;
  readonly itemEffects: Readonly<Partial<Record<ItemKind, string>>>;
  readonly itemHints: Readonly<Record<
    "rapidCloser" | "rapidFarther" | "deadheadStays" | "transferOutOfReach" | "transferSuspended", string>>;
  readonly fixedDirection: string;
  /** What the turn that clears the game says. */
  readonly reached: string;
  /** 「全30区間」 on the commemorative head mark. */
  readonly clearMark: string;
  readonly clearSummary: (startName: string) => string;
  readonly shareHeadline: (editionTitle: string) => string;
}

const LOOP_NAME = "山手線";
const LOOP_SEGMENT_COUNT = 30;

/** Ride the whole outer loop of the Yamanote Line and come back. */
export function loopGoalCopy(segmentCount: number): GoalCopy {
  return {
    name: LOOP_NAME,
    progressLabel: "山手線の踏破区間",
    remainingLabel: "山手線の未踏破区間",
    distanceLabel: "山手線まで",
    distanceOnGoalLines: false,
    distanceHint: "数字は、次の駅から山手線までの駅数です。",
    noDistanceText: "山手線へ行けません",
    atGoalText: "山手線の駅",
    directionDistance: (hops) => Number.isFinite(hops) ? `次の駅から山手線まで${hops}駅` : "次の駅から山手線へ到達できません",
    closerDirection: "山手線に近づく方向",
    fartherDirection: "山手線から遠ざかる方向",
    itemEffects: {},
    itemHints: {
      rapidCloser: "おすすめ：現在の向きは山手線に近づきます",
      rapidFarther: "注意：現在の向きは山手線から遠ざかります",
      deadheadStays: "おすすめしない：山手線の駅にいるため、同じ駅にとどまり1ターン使います",
      transferOutOfReach: "注意：今の向きでは、6駅先までに山手線の駅がありません",
      transferSuspended: "注意：山手線が運休中のため、使っても乗れません",
    },
    fixedDirection: "山手線は向きが固定",
    reached: "ゴールに到着しました",
    clearMark: `全${segmentCount}区間`,
    clearSummary: (startName) => `山手線の外回り全${segmentCount}区間を踏破し、${startName}に戻りました。`,
    shareHeadline: (editionTitle) => `${editionTitle}をクリア！`,
  };
}

/** The copy of the production loop goal; leaf components fall back to it. */
export const LOOP_GOAL_COPY: GoalCopy = loopGoalCopy(LOOP_SEGMENT_COUNT);

/** Ride every section of an operator's lines, in any direction. */
export function coverageGoalCopy(name: string, sectionCount: number): GoalCopy {
  return {
    name,
    progressLabel: `${name}の踏破区間`,
    remainingLabel: `${name}の未踏破区間`,
    distanceLabel: "未踏破まで",
    distanceOnGoalLines: true,
    distanceHint: "数字は、未踏破の区間までの駅数です。",
    noDistanceText: "未踏破の区間へ行けません",
    atGoalText: "未踏破の区間",
    directionDistance: (hops) => !Number.isFinite(hops) ? "未踏破の区間へ到達できません"
      : hops === 0 ? "次の区間が未踏破" : `未踏破の区間まで${hops}駅`,
    closerDirection: "未踏破の区間に近づく方向",
    fartherDirection: "未踏破の区間から遠ざかる方向",
    itemEffects: {
      "direction-ticket": "いま乗っている路線で進む向きを選べる",
      deadhead: "いちばん近い未踏破の区間の駅へ移る（サイコロは振らない）",
      "transfer-guide": `着いた駅に、未踏破の区間が残る${name}の路線があれば、次は必ずその路線に乗れる`,
    },
    itemHints: {
      rapidCloser: "おすすめ：現在の向きは未踏破の区間に近づきます",
      rapidFarther: "注意：現在の向きは未踏破の区間から遠ざかります",
      deadheadStays: "おすすめしない：未踏破の区間の駅にいるため、同じ駅にとどまり1ターン使います",
      transferOutOfReach: "注意：今の向きでは、6駅先までに未踏破の区間が残る路線がありません",
      transferSuspended: "注意：未踏破の区間が残る路線が運休中のため、使っても乗れません",
    },
    fixedDirection: "この路線は向きが固定",
    reached: "すべての区間を踏破しました",
    clearMark: `全${sectionCount}区間`,
    clearSummary: () => `${name}の全${sectionCount}区間を踏破しました。`,
    shareHeadline: (editionTitle) => `${editionTitle}で${name}の全${sectionCount}区間を踏破！`,
  };
}
