import {
  type BeneficialItemKind,
  type GameConfig,
  type HarmfulItemKind,
  type ItemEffectsState,
  type ItemEvent,
  type ItemInstance,
  type ItemPolicy,
  type ServiceId,
} from "../../../types/network";
import { BENEFICIAL_ITEM_KINDS, HARMFUL_ITEM_KINDS } from "../../../types/network";
import { GameEngineError } from "./errors";
import {
  consumeInventoryInstance,
  scheduleDelay,
  scheduleDetour,
  scheduleOversleep,
  scheduleSuspension,
} from "./itemEffects";
import { drawIndex, drawWeightedIndex, seedRng } from "./rng";

export interface PendingItemDiscard {
  item: ItemInstance;
  candidates: readonly ItemInstance[];
  nextItemRngState: string;
}

export interface ItemDropResult {
  inventory: ItemInstance[];
  effects: ItemEffectsState;
  events: ItemEvent[];
  pendingDiscard?: PendingItemDiscard;
  nextItemRngState: string;
}

export function seedItemRng(seed: string): string {
  return seedRng(`${seed}|items`);
}

function invalid(message: string): never {
  throw new GameEngineError("INVALID_STATE", message);
}

function ensurePool<T extends string>(pool: readonly T[], known: readonly T[], name: string): void {
  if (pool.length === 0 || pool.some((kind) => !known.includes(kind))) invalid(`${name} item pool is empty or invalid`);
}

function makeInstance(kind: BeneficialItemKind, turn: number, inventory: readonly ItemInstance[]): ItemInstance {
  const item = { id: `item-${turn}`, kind };
  if (inventory.some((held) => held.id === item.id)) invalid(`Duplicate item instance id ${item.id}`);
  return item;
}

/** Services at the arrival station a suspension may hit: never the one the player rides next. */
export function suspendableServices(arrivalServices: readonly ServiceId[], ridingServiceId: ServiceId): ServiceId[] {
  return arrivalServices.filter((serviceId) => serviceId !== ridingServiceId);
}

/**
 * Whether the player may oversleep on the service ridden next. Not on the one line a goal covers: the ride to its
 * end would be a gift, and could win such a game in its second turn (Issue #313).
 */
export function canOversleepOn(config: Pick<GameConfig, "coverServiceIds">, ridingServiceId: ServiceId): boolean {
  const covered = config.coverServiceIds ?? [];
  return covered.length !== 1 || covered[0] !== ridingServiceId;
}

/** The harmful kinds in play at one arrival: suspension needs a service it can hit, oversleeping a ride it may happen on. */
export function harmfulKindsAt(
  policy: ItemPolicy, suspendable: readonly ServiceId[], mayOversleep = true,
): readonly HarmfulItemKind[] {
  return policy.harmfulKinds.filter((kind) =>
    (kind !== "suspension" || suspendable.length > 0) && (kind !== "oversleep" || mayOversleep));
}

function applyHarmful(
  kind: HarmfulItemKind,
  turn: number,
  policy: ItemPolicy,
  inventory: readonly ItemInstance[],
  effects: ItemEffectsState,
  rngState: string,
  suspendable: readonly ServiceId[],
): ItemDropResult {
  const certificate = inventory.find((item) => item.kind === "delay-certificate");
  if (certificate) {
    const consumed = consumeInventoryInstance(inventory, certificate.id);
    return {
      inventory: consumed.inventory,
      effects: { ...effects, delayDueTurns: [...effects.delayDueTurns], suspensions: effects.suspensions.map((entry) => ({ ...entry })) },
      events: [{ type: "cancelled-by-certificate", item: kind, certificate: consumed.consumed }],
      nextItemRngState: rngState,
    };
  }

  if (kind === "delay") {
    const dueTurn = turn + policy.delayTurns;
    return {
      inventory: inventory.map((item) => ({ ...item })),
      effects: scheduleDelay(effects, dueTurn),
      events: [{ type: "harmful-scheduled", item: kind, effect: kind, dueTurn }],
      nextItemRngState: rngState,
    };
  }
  if (kind === "detour") {
    return { inventory: inventory.map((item) => ({ ...item })), effects: scheduleDetour(effects), events: [{ type: "harmful-scheduled", item: kind, effect: kind }], nextItemRngState: rngState };
  }
  if (kind === "oversleep") {
    return { inventory: inventory.map((item) => ({ ...item })), effects: scheduleOversleep(effects), events: [{ type: "harmful-scheduled", item: kind, effect: kind }], nextItemRngState: rngState };
  }

  if (suspendable.length === 0) invalid("Suspension requires a service the player is not riding");
  let serviceIndex = 0;
  let nextItemRngState = rngState;
  if (suspendable.length > 1) {
    const targetDraw = drawIndex(rngState, suspendable.length);
    serviceIndex = targetDraw.index;
    nextItemRngState = targetDraw.nextRngState;
  }
  const serviceId = suspendable[serviceIndex];
  if (serviceId === undefined) invalid("Suspension target service is missing");
  const expiresTurn = turn + policy.suspensionTurns;
  return {
    inventory: inventory.map((item) => ({ ...item })),
    effects: scheduleSuspension(effects, serviceId, expiresTurn),
    events: [{ type: "harmful-scheduled", item: kind, effect: kind, serviceId, expiresTurn }],
    nextItemRngState,
  };
}

