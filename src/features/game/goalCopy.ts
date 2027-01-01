import type { ItemKind } from "../../types/network";

type GoalItemKind = Extract<ItemKind, "direction-ticket" | "deadhead" | "transfer-guide">;

/** Every sentence that names the goal, so a screen never spells out a line of its own. */
export interface GoalCopy {
  /** What the goal is about: the loop line, an operator, or the lines to cover. */
  readonly name: string;
  readonly linesName: string;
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
  /** The items whose effect depends on the goal. */
  readonly itemEffects: Readonly<Record<GoalItemKind, string>>;
  readonly itemHints: Readonly<Record<
    "rapidCloser" | "rapidFarther" | "deadheadStays" | "transferOutOfReach" | "transferSuspended", string>>;
  readonly fixedDirection: string;
  /** What the turn that clears the game says. */
  readonly reached: string;
  /** 「全30区間」 on the commemorative head mark. */
  readonly clearMark: string;
  /** What clearing takes, before 「した」 or 「しました」: 「山手線を一周」. */
  readonly feat: string;
  /** The same as a mark beside a name. */
  readonly featMark: string;
  readonly clearSummary: (startName: string) => string;
  readonly shareHeadline: (editionTitle: string) => string;
}

/** The loop the game is named after: clearing it is clearing the game, so a shared result does not name it again. */
const MAIN_LOOP: LoopGoal = { name: "山手線", directionLabel: "外回り", segmentCount: 30 };

export interface LoopGoal {
  readonly name: string;
  /** The direction the loop is ridden in, such as 「外回り」. */
  readonly directionLabel: string;
  readonly segmentCount: number;
}

/** Ride a whole loop line in its direction and come back. */
export function loopGoalCopy({ name, directionLabel, segmentCount }: LoopGoal): GoalCopy {
  return {
    name,
    linesName: name,
    progressLabel: `${name}の踏破区間`,
    remainingLabel: `${name}の未踏破区間`,
    distanceLabel: `${name}まで`,
    distanceOnGoalLines: false,
    distanceHint: `数字は、次の駅から${name}までの駅数です。`,
    noDistanceText: `${name}へ行けません`,
    atGoalText: `${name}の駅`,
    directionDistance: (hops) => Number.isFinite(hops) ? `次の駅から${name}まで${hops}駅` : `次の駅から${name}へ到達できません`,
    closerDirection: `${name}に近づく方向`,
    fartherDirection: `${name}から遠ざかる方向`,
    itemEffects: {
      "direction-ticket": `${name}以外の路線で進む向きを選べる`,
      deadhead: `いちばん近い${name}の駅へ移る（サイコロは振らない）`,
      "transfer-guide": `着いた駅に${name}があれば、次は必ず${name}に乗れる`,
    },
    itemHints: {
      rapidCloser: `おすすめ：現在の向きは${name}に近づきます`,
      rapidFarther: `注意：現在の向きは${name}から遠ざかります`,
      deadheadStays: `おすすめしない：${name}の駅にいるため、同じ駅にとどまり1ターン使います`,
      transferOutOfReach: `注意：今の向きでは、6駅先までに${name}の駅がありません`,
      transferSuspended: `注意：${name}が運休中のため、使っても乗れません`,
    },
    fixedDirection: `${name}は向きが固定`,
    reached: "ゴールに到着しました",
    clearMark: `全${segmentCount}区間`,
    feat: `${name}を一周`,
    featMark: "一周",
    clearSummary: (startName) => `${name}の${directionLabel}全${segmentCount}区間を踏破し、${startName}に戻りました。`,
    shareHeadline: (editionTitle) => name === MAIN_LOOP.name ? `${editionTitle}をクリア！` : `${editionTitle}を${name}一周でクリア！`,
  };
}

/** The copy of the edition's own goal; leaf components fall back to it. */
export const LOOP_GOAL_COPY: GoalCopy = loopGoalCopy(MAIN_LOOP);

/** Ride every section of some lines, in any direction. `linesName` is how a sentence calls them: 「東急の路線」, or 「新快速」. */
export function coverageGoalCopy(name: string, sectionCount: number, linesName = `${name}の路線`): GoalCopy {
  return {
    name,
    linesName,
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
      "transfer-guide": `着いた駅に、未踏破の区間が残る${linesName}があれば、次は必ずその路線に乗れる`,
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
    feat: `${name}の全区間を踏破`,
    featMark: "全線踏破",
    clearSummary: () => `${name}の全${sectionCount}区間を踏破しました。`,
    shareHeadline: (editionTitle) => `${editionTitle}を${name}全線踏破でクリア！`,
  };
}
