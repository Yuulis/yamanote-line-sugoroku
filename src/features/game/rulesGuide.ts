import type { GameConfig, ItemKind, ItemPolicy, ServiceKind } from "../../types/network";
import { ANIMATION_SPEEDS } from "./gameConfig";
import { PRESENTATION_LEVELS } from "./gameSettings";
import { coverageGoalCopy, type GoalCopy, loopGoalCopy } from "./goalCopy";
import { ITEM_DESCRIPTIONS, itemEffectText, itemTiming } from "./itemPresentation";

export type RulesSectionId = "goal" | "lottery" | "items" | "controls" | "save" | "together";
/** Child-facing opener: the opener comes from the activating event (`event.currentTarget`), never `document.activeElement`. */
export type OpenRules = (sectionId: RulesSectionId | undefined, opener: HTMLElement) => void;

export interface RulesGuideItem {
  readonly kind: ItemKind;
  readonly name: string;
  readonly effect: string;
  readonly timing: string;
}

/** Odds and exceptions: folded away until the player asks for them. */
export interface RulesGuideDetails {
  readonly label: string;
  readonly paragraphs: readonly string[];
}

export interface RulesGuideSection {
  readonly id: RulesSectionId;
  readonly heading: string;
  /** The goal section comes first, and its paragraphs are the summary of the whole game. */
  readonly paragraphs: readonly string[];
  readonly details: RulesGuideDetails | null;
}

export interface RulesGuideModel {
  readonly sections: readonly RulesGuideSection[];
  readonly items: readonly RulesGuideItem[];
  readonly shortcuts: readonly string[];
}

export interface RulesGuideOptions {
  readonly targetSegmentCount?: number;
  /** Display name of the target service, or of a coverage goal's operator; falls back to a generic label. */
  readonly targetServiceName?: string;
  /** How a sentence calls the lines of a coverage goal; `GoalCopy.linesName`. */
  readonly targetLinesName?: string;
  /** Lines on the track of a goal line that skips stations; riding them covers sections too. */
  readonly sectionLineNames?: readonly string[];
  /** Display name of the start and goal station; falls back to a generic label. */
  readonly startStationName?: string;
  /** Label of the direction the target service runs (e.g. its loop direction); omitted when absent. */
  readonly targetDirectionLabel?: string;
  /**
   * `alone` (default): the build offers no rooms. `either`: the title of one that does.
   * `together`: in a room or a race, where nothing is saved on the device.
   */
  readonly play?: RulesGuidePlay;
}

export type RulesGuidePlay = "alone" | "either" | "together";

const SECTION_HEADINGS: Readonly<Record<RulesSectionId, string>> = {
  goal: "ゲームの流れ",
  lottery: "抽選のルール",
  items: "アイテム",
  controls: "操作と設定",
  save: "セーブ",
  together: "みんなで遊ぶ",
};

const SECTION_ORDERS: Readonly<Record<RulesGuidePlay, readonly RulesSectionId[]>> = {
  alone: ["goal", "lottery", "items", "controls", "save"],
  either: ["goal", "lottery", "items", "controls", "save", "together"],
  together: ["goal", "together", "lottery", "items", "controls"],
};

const SERVICE_KIND_LABELS: Readonly<Record<ServiceKind, string>> = {
  local: "各駅停車",
  rapid: "快速",
};

/** A weight of 1 leaves a lottery candidate unchanged (the engine's default weight). */
const NEUTRAL_WEIGHT = 1;
const PER_MILLE_PER_PERCENT = 10;

const DEFAULT_TARGET_LABEL = "目標路線";
const DEFAULT_START_LABEL = "出発駅";
const NO_ITEMS_TEXT = "このルールではアイテムはありません";
const LABEL_SEPARATOR = "→";

const SHORTCUTS: readonly string[] = [
  "Space / Enter：サイコロを振る",
  "S / Escape：演出をスキップ",
  "Escape：選んだアイテムの選択を解除",
  "Escape：出目調整の画面で「そのまま」を選ぶ",
];

interface GoalNames {
  readonly target: string;
  readonly lines: string;
  readonly start: string;
  readonly directionLabel: string | undefined;
}

type SectionBody = Pick<RulesGuideSection, "paragraphs" | "details">;

