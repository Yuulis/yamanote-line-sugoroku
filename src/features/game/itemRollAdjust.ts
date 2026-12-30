import type { BeneficialItemKind, ItemGameState, ItemInstance, ItemKind, RollAdjustDelta } from "../../types/network";

export type RollAdjustKind = Extract<BeneficialItemKind, "roll-adjust" | "roll-adjust-2" | "roll-adjust-3">;

export interface RollAdjustmentChoice {
  readonly delta: RollAdjustDelta;
  readonly instanceId: string;
}

export const ROLL_ADJUST_MAGNITUDE: Readonly<Record<RollAdjustKind, 1 | 2 | 3>> = {
  "roll-adjust": 1,
  "roll-adjust-2": 2,
  "roll-adjust-3": 3,
};

export function isRollAdjustKind(kind: ItemKind): kind is RollAdjustKind {
  return Object.prototype.hasOwnProperty.call(ROLL_ADJUST_MAGNITUDE, kind);
}

/** Items used after seeing the die: the adjustment tickets and the reroll. */
export function isAfterRollKind(kind: ItemKind): kind is RollAdjustKind | "reroll" {
  return kind === "reroll" || isRollAdjustKind(kind);
}

export function isRollAdjustDeltaForKind(kind: ItemKind, delta: unknown): delta is RollAdjustDelta {
  if (!isRollAdjustKind(kind)) return false;
  const magnitude = ROLL_ADJUST_MAGNITUDE[kind];
  return delta === magnitude || delta === -magnitude;
}

export function isAdjustedFaceInRange(face: number): boolean {
  return Number.isSafeInteger(face) && face >= 1;
}

export function legalAdjustments(
  rawRoll: number,
  inventory: readonly ItemInstance[],
): readonly RollAdjustmentChoice[] {
  const choices = new Map<RollAdjustDelta, RollAdjustmentChoice>();
  for (const [kind, magnitude] of Object.entries(ROLL_ADJUST_MAGNITUDE) as [RollAdjustKind, 1 | 2 | 3][]) {
    const instance = inventory.find((item) => item.kind === kind);
    if (!instance) continue;
    for (const delta of [-magnitude, magnitude] as RollAdjustDelta[]) {
      if (isAdjustedFaceInRange(rawRoll + delta)) choices.set(delta, { delta, instanceId: instance.id });
    }
  }
  return [...choices.values()].sort((left, right) => left.delta - right.delta);
}

/** What the player may still do to a revealed die: spend an adjustment ticket or a reroll ticket. */
export interface RollDecisionOptions {
  readonly adjustments: readonly RollAdjustmentChoice[];
  readonly rerollInstanceId: string | null;
}

const NO_ROLL_OPTIONS: RollDecisionOptions = { adjustments: [], rerollInstanceId: null };

export function rollDecisionOptions(game: ItemGameState): RollDecisionOptions {
  const pending = game.pending;
  if (pending?.kind !== "roll" || pending.command.items.length > 0 ||
      game.effects.oversleepPending || game.effects.delayDueTurns.includes(pending.turn)) return NO_ROLL_OPTIONS;
  return {
    adjustments: legalAdjustments(pending.rawRoll, game.inventory),
    rerollInstanceId: game.inventory.find((item) => item.kind === "reroll")?.id ?? null,
  };
}

export function hasRollDecision(game: ItemGameState): boolean {
  const { adjustments, rerollInstanceId } = rollDecisionOptions(game);
  return adjustments.length > 0 || rerollInstanceId !== null;
}
