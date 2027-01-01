// Round-3 policy decisions, plus rules for the three items-4 tickets that never fire without them. Every preview/transition uses production queries.
import * as engine from "../../../src/features/game/engine";
import type { BeneficialItemKind, ItemGameState, ItemInstance, ItemReroll, ItemRollAdjustment, ItemTurnCommand, PreRollItemCommand } from "../../../src/types/network";
import { isRollAdjustKind, legalAdjustments } from "../../../src/features/game/itemRollAdjust";

export type Policy = "greedy" | "random";
export const KEEP_PRIORITY: Readonly<Record<BeneficialItemKind, number>> = {
  deadhead: 7, "route-ticket": 6, "direction-ticket": 5, double: 4,
  "roll-adjust": 3, rapid: 2, "delay-certificate": 1,
  "roll-adjust-2": 3, "roll-adjust-3": 3, reroll: 4, "transfer-guide": 3.5, local: 3,
};

/** Greedy thresholds, in landing-score points (10 points = certain Yamanote, 1 = one new segment or one hop). */
const GUIDE_MIN_GAIN = { onTarget: 1, offTarget: 0.6 } as const;
const LOCAL_MIN_GAIN = 3;
const REROLL_MIN_GAIN = 2;
const DIE_FACES = [1, 2, 3, 4, 5, 6] as const;
/** Above every ordinary score, yet small enough that a clearing face does not swamp a six-face mean. */
const CLEAR_SCORE = 1_000;

/** Hops before a ride on `serviceId` can cover an open section, in its better direction. */
function rideHops(state: engine.ItemOptionPosition, network: engine.RailwayNetwork, serviceId: string): number {
  return Math.min(...engine.directionHint({ ...state, currentServiceId: serviceId }, network).directions.map((d) => d.targetHops));
}

/** The coverage-goal version of {@link landingScore}, with the same scale. */
function coverageScore(before: ItemGameState, after: engine.ItemOptionPosition, landing: engine.LandingOptions, network: engine.RailwayNetwork): number {
  const outlook = engine.coverageOutlook(after, network);
  const covered = engine.openCoverageSections(before, network).length - outlook.openSections.length;
  const total = landing.serviceWeights.reduce((a, b) => a + b, 0);
  const useful = landing.services.reduce((sum, id, index) => rideHops(after, network, id) === 0 ? sum + landing.serviceWeights[index]! : sum, 0);
  return covered + 10 * useful / total - (outlook.distances.get(after.currentStationId) ?? 12000);
}

type FaceScore = (face: number) => number;

/** Value of ending a plain ride of `face` stops: new segments, chance of boarding the target, distance to it. */
function landingScore(state: ItemGameState, network: engine.RailwayNetwork, turn: number, targetCertain: boolean = false): FaceScore {
  const targetSegments = new Set(engine.targetSegmentIds(state.config, network));
  const distances = engine.targetHopDistances(network, state.config.targetServiceId);
  const coverage = engine.isCoverageGoal(state.config);
  return (face) => {
    const moved = engine.advanceWithMode(state, { mode: "normal", pips: face }, network);
    if (moved.cleared) return CLEAR_SCORE;
    const arrival = { ...state, currentStationId: moved.stationId, completedSegmentIds: moved.completedSegmentIds };
    const landing = engine.itemLandingOptions(arrival, {
      turn, suspensions: state.effects.suspensions, boardTarget: coverage && targetCertain,
      ...(state.effects.detourPending ? { detourServiceId: state.currentServiceId } : {}),
    }, network).options;
    if (coverage) return coverageScore(state, arrival, landing, network);
    const index = landing.services.indexOf(state.config.targetServiceId);
    const probability = index < 0 ? 0 : targetCertain ? 1 : landing.serviceWeights[index]! / landing.serviceWeights.reduce((a, b) => a + b, 0);
    const added = moved.completedSegmentIds.filter((id) => targetSegments.has(id) && !state.completedSegmentIds.includes(id)).length;
    return added + 10 * probability - (distances.get(moved.stationId) ?? 12000);
  };
}

function meanScore(score: FaceScore): number {
  return DIE_FACES.reduce((sum, face) => sum + score(face), 0) / DIE_FACES.length;
}