const ROUTE_DRAW_TEXTS: readonly string[] = [
  "路線を抽選するのは、乗換駅で止まったときだけです。通り過ぎた駅では抽選しません。",
  "いまの路線も候補に入るので、同じ路線が続くこともあります。",
];
const ONE_DIRECTION_TEXT = "向きが1つしかない駅では、その向きに進みます。";
const BRANCH_TEXT = "枝分かれする路線では、行き先も抽選します。行き先は、止まるたびに変わることがあります。";
const LOTTERY_DETAILS_LABEL = "抽選の確率";
const ENDPOINT_TEXT = "終点や収録範囲の端に着くと、出目が余っていても止まります。";
const GOAL_DETAILS_LABEL = "止まり方の決まり";

function serviceShareText(target: GameConfig["serviceLottery"]["target"], name: string): string {
  if (target.kind === "share") {
    return `乗換駅に${name}があるときは、${target.denominator}分の${target.numerator}の確率で${name}が選ばれます。`;
  }
  if (target.weight === NEUTRAL_WEIGHT) return `${name}は、ほかの路線と同じ重みで選ばれます。`;
  return `${name}は、ほかの路線の${target.weight}倍の重みで選ばれます。`;
}

function otherRoutesText(weights: GameConfig["serviceLottery"]["kindWeights"], name: string): string {
  if (weights.local === weights.rapid) return `${name}以外の路線どうしは、同じ確率です。`;
  const { local, rapid } = SERVICE_KIND_LABELS;
  return `${name}以外の路線は、${local}と${rapid}が${weights.local}:${weights.rapid}の重みで選ばれます。`;
}

function directionOdds(policy: GameConfig["directionLottery"], name: string): readonly string[] {
  const toward = policy.towardTargetWeight;
  const away = policy.awayFromTargetWeight ?? NEUTRAL_WEIGHT;
  if (toward === away) return [`${name}以外の路線では、進む向きはどちらも同じ確率です。`];
  return [
    `${name}以外の路線では、${name}に近づく向きと遠ざかる向きが${toward}:${away}の重みで選ばれます。${name}までの距離が同じなら、同じ確率です。`,
    ONE_DIRECTION_TEXT,
  ];
}

function lotterySection(config: GameConfig, { target: name, directionLabel }: GoalNames): SectionBody {
  return {
    paragraphs: [
      ...ROUTE_DRAW_TEXTS,
      ...(directionLabel ? [`${name}では、いつも${directionLabel}に進みます。`] : []),
      // The engine re-draws the direction at every non-clearing landing (landing.ts R1-a), whatever the weights.
      `${name}以外の路線では、乗換駅でなくても、止まるたびに進む向きを抽選します。`,
    ],
    details: {
      label: LOTTERY_DETAILS_LABEL,
      paragraphs: [
        serviceShareText(config.serviceLottery.target, name),
        otherRoutesText(config.serviceLottery.kindWeights, name),
        ...directionOdds(config.directionLottery, name),
        BRANCH_TEXT,
      ],
    },
  };
}

function coverageShareText(target: GameConfig["serviceLottery"]["target"], lines: string): string {
  const open = `未踏破の区間が残る${lines}`;
  if (target.kind === "share") {
    return `乗換駅に${open}があるときは、${target.denominator}分の${target.numerator}の確率で、そのどれかが選ばれます。`;
  }
  if (target.weight === NEUTRAL_WEIGHT) return `${open}は、ほかの路線と同じ重みで選ばれます。`;
  return `${open}は、ほかの路線の${target.weight}倍の重みで選ばれます。`;
}

function coverageKindText(weights: GameConfig["serviceLottery"]["kindWeights"]): string {
  if (weights.local === weights.rapid) return "その路線どうし、それ以外の路線どうしは、それぞれ同じ確率です。";
  const { local, rapid } = SERVICE_KIND_LABELS;
  return `その路線どうし、それ以外の路線どうしは、${local}と${rapid}が${weights.local}:${weights.rapid}の重みで選ばれます。`;
}

function coverageDirectionOdds(policy: GameConfig["directionLottery"]): readonly string[] {
  const toward = policy.towardTargetWeight;
  const away = policy.awayFromTargetWeight ?? NEUTRAL_WEIGHT;
  if (toward === away) return ["進む向きはどちらも同じ確率です。"];
  return [
    `進む向きは、未踏破の区間に近づく向きと遠ざかる向きが${toward}:${away}の重みで選ばれます。未踏破の区間までの距離が同じなら、同じ確率です。`,
    ONE_DIRECTION_TEXT,
  ];
}

