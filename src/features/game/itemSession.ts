// Item decisions are pure transitions. Only the save effect acknowledges a
// committing/resolving state, so no outcome is presented before a write attempt.
import type {
  DeepReadonly, GameConfig, ItemGameState, ItemRollDecision, ItemTurnCommand, LandingChoice,
  ItemTurnRecord,
} from "../../types/network";
import {
  beginItemTurn, coverageOutlook, createItemGame, deadheadDestination, directionHint, finishItemTurn,
  hasFixedDirection, isCoverageGoal, isItemSave, nextStationId,
  rapidHeadsTowardTarget, resolveItemDiscard, routeTicketOptions,
  type ItemOptionPosition, type ItemTurnEvent, type ItemTurnResult, type MoveEvent, type RailwayNetwork,
} from "./engine";
import type { GameAction, GameSession, LastMove, MoveAnimation } from "./gameSession";
import { MAX_MOVE_DURATION_MS } from "./animation/timeline";
import type { ProgressState } from "./animation/displayedProgress";
import { endpointKindAt } from "./gameSummary";
import { isAfterRollKind, legalAdjustments, type RollAdjustmentChoice } from "./itemRollAdjust";

export interface ItemActionIdentity {
  sessionId: number;
  /** Top-level engine turn: only fully completed turns count. */
  turn: number;
  decisionRevision: number;
}

export type ItemSessionAction = ItemActionIdentity & (
  | { type: "item-draft"; command: ItemTurnCommand }
  | { type: "item-commit" }
  | { type: "item-save-attempted" }
  | { type: "item-adjust"; decision: ItemRollDecision | null }
  | { type: "item-discard"; instanceId: string }
);

export interface ItemSessionState {
  readonly decisionRevision: number;
  readonly leaveAfterSave?: true;
  readonly draft: DeepReadonly<ItemTurnCommand>;
  readonly stagedAnimation: MoveAnimation | null;
  readonly beforeMove: ProgressState | null;
  readonly events: readonly ItemTurnEvent[];
}