/**
 * Resolve a single arrival's drop using only the serialized item RNG stream.
 * `suspendable` comes from `suspendableServices`, `mayOversleep` from `canOversleepOn`. A kind that is not in play
 * here is redrawn from the other harmful kinds, which gives each of them the same odds as leaving it out of the
 * pool; if there is no other kind, the arrival drops nothing.
 */
export function drawItemDrop(
  rngState: string,
  turn: number,
  policy: ItemPolicy,
  inventory: readonly ItemInstance[],
  effects: ItemEffectsState,
  suspendable: readonly ServiceId[],
  mayOversleep = true,
): ItemDropResult {
  ensurePool(policy.beneficialKinds, BENEFICIAL_ITEM_KINDS, "beneficial");
  ensurePool(policy.harmfulKinds, HARMFUL_ITEM_KINDS, "harmful");
  const dropDraw = drawIndex(rngState, 1000);
  const nothing = (nextItemRngState: string): ItemDropResult => ({
    inventory: inventory.map((item) => ({ ...item })),
    effects: { ...effects, delayDueTurns: [...effects.delayDueTurns], suspensions: effects.suspensions.map((entry) => ({ ...entry })) },
    events: [], nextItemRngState,
  });
  if (dropDraw.index >= policy.dropChancePerMille) return nothing(dropDraw.nextRngState);

  const harmfulDraw = drawIndex(dropDraw.nextRngState, 100);
  const harmful = harmfulDraw.index < policy.harmfulChancePercent;
  const pool: readonly string[] = harmful ? policy.harmfulKinds : policy.beneficialKinds;
  const kindDraw = pool.length === 1
    ? { index: 0, nextRngState: harmfulDraw.nextRngState }
    : harmful
      ? drawIndex(harmfulDraw.nextRngState, pool.length)
      : drawWeightedIndex(harmfulDraw.nextRngState, policy.beneficialWeights);
  const kind = pool[kindDraw.index];
  if (kind === undefined) invalid("Item pool draw did not resolve an item");
  if (harmful) {
    const possible = harmfulKindsAt(policy, suspendable, mayOversleep);
    let harmfulKind = kind as HarmfulItemKind;
    let nextRngState = kindDraw.nextRngState;
    if (!possible.includes(harmfulKind)) {
      if (possible.length === 0) return nothing(nextRngState);
      const redraw = possible.length === 1 ? { index: 0, nextRngState } : drawIndex(nextRngState, possible.length);
      harmfulKind = possible[redraw.index]!;
      nextRngState = redraw.nextRngState;
    }
    return applyHarmful(harmfulKind, turn, policy, inventory, effects, nextRngState, suspendable);
  }

  const item = makeInstance(kind as BeneficialItemKind, turn, inventory);
  if (inventory.length >= policy.inventoryCapacity) {
    const candidates = [...inventory.map((held) => ({ ...held })), item];
    return {
      inventory: inventory.map((held) => ({ ...held })),
      effects: { ...effects, delayDueTurns: [...effects.delayDueTurns], suspensions: effects.suspensions.map((entry) => ({ ...entry })) },
      events: [{ type: "pickup-pending-discard", item: { ...item }, candidates }],
      pendingDiscard: { item: { ...item }, candidates, nextItemRngState: kindDraw.nextRngState },
      nextItemRngState: kindDraw.nextRngState,
    };
  }
  return {
    inventory: [...inventory.map((held) => ({ ...held })), item],
    effects: { ...effects, delayDueTurns: [...effects.delayDueTurns], suspensions: effects.suspensions.map((entry) => ({ ...entry })) },
    events: [{ type: "pickup-retained", item: { ...item } }],
    nextItemRngState: kindDraw.nextRngState,
  };
}

/** Commit a full-inventory choice; any candidate, including the new pickup, may be discarded. */
export function resolvePendingItemDiscard(
  pending: PendingItemDiscard,
  inventory: readonly ItemInstance[],
  discardedId: string,
): { inventory: ItemInstance[]; events: ItemEvent[]; nextItemRngState: string } {
  if (!pending.candidates.some((item) => item.id === discardedId)) invalid(`Unknown discard choice ${discardedId}`);
  if (inventory.length !== pending.candidates.length - 1 ||
      pending.candidates.some((candidate) => candidate.id !== pending.item.id && !inventory.some((held) => held.id === candidate.id))) {
    invalid("Inventory no longer matches the pending discard");
  }
  const discarded = pending.candidates.find((item) => item.id === discardedId)!;
  const retained = pending.candidates.filter((item) => item.id !== discardedId);
  return {
    inventory: retained.map((item) => ({ ...item })),
    events: [
      { type: "discarded", item: { ...discarded } },
      ...(discardedId === pending.item.id ? [] : [{ type: "pickup-retained" as const, item: { ...pending.item } }]),
    ],
    nextItemRngState: pending.nextItemRngState,
  };
}
