import type { BeneficialItemKind, GameConfig, ItemPolicy, ServiceId } from "../../types/network";
import { HARMFUL_ITEM_KINDS } from "../../types/network";

/** The Yamanote line has exactly 30 stations and 30 outer-loop segments. */
export const EXPECTED_STATION_COUNTS: Readonly<Partial<Record<ServiceId, number>>> = {
  "jr-yamanote": 30,
};

/**
 * Frozen Tokyo suburban rules: complete all 30 outer Yamanote segments, then
 * arrive at 新橋; truncate when the target service reaches the goal. The
 * ruleset version names the seeded semantics, so saves made under other
 * rules are rejected (`CONFIG_MISMATCH`).
 */
export const CLASSIC_GAME_CONFIG: GameConfig = {
  rulesetVersion: "tokyo-suburban-1",
  targetServiceId: "jr-yamanote",
  startStationId: "shimbashi",
  targetDirection: 1,
  goalArrivalPolicy: "truncate-on-target-service",
  serviceLottery: {
    kindWeights: { local: 1, rapid: 1 },
    target: { kind: "share", numerator: 2, denominator: 3 },
  },
  directionLottery: { towardTargetWeight: 2 },
};

const PRODUCT_BENEFICIAL_KINDS: readonly BeneficialItemKind[] = [
  "route-ticket", "direction-ticket", "roll-adjust", "double", "rapid", "deadhead", "delay-certificate",
  "roll-adjust-2", "roll-adjust-3", "reroll", "transfer-guide", "local",
];

const ITEM_POLICY: ItemPolicy = {
  dropChancePerMille: 600,
  harmfulChancePercent: 30,
  inventoryCapacity: 3,
  maxActiveItemsPerTurn: 1,
  delayTurns: 3,
  suspensionTurns: 5,
  fullInventoryPolicy: "player-chooses-discard",
  // Ordinary beneficial kinds have weight 6; the three adjust tickets use 3/2/1.
  beneficialKinds: [...PRODUCT_BENEFICIAL_KINDS],
  beneficialWeights: [6, 6, 3, 6, 6, 6, 6, 2, 1, 6, 6, 6],
  // Spike names are already product ids: delay, suspension, detour, oversleep.
  harmfulKinds: [...HARMFUL_ITEM_KINDS],
};

/** The sole playable Tokyo suburban ruleset. */
export const ITEM_GAME_CONFIG: GameConfig = {
  ...CLASSIC_GAME_CONFIG,
  rulesetVersion: "tokyo-suburban-items-5",
  serviceLottery: {
    kindWeights: { local: 1, rapid: 1 },
    target: { kind: "share", numerator: 1, denominator: 2 },
  },
  directionLottery: { towardTargetWeight: 3, awayFromTargetWeight: 2 },
  itemPolicy: ITEM_POLICY,
};

/** Product defaults; classic remains an explicit internal engine/test config. */
export const DEFAULT_GAME_CONFIG = ITEM_GAME_CONFIG;

/**
 * Whether the network needs the Yamanote line in both directions. Only its own
 * goal rides it one way; under any other it is a line like the others.
 */
export function needsLoopBothWays({ targetServiceId, coverServiceIds }: Pick<GameConfig, "targetServiceId" | "coverServiceIds">): boolean {
  return coverServiceIds !== undefined || targetServiceId !== DEFAULT_GAME_CONFIG.targetServiceId;
}

/** Compatibility alias for internal callers; prefer DEFAULT_GAME_CONFIG. */
export const MVP_GAME_CONFIG = DEFAULT_GAME_CONFIG;

/** Animation speed inputs per station hop, including the very-fast tempo setting. */
export const ANIMATION_SPEEDS = [
  { id: "slow", label: "ゆっくり", stepMs: 600 },
  { id: "normal", label: "ふつう", stepMs: 450 },
  { id: "fast", label: "はやい", stepMs: 300 },
  { id: "very-fast", label: "とても速い", stepMs: 120 },
] as const;

export type AnimationSpeedId = (typeof ANIMATION_SPEEDS)[number]["id"];

export const DEFAULT_ANIMATION_SPEED: AnimationSpeedId = "normal";