/** Forced choices consume no policy draw, matching round 3's uniformPick. */
export function pick<T>(values: readonly T[], rng: string): { value: T; rng: string } {
  if (values.length === 0) throw new Error("Cannot choose from an empty pool");
  if (values.length === 1) return { value: values[0]!, rng };
  const drawn = engine.drawIndex(rng, values.length);
  return { value: values[drawn.index]!, rng: drawn.nextRngState };
}

export interface PolicyChoice {
  command: ItemTurnCommand;
  adjust: boolean;
  /** Whether a held reroll may be used once the die is known. */
  reroll: boolean;
  rng: string;
  decision: boolean;
}

export function choosePreRoll(state: ItemGameState, network: engine.RailwayNetwork, policy: Policy, rng: string): PolicyChoice {
  const none = { command: { items: [] }, adjust: false, reroll: false, rng, decision: false };
  if (state.effects.oversleepPending || engine.isDelayDue(state.effects, state.turn + 1)) return none;
  const hint = engine.directionHint(state, network);
  const coverage = engine.isCoverageGoal(state.config);
  const currentHops = hint.directions.find((d) => d.direction === state.direction)!.targetHops;
  const onTarget = coverage ? currentHops === 0 : state.currentServiceId === state.config.targetServiceId;
  const routes = engine.routeTicketOptions(state, { turn: state.turn + 1, suspensions: state.effects.suspensions }, network).options.services;
  const usable = [...new Set(state.inventory.map((item) => item.kind))].filter((kind) => {
    if (kind === "delay-certificate") return false;
    if (kind === "direction-ticket") return !engine.hasFixedDirection(state.config, state.currentServiceId) && hint.directions.length === 2;
    if (kind === "route-ticket") return routes.length >= 2;
    return true;
  });
  // Reference greedy boards Yamanote even when suspension leaves it the only eligible route.
  // A coverage goal boards the first other line that covers an open section at once.
  const targetRoute = coverage
    ? routes.find((serviceId) => serviceId !== state.currentServiceId && rideHops(state, network, serviceId) === 0)
    : state.config.targetServiceId;
  const boardsTarget = policy === "greedy" && !onTarget && targetRoute !== undefined
    && state.inventory.some((item) => item.kind === "route-ticket") && routes.includes(targetRoute);
  if (usable.length === 0 && !boardsTarget) return none;
  let kind: ItemInstance["kind"] | null = null;
  let route = targetRoute ?? state.currentServiceId;
  if (policy === "random") {
    const chosen = pick(usable, rng);
    kind = chosen.value;
    rng = chosen.rng;
  } else {
    const has = (value: BeneficialItemKind): boolean => usable.includes(value);
    const targets = coverage ? [] : engine.targetSegmentIds(state.config, network);
    const remains = coverage || targets.some((id) => !state.completedSegmentIds.includes(id));
    if (has("deadhead") && remains && engine.deadheadDestination(state, network).distance >= 3) kind = "deadhead";
    else if (boardsTarget) kind = "route-ticket";
    else if (has("direction-ticket") && hint.closerDirections.length > 0 && !hint.closerDirections.includes(state.direction)) kind = "direction-ticket";
    else if (has("double") && onTarget) kind = "double";
    else if (has("rapid") && engine.rapidHeadsTowardTarget(state, network)) kind = "rapid";
    else if (has("route-ticket") && !onTarget && routes.length >= 2) {
      const ranked = routes.map((serviceId) => ({ serviceId, distance: rideHops(state, network, serviceId) }));
      const best = ranked.reduce((a, b) => b.distance < a.distance ? b : a);
      if (best.serviceId !== state.currentServiceId && best.distance < currentHops) {
        kind = "route-ticket";
        route = best.serviceId;
      }
    }
    if ((kind === null || kind === "rapid") && (has("transfer-guide") || has("local"))) {
      const score = landingScore(state, network, state.turn + 1);
      const expected = meanScore(score);
      const guideGain = has("transfer-guide") ? meanScore(landingScore(state, network, state.turn + 1, true)) - expected : 0;
      if (has("transfer-guide") && guideGain >= (onTarget ? GUIDE_MIN_GAIN.onTarget : GUIDE_MIN_GAIN.offTarget)) kind = "transfer-guide";
      else if (has("local") && score(1) - expected >= LOCAL_MIN_GAIN) kind = "local";
    }
  }
  const base = { ...none, rng, decision: true };
  const adjustmentKind = kind !== null && isRollAdjustKind(kind);
  if (kind === null) return { ...base, adjust: true, reroll: true };
  if (adjustmentKind) return { ...base, adjust: true };
  if (kind === "reroll") return { ...base, reroll: true };
  const instanceId = state.inventory.find((item) => item.kind === kind)!.id;
  let action: PreRollItemCommand;
  if (kind === "route-ticket") {
    if (policy === "random") {
      const chosen = pick(routes, rng);
      route = chosen.value;
      rng = chosen.rng;
    }
    action = { kind, instanceId, serviceId: route };
  } else if (kind === "direction-ticket") {
    let direction = hint.closerDirections[0] ?? state.direction;
    if (policy === "random") {
      const chosen = pick(hint.directions.map((d) => d.direction), rng);
      direction = chosen.value;
      rng = chosen.rng;
    }
    action = { kind, instanceId, direction };
  } else if (kind === "double" || kind === "rapid" || kind === "deadhead" || kind === "transfer-guide" || kind === "local") action = { kind, instanceId };
  else throw new Error(`Unexpected usable kind ${kind}`);
  return { ...base, command: { items: [action] }, rng };
}