function coverageLotterySection(config: GameConfig, { lines }: GoalNames): SectionBody {
  return {
    paragraphs: [
      ...ROUTE_DRAW_TEXTS,
      "進む向きは、乗換駅でなくても、止まるたびに抽選します。",
    ],
    details: {
      label: LOTTERY_DETAILS_LABEL,
      paragraphs: [
        coverageShareText(config.serviceLottery.target, lines),
        coverageKindText(config.serviceLottery.kindWeights),
        ...coverageDirectionOdds(config.directionLottery),
        BRANCH_TEXT,
      ],
    },
  };
}

function goalPolicyText(policy: GameConfig["goalArrivalPolicy"], { target, start }: GoalNames): string {
  switch (policy) {
    case "truncate-on-target-service":
      return `踏破した後は、${target}なら${start}に着いた時点でクリアです。ほかの路線では、移動の最後にちょうど${start}で止まる必要があります。`;
    case "exact-stop":
      return `踏破した後は、どの路線でも、移動の最後にちょうど${start}で止まる必要があります。`;
    case "pass-through":
      return `踏破した後は、どの路線でも、${start}に着いた時点でクリアです。`;
  }
}

function segmentsText(count: number | undefined): string {
  return count === undefined ? "すべての区間" : `全${count}区間`;
}

function goalSection(config: GameConfig, names: GoalNames, targetSegmentCount?: number): SectionBody {
  const { target, start, directionLabel } = names;
  const directed = directionLabel ? `${target}（${directionLabel}）` : target;
  return {
    paragraphs: [
      `${start}からスタートし、サイコロの出目の数だけ駅を進みます。`,
      "乗換駅で止まると、次に乗る路線を抽選します。",
      `${directed}の${segmentsText(targetSegmentCount)}を踏破して、${start}に着くとクリアです。`,
    ],
    details: {
      label: GOAL_DETAILS_LABEL,
      paragraphs: [goalPolicyText(config.goalArrivalPolicy, names), ENDPOINT_TEXT],
    },
  };
}

function coverageGoalSection({ target, start }: GoalNames, sectionCount?: number, sectionLineNames: readonly string[] = []): SectionBody {
  return {
    paragraphs: [
      `${start}からスタートし、サイコロの出目の数だけ駅を進みます。`,
      "乗換駅で止まると、次に乗る路線を抽選します。",
      `${target}の${segmentsText(sectionCount)}を踏破するとクリアです。同じ区間なら、どちら向きに乗っても踏破になります。`,
      ...(sectionLineNames.length > 0 ? [
        `区間は、${target}が止まらない駅も入れて1駅ずつ数えます。${target}で通り過ぎた区間も踏破です。同じ線路を走る${sectionLineNames.join("、")}に乗っても踏破になります。`,
      ] : []),
    ],
    details: {
      label: GOAL_DETAILS_LABEL,
      paragraphs: ["最後の区間を通った時点でクリアです。出目が余っていても構いません。出発した駅に戻る必要もありません。", ENDPOINT_TEXT],
    },
  };
}

function controlsSection(): SectionBody {
  const speeds = ANIMATION_SPEEDS.map(({ label }) => label).join(LABEL_SEPARATOR);
  const levels = PRESENTATION_LEVELS.map(({ label }) => label).join(LABEL_SEPARATOR);
  return {
    paragraphs: [
      `メニューの「駒の速さ」で移動の速さ（${speeds}）、「演出」で演出の量（${levels}）を選べます。`,
      "「スキップ」で、移動の演出を飛ばせます。",
      "「現在地を追う」がオンのときは、地図が現在地を追いかけます。地図を手で動かすとオフになります。",
    ],
    details: {
      label: "端末で動きを減らしているとき",
      paragraphs: ["アニメーションは省略され、「駒の速さ」と「演出」は選べません。"],
    },
  };
}

const SAVE_SECTION: SectionBody = {
  paragraphs: [
    "ターンが進むたびに、このブラウザへ自動で保存されます。",
    "ページを閉じても、タイトル画面の「つづきから」で再開できます。",
    "新しいゲームを始めると、保存中のゲームは上書きされます。",
    "自己記録・制覇率・実績は、クリアしたときに残ります。途中でやめたゲームも、再開してクリアすれば数えます。",
  ],
  details: null,
};