export function itemActionIdentity(session: GameSession): ItemActionIdentity {
  return { sessionId: session.sessionId, turn: session.game.turn,
    decisionRevision: session.item?.decisionRevision ?? 0 };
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

function hasRollDecision(game: ItemGameState): boolean {
  const { adjustments, rerollInstanceId } = rollDecisionOptions(game);
  return adjustments.length > 0 || rerollInstanceId !== null;
}

/** The faces of a die: a roll without tickets never reaches further than this many stops. */
const MAX_DIE_FACE = 6;

/** Whether 乗換案内 can pay off this turn, looking only at the stops one die can reach on the current ride. */
export type TransferGuideOutlook = "reachable" | "out-of-reach" | "suspended";

function transferGuideOutlook(
  position: ItemOptionPosition, suspendedServiceIds: readonly string[], network: RailwayNetwork,
): TransferGuideOutlook {
  const goalServiceIds = isCoverageGoal(position.config)
    ? [...coverageOutlook(position, network).openServiceIds] : [position.config.targetServiceId];
  const running = goalServiceIds.filter((serviceId) => !suspendedServiceIds.includes(serviceId));
  if (running.length === 0) return "suspended";
  const targetStops = new Set(running.flatMap((serviceId) => network.servicesById.get(serviceId)!.stationIds));
  let stationId: string | undefined = position.currentStationId;
  for (let stop = 0; stop < MAX_DIE_FACE; stop += 1) {
    stationId = nextStationId(network, position.currentServiceId, stationId, position.direction);
    if (stationId === undefined) return "out-of-reach";
    if (targetStops.has(stationId)) return "reachable";
  }
  return "out-of-reach";
}

export function createItemSession(
  config: GameConfig, seed: string, network: RailwayNetwork, sessionId: number,
  restored?: ItemGameState,
): GameSession {
  const game = restored ?? createItemGame(config, seed, network);
  const session: GameSession = {
    sessionId, game, phase: game.pending?.kind === "discard" ? "awaiting-discard"
      : game.pending?.kind === "roll" ? "awaiting-adjust" : "idle",
    lastMove: itemLastMove(game.pending?.kind === "discard" ? game.pending.record : game.movementHistory.at(-1), network), animation: null,
    item: { decisionRevision: 0, draft: { items: [] }, stagedAnimation: null, beforeMove: null, events: (game.pending?.kind === "discard" ? game.pending.record : game.movementHistory.at(-1))?.itemEvents ?? [] },
  };
  // A persisted roll that no ticket can change never needs a UI decision.
  if (game.pending?.kind === "roll" && !hasRollDecision(game)) {
    return stageResolution(session, finishItemTurn(game, null, network));
  }
  return session;
}

export function itemLastMove(record: DeepReadonly<ItemTurnRecord> | undefined, network: RailwayNetwork): LastMove | null {
  if (!record) return null;
  if (record.kind === "deadhead") return {
    roll: null, itemRecord: record, unusedPips: 0, stopReason: "relocation",
    stopStationId: record.toStationId, serviceId: record.relocation.serviceId,
    direction: record.relocation.direction, endpointKind: null, landing: null,
  };
  const { resolvedRide: ride, landing, landingSnapshot: snapshot } = record;
  const service = snapshot?.services.find((candidate) => candidate.serviceId === landing?.serviceId);
  return {
    roll: record.effectiveFace, itemRecord: record, unusedPips: record.unusedPips, stopReason: record.stopReason,
    stopStationId: record.toStationId, serviceId: ride.serviceId, direction: ride.direction,
    endpointKind: endpointKindAt(network, ride.serviceId, record.toStationId),
    landing: landing && snapshot && service ? {
      type: "landing-resolved", stationId: record.toStationId,
      serviceCandidates: snapshot.services.map((candidate) => candidate.serviceId),
      serviceId: landing.serviceId, serviceDrawRequired: snapshot.services.length > 1,
      directionCandidates: service.directions, direction: landing.direction,
      directionDrawRequired: service.directions.length > 1, changedService: ride.serviceId !== landing.serviceId,
    } : null,
  };
}

function movementEvents(events: readonly ItemTurnEvent[]): MoveEvent[] {
  return events.filter((event): event is MoveEvent => event.type === "segment-traversed" ||
    event.type === "goal-reached" || event.type === "endpoint-reached" || event.type === "landing-resolved");
}

function stageResolution(session: GameSession, result: ItemTurnResult): GameSession {
  const revision = session.item!.decisionRevision + 1;
  const record = result.record ?? (result.state.pending?.kind === "discard" ? result.state.pending.record : null);
  return {
    ...session, game: result.state, phase: "resolving", animation: null,
    item: { ...session.item!, decisionRevision: revision, draft: { items: [] }, events: result.events,
      beforeMove: { currentStationId: session.game.currentStationId, currentServiceId: session.game.currentServiceId,
        completedSegmentIds: session.game.completedSegmentIds },
      stagedAnimation: record ? {
        sessionId: session.sessionId, turn: result.state.turn, decisionRevision: revision + 1,
        fromStationId: record.fromStationId, events: movementEvents(result.events), maxDurationMs: MAX_MOVE_DURATION_MS,
      } : null },
  };
}

function matches(session: GameSession, action: ItemActionIdentity): boolean {
  return session.sessionId === action.sessionId && session.game.turn === action.turn &&
    session.item?.decisionRevision === action.decisionRevision;
}

export function reduceItemSession(session: GameSession, action: GameAction, network: RailwayNetwork): GameSession {
  const { game, item } = session;
  if (!isItemSave(game) || !item) return session;
  if (action.type === "animation-finished") {
    const animation = session.animation;
    if (session.phase !== "animating" || !animation || action.sessionId !== session.sessionId ||
        action.turn !== game.turn || action.turn !== animation.turn || action.decisionRevision !== item.decisionRevision) return session;
    return { ...session, animation: null, phase: game.pending?.kind === "discard" ? "awaiting-discard" : "idle",
      item: { ...item, decisionRevision: item.decisionRevision + 1 } };
  }
  if (!("decisionRevision" in action) || !matches(session, action)) return session;
  switch (action.type) {
    case "item-draft":
      if (session.phase !== "idle" || game.status !== "playing") return session;
      return { ...session, item: { ...item, decisionRevision: item.decisionRevision + 1,
        draft: { items: action.command.items.map((choice) => ({ ...choice })) } } };
    case "item-commit": {
      if (session.phase !== "idle" || game.status !== "playing" || game.pending) return session;
      const result = beginItemTurn(game, item.draft, network);
      if (result.state.pending?.kind !== "roll") return stageResolution(session, result);
      return { ...session, game: result.state, phase: "committing",
        item: { ...item, draft: { items: [] }, decisionRevision: item.decisionRevision + 1 } };
    }
    case "item-save-attempted": {
      if (session.phase === "committing") {
        if (!hasRollDecision(game)) return stageResolution(session, finishItemTurn(game, null, network));
        return { ...session, phase: "awaiting-adjust", item: { ...item, decisionRevision: item.decisionRevision + 1 } };
      }
      if (session.phase !== "resolving") return session;
      const record = game.pending?.kind === "discard" ? game.pending.record : game.movementHistory.at(-1);
      return { ...session, phase: item.stagedAnimation ? "animating" : "idle",
        lastMove: itemLastMove(record, network), animation: item.stagedAnimation,
        item: { ...item, stagedAnimation: null, beforeMove: null, decisionRevision: item.decisionRevision + 1 } };
    }
    case "item-adjust":
      if (session.phase !== "awaiting-adjust") return session;
      return stageResolution(session, finishItemTurn(game, action.decision, network));
    case "item-discard": {
      if (session.phase !== "awaiting-discard") return session;
      const result = resolveItemDiscard(game, action.instanceId);
      // Movement was already shown (or omitted on resume); discard never replays it.
      return { ...session, game: result.state, phase: "resolving",
        item: { ...item, events: [...item.events, ...result.events], stagedAnimation: null,
          decisionRevision: item.decisionRevision + 1 } };
    }
    default:
      return session;
  }
}

export type ItemUnavailableReason = "completed" | "decision-pending" | "forced-turn" | "passive"
  | "after-roll" | "item-already-selected" | "no-route-choice" | "fixed-direction" | "no-rapid-stop"
  | "single-direction" | "suspended-route";

export interface ItemSessionView {
  readonly phase: GameSession["phase"];
  readonly identity: Readonly<ItemActionIdentity>;
  readonly inventory: DeepReadonly<ItemGameState["inventory"]>;
  readonly position: Readonly<{ currentStationId: string; currentServiceId: string; direction: LandingChoice["direction"] }>;
  readonly draft: DeepReadonly<ItemTurnCommand>;
  readonly usableItems: readonly {
    readonly instanceId: string;
    readonly kind: ItemGameState["inventory"][number]["kind"];
    readonly usable: boolean;
    readonly reason: ItemUnavailableReason | null;
    readonly selected: boolean;
    readonly recommended: boolean;
  }[];
  readonly hints: {
    readonly routes: readonly { readonly serviceId: string; readonly isYamanote: boolean; readonly selectable: boolean;
      readonly direction: DeepReadonly<ReturnType<typeof directionHint>> }[];
    readonly direction: DeepReadonly<ReturnType<typeof directionHint>>;
    readonly rapidHeadsTowardYamanote: boolean;
    readonly deadheadDestination: DeepReadonly<ReturnType<typeof deadheadDestination>>;
    readonly deadheadRecommended: boolean;
    /** Where 各停券 goes from here; null at a terminus. */
    readonly localStopId: string | null;
    readonly transferGuide: TransferGuideOutlook;
    readonly suspensionIgnored: boolean;
    readonly suspendedServiceIds: readonly string[];
  };
  readonly decision: null | {
    readonly kind: "adjust";
    readonly turn: number;
    readonly rawRoll: number;
    readonly resolvedRide: DeepReadonly<LandingChoice>;
    readonly choices: readonly RollAdjustmentChoice[];
    /** The held reroll ticket; absent when there is none. */
    readonly rerollInstanceId?: string;
    readonly canContinue: true;
  } | { readonly kind: "discard"; readonly turn: number; readonly candidates: DeepReadonly<ItemGameState["inventory"]>;
    readonly newItemInstanceId: string };
  readonly effects: DeepReadonly<ItemGameState["effects"]>;
  readonly events: DeepReadonly<readonly ItemTurnEvent[]>;
}

/** S9 consumes this view, not the internal pending transcript during a save. */
export function itemSessionView(session: GameSession, network: RailwayNetwork): ItemSessionView | null {
  const { game, item } = session;
  if (!isItemSave(game) || !item) return null;
  const pending = game.pending;
  const arrived = pending?.kind === "discard" && (session.phase === "animating" || session.phase === "awaiting-discard")
    ? pending.position : game;
  const position = { config: game.config, currentStationId: arrived.currentStationId,
    currentServiceId: arrived.currentServiceId, direction: arrived.direction,
    completedSegmentIds: arrived.completedSegmentIds };
  const routes = routeTicketOptions(position, { turn: arrived.turn + 1, suspensions: arrived.effects.suspensions }, network);
  const direction = directionHint(position, network);
  const forced = arrived.effects.oversleepPending || arrived.effects.delayDueTurns.includes(arrived.turn + 1);
  const selected = item.draft.items[0];
  const destination = deadheadDestination(position, network);
  const deadheadRecommended = destination.distance > 0;
  const service = network.servicesById.get(position.currentServiceId)!;
  const rapidAvailable = !service.circular || service.stationIds.some((id) => (network.servicesByStation.get(id)?.length ?? 0) >= 2);
  const rollOptions = rollDecisionOptions(game);
  const decision: ItemSessionView["decision"] = session.phase === "awaiting-adjust" && pending?.kind === "roll" ? {
    kind: "adjust", turn: pending.turn, rawRoll: pending.rawRoll, resolvedRide: pending.resolvedRide,
    choices: rollOptions.adjustments, canContinue: true,
    ...(rollOptions.rerollInstanceId === null ? {} : { rerollInstanceId: rollOptions.rerollInstanceId }),
  } : session.phase === "awaiting-discard" && pending?.kind === "discard" ? {
    kind: "discard", turn: pending.turn, candidates: pending.candidates, newItemInstanceId: pending.item.id,
  } : null;
  const suspendedServiceIds = [...new Set(arrived.effects.suspensions
    .filter((suspension) => suspension.expiresTurn >= arrived.turn + 1)
    .map((suspension) => suspension.serviceId))];
  const transferGuide = transferGuideOutlook(position, suspendedServiceIds, network);
  const hasRouteChoice = routes.candidates.some((candidate) =>
    routes.candidates.length > 1 || candidate.serviceId !== position.currentServiceId);
  const hasSuspendedAlternative = !routes.suspensionIgnored && suspendedServiceIds.some((serviceId) =>
    serviceId !== position.currentServiceId && network.servicesByStation.get(position.currentStationId)?.includes(serviceId));
  return {
    phase: session.phase, identity: itemActionIdentity(session), inventory: arrived.inventory, position,
    draft: item.draft, effects: arrived.effects, decision,
    // Arrival notices are withheld until the result has had its save attempt.
    events: session.phase === "resolving" || session.phase === "committing" ? [] : item.events,
    hints: {
      routes: routes.candidates.map((candidate) => ({ serviceId: candidate.serviceId, isYamanote: candidate.isTarget,
        selectable: routes.candidates.length > 1 || candidate.serviceId !== position.currentServiceId,
        direction: directionHint({ ...position, currentServiceId: candidate.serviceId }, network) })),
      direction, rapidHeadsTowardYamanote: rapidHeadsTowardTarget(position, network),
      deadheadDestination: destination, deadheadRecommended, suspensionIgnored: routes.suspensionIgnored,
      localStopId: nextStationId(network, position.currentServiceId, position.currentStationId, position.direction) ?? null,
      transferGuide,
      suspendedServiceIds,
    },
    usableItems: arrived.inventory.map((owned) => {
      let reason: ItemUnavailableReason | null = null;
      if (game.status !== "playing") reason = "completed";
      else if (owned.kind === "delay-certificate") reason = "passive";
      else if (isAfterRollKind(owned.kind) && decision?.kind === "adjust") reason = null;
      else if (session.phase !== "idle") reason = "decision-pending";
      else if (forced) reason = "forced-turn";
      else if (isAfterRollKind(owned.kind)) reason = "after-roll";
      else if (owned.kind === "route-ticket" && !hasRouteChoice) reason = hasSuspendedAlternative ? "suspended-route" : "no-route-choice";
      else if (owned.kind === "direction-ticket" && hasFixedDirection(game.config, position.currentServiceId)) reason = "fixed-direction";
      else if (owned.kind === "direction-ticket" && direction.directions.length !== 2) reason = "single-direction";
      else if (owned.kind === "rapid" && !rapidAvailable) reason = "no-rapid-stop";
      return { instanceId: owned.id, kind: owned.kind, usable: reason === null, reason,
        selected: selected?.instanceId === owned.id,
        recommended: owned.kind === "deadhead" ? deadheadRecommended
          : owned.kind === "rapid" ? rapidHeadsTowardTarget(position, network)
          : owned.kind === "transfer-guide" ? transferGuide === "reachable" : true };
    }),
  };
}