export interface AdjustmentOptions {
  /** Maximum adjusted die face; omitted when the policy is unbounded above. */
  maxFace?: number;
}

export function chooseAdjustment(state: ItemGameState, network: engine.RailwayNetwork, policy: Policy, allowed: boolean, rng: string, options: AdjustmentOptions = {}): { adjustment: ItemRollAdjustment | null; rng: string } {
  const pending = state.pending;
  if (!allowed || pending?.kind !== "roll" || pending.command.items.length > 0 || state.effects.oversleepPending || engine.isDelayDue(state.effects, pending.turn)) return { adjustment: null, rng };
  const maxFace = options.maxFace ?? Number.POSITIVE_INFINITY;
  const choices = legalAdjustments(pending.rawRoll, state.inventory)
    .filter(({ delta }) => pending.rawRoll + delta <= maxFace);
  if (choices.length === 0) return { adjustment: null, rng };
  if (policy === "random") {
    const chosen = pick(choices, rng);
    return { adjustment: chosen.value ?? null, rng: chosen.rng };
  }
  const score = landingScore(state, network, pending.turn);
  let bestScore = score(pending.rawRoll);
  let adjustment: ItemRollAdjustment | null = null;
  for (const choice of choices) {
    const value = score(pending.rawRoll + choice.delta);
    if (value > bestScore) {
      bestScore = value;
      adjustment = { ...choice };
    }
  }
  return { adjustment, rng };
}

/** Replaces `adjustment` with a reroll when one is held and, for greedy, the average face is clearly better. */
export function chooseReroll(state: ItemGameState, network: engine.RailwayNetwork, policy: Policy, allowed: boolean, adjustment: ItemRollAdjustment | null): ItemRollAdjustment | ItemReroll | null {
  const pending = state.pending;
  const ticket = state.inventory.find((item) => item.kind === "reroll");
  if (!allowed || !ticket || pending?.kind !== "roll" || pending.command.items.length > 0) return adjustment;
  const reroll: ItemReroll = { instanceId: ticket.id, reroll: true };
  if (policy === "random") return reroll;
  const score = landingScore(state, network, pending.turn);
  return meanScore(score) - score(pending.rawRoll + (adjustment?.delta ?? 0)) >= REROLL_MIN_GAIN ? reroll : adjustment;
}

export function chooseDiscard(candidates: readonly ItemInstance[], policy: Policy, rng: string): { instanceId: string; rng: string } {
  if (candidates.length === 0) throw new Error("Empty discard pool");
  if (policy === "random") {
    const chosen = pick(candidates, rng);
    return { instanceId: chosen.value.id, rng: chosen.rng };
  }
  const priority = (item: ItemInstance): number => {
    if (!(item.kind in KEEP_PRIORITY)) throw new Error("Harmful item in inventory");
    return KEEP_PRIORITY[item.kind as BeneficialItemKind];
  };
  const lowest = candidates.reduce((a, b) => priority(b) <= priority(a) ? b : a);
  return { instanceId: lowest.id, rng };
}