/** The figures are those of server/wrangler.jsonc and protocol.ts; a test compares them. */
const TOGETHER_SECTION: SectionBody = {
  paragraphs: [
    "2〜4人で、だれが最初にクリアするかを競います。タイトル画面の「みんなで遊ぶ」でルームを作成し、招待リンクかルームコードを友達に送ります。",
    "目標は、ルームのホストが山手線一周・大阪環状線一周・新快速から選びます。",
    "全員が同時にサイコロを振ります。振り終わると、駒が一斉に進みます。",
    "だれかがクリアしたターンで終わりです。ほかの人の順位は、踏破した区間が多い順です。",
  ],
  details: {
    label: "制限時間・同じ成績・切断したとき",
    paragraphs: [
      "サイコロを振るまでの制限時間は20秒です。過ぎると券を使わずに振ります。",
      "振ったあとに券を選ぶ時間は、移動の演出を除いて10秒です。過ぎると出目は変えず、捨てる券は新しく拾ったものになります。",
      "踏破した区間の数が同じなら、乗換回数が少ない人が上です。乗換回数も同じなら同じ順位です。",
      "接続が切れるか2ターン続けて操作しないと、自動で進みます。いつでも戻れます。",
      "途中でルームを抜けると、そのゲームには戻れません。順位は残った人より下になります。",
      "プレイヤー名・現在地・持っている券は、ルームの全員に公開されます。",
    ],
  },
};

function hasHarmfulItems(policy: ItemPolicy): boolean {
  return policy.harmfulChancePercent > 0 && policy.harmfulKinds.length > 0;
}

function itemRows(policy: ItemPolicy | undefined, copy: GoalCopy): readonly RulesGuideItem[] {
  if (!policy) return [];
  const harmful = hasHarmfulItems(policy) ? policy.harmfulKinds : [];
  return [...policy.beneficialKinds, ...harmful].map((kind) => ({
    kind,
    name: ITEM_DESCRIPTIONS[kind].name,
    effect: itemEffectText(kind, policy, copy),
    timing: itemTiming(kind),
  }));
}

function itemSection({ itemPolicy: policy, coverServiceIds }: GameConfig, target: string): SectionBody {
  if (!policy) return { paragraphs: [NO_ITEMS_TEXT], details: null };
  const harmful = hasHarmfulItems(policy);
  const pickupPercent = policy.dropChancePerMille / PER_MILLE_PER_PERCENT;
  return {
    paragraphs: [
      "移動を終えると、アイテムを拾うことがあります。",
      `有利なアイテムは${policy.inventoryCapacity}個まで持つことができます。使えるのは1ターンに${policy.maxActiveItemsPerTurn}個までです。`,
      ...(harmful ? ["不利なアイテムは持ち物に入らず、自動で発動します。"] : []),
    ],
    details: {
      label: "拾う確率と、持ち物がいっぱいのとき",
      paragraphs: [
        `アイテムを拾う確率は${pickupPercent}%です。${harmful ? `そのうち${policy.harmfulChancePercent}%は不利なアイテムです。` : ""}`,
        "持ち物がいっぱいのときに拾うと、新しいものも含めて、捨てるものを1つ選びます。",
        ...(harmful && policy.harmfulKinds.includes("suspension")
          ? ["運休になるのは、着いた駅に止まる路線のうち、次に乗る路線以外の1つです。"] : []),
        ...(harmful && policy.harmfulKinds.includes("oversleep") && coverServiceIds?.length === 1
          ? [`次に乗る路線が${target}のときは、寝過ごしは出ません。`] : []),
      ],
    },
  };
}

export function buildRulesGuide(config: GameConfig, options: RulesGuideOptions = {}): RulesGuideModel {
  const target = options.targetServiceName ?? DEFAULT_TARGET_LABEL;
  const names: GoalNames = {
    target,
    lines: options.targetLinesName ?? `${target}の路線`,
    start: options.startStationName ?? DEFAULT_START_LABEL,
    directionLabel: options.targetDirectionLabel,
  };
  const covers = config.coverServiceIds !== undefined;
  const copy = covers ? coverageGoalCopy(target, 0, names.lines)
    : loopGoalCopy({ name: target, directionLabel: names.directionLabel ?? "", segmentCount: 0 });
  const bodyById: Readonly<Record<RulesSectionId, SectionBody>> = {
    goal: covers ? coverageGoalSection(names, options.targetSegmentCount, options.sectionLineNames) : goalSection(config, names, options.targetSegmentCount),
    lottery: covers ? coverageLotterySection(config, names) : lotterySection(config, names),
    items: itemSection(config, target),
    controls: controlsSection(),
    save: SAVE_SECTION,
    together: TOGETHER_SECTION,
  };
  return {
    sections: SECTION_ORDERS[options.play ?? "alone"].map((id) => ({
      id,
      heading: SECTION_HEADINGS[id],
      ...bodyById[id],
    })),
    items: itemRows(config.itemPolicy, copy),
    shortcuts: SHORTCUTS,
  };
}
