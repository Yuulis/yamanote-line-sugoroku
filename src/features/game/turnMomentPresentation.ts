import type { Direction } from "../../types/network";
import type { RailwayNetwork } from "./engine";
import { directionHint, isItemSave, nextStationId, platformPosition, targetHopDistances } from "./engine";
import type { SegmentFlashRequest } from "../map/railwayLayers";
import type { DisplayedProgress } from "./animation/displayedProgress";
import { segmentFlashFeatureIds, type TurnRevealStageKey, type RollAttempt } from "./animation/turnMoments";
import { lastMoveOf, type GameSession, type LastMove } from "./gameSession";
import { deriveCollectionProgress, type CollectionProgress, type CollectionVisit } from "./collectionProgress";
import { createGoalModel, type GoalModel } from "./goalModel";
import { deriveGoalProximity, type TargetProximity } from "./targetProximity";
import { compactRollFor, compactRollText, effectChipModels, type EffectChipModel } from "./hudPresentation";
import { arrivalLogText, arrivalSummary, displayedRide, itemTurnAnnouncement, landingText, lastRollText, mainStationName, stationName, turnMomentAnnouncement } from "./presentation";
import type { PresentationResolver } from "./presentationResolver";
import type { ItemSessionView } from "./itemSession";
import { progressMilestoneToast, targetSegmentsMilestoneToast, turnToasts, type ToastInput } from "./toastQueue";
import { deriveProgressCrossings, type MilestoneFlash } from "./progressMilestones";
import { maskTurnMomentItemView } from "./turnMomentItems";
import { adjustmentLandings, displayedHeading, firstTargetCompletionTurn, type AdjustmentLanding, type GoalGuidance } from "./mapGuidance";
import { turnLogRoll, type TurnLogArrival, type TurnLogRoll } from "./turnLog";
import { deriveTurnResult, shortTurnResultRide, type TurnResultModel, type TurnResultRide } from "./turnResultCard";
import {
  buildGuideCopy,
  createGuideCandidate,
  type GuideCandidate,
  type GuideCopyRequest,
} from "./firstPlayGuide";

export type TurnPublicationPhase = "pre-move" | "moving" | TurnRevealStageKey | "published";
export type PresentationCandidateRow = ReturnType<PresentationResolver["candidateRows"]>[number];
export type TurnRevealState = TurnRevealStageKey | "waiting" | "done";

export interface MilestoneAnnouncementCandidate {
  readonly key: string;
  readonly text: string;
}

export type MilestoneAnnouncementSurface = "panel" | "adjustment" | "discard";

export interface OrdinaryAnnouncement {
  readonly baseText: string;
  readonly milestoneCandidate: MilestoneAnnouncementCandidate | null;
}

export interface MilestoneAnnouncementCommit {
  readonly sessionId: number;
  readonly surface: MilestoneAnnouncementSurface | null;
  readonly text: string | null;
  readonly ordinary: OrdinaryAnnouncement | null;
}

export interface TurnMomentDisplayInput {
  session: GameSession;
  network: RailwayNetwork;
  presentation: PresentationResolver;
  /** The single progress input is the already-derived displayedProgress result. */
  progress: DisplayedProgress;
  attempt: RollAttempt | null;
  revealStage: TurnRevealState;
  restoredOrOmitted: boolean;
  itemView?: ItemSessionView | null;
  /** Session-entry history is distinct from a fresh result with motion omitted. */
  restoredHistory?: boolean;
  /** The last committed classic summary, with any suffix kept subject to the panel's hold. */
  previousClassicAnnouncement?: OrdinaryAnnouncement;
  /** Key of the reveal being presented; it keys the arrival's segment flash. */
  revealKey?: string | null;
  /** Latest turn the session was entered with; a completion at or before it is never announced as new. */
  entryTurn?: number;
}

/** Shared gameplay values, publication permissions and HUD progress models. */
export interface TurnMomentDisplay {
  phase: TurnPublicationPhase;
  turn: number;
  progress: DisplayedProgress;
  ride: Readonly<{ serviceId: string; direction: Direction }>;
  proximity: TargetProximity | null;
  collection: CollectionProgress;
  milestoneFlash: MilestoneFlash | null;
  markerBearing: number | null;
  goalGuidance: GoalGuidance | null;
  /** Exact landing per legal choice; non-empty only while the adjustment decision is visible. */
  adjustmentLandings: readonly AdjustmentLanding[];
  rollText: string;
  arrivalText: string | null;
  /** Visual counterparts of `rollText` and `arrivalText` for the log. */
  logRoll: TurnLogRoll;
  logArrival: TurnLogArrival | null;
  /** The ride the log's draw row shows; null while nothing is decided or its draw is still running. */
  logRide: TurnResultRide | null;
  lotteryText: string;
  lotteryDisplayText: string;
  candidateRows: readonly PresentationCandidateRow[];
  candidateDrawSlotCount: number;
  readonly lotteryCandidateServiceIds: readonly string[];
  showClear: boolean;
  itemView: ItemSessionView | null;
  decision: ItemSessionView["decision"];
  effectModels: readonly EffectChipModel[];
  showItemNotice: boolean;
  /** Publication permits fallback/completion copy even when there are no item events. */
  itemNoticePublished: boolean;
  itemNoticeMove: LastMove | null;
  /** Base copy before any milestone sentence is composed by GamePanel. */
  announcement: string;
  milestoneCandidate: MilestoneAnnouncementCandidate | null;
  /** Turn number only when announcement currently contains this published turn's result summary. */
  summaryTurn: number | null;
  clearAnnouncement: string;
  toastInputs: readonly ToastInput[];
  canRoll: boolean;
  canSkip: boolean;
  itemUseLocked: boolean;
  /** Map flash of the segments this arrival newly completed; non-null during `arrival` or `segment-flash`. */
  segmentFlash: SegmentFlashRequest | null;
  /** Publication-gated 「前のターン」 card model; components read only this. */
  turnResult: TurnResultModel | null;
  /** Immutable guide hints from the published result; components do not inspect engine records. */
  guideCandidates: readonly GuideCandidate[];
}

const PRE_MOVE_STAGES = new Set<RollAttempt["stage"]>(["waiting-roll", "tumble", "awaiting-adjust", "waiting-record", "stamps"]);
const EMPTY_LOTTERY_CANDIDATE_SERVICE_IDS: readonly string[] = Object.freeze([]);
/** Phases announced with the arrival copy: `turnMomentAnnouncement` words these stages identically. */
const ARRIVAL_COPY_PHASES: ReadonlySet<TurnPublicationPhase> = new Set(["arrival", "segment-flash", "lottery-flip", "lottery-settle"]);

function publicationPhase(input: TurnMomentDisplayInput): TurnPublicationPhase {
  if (input.restoredOrOmitted) return "published";
  if (input.attempt && PRE_MOVE_STAGES.has(input.attempt.stage)) return "pre-move";
  if (input.session.phase === "animating") return "moving";
  if (input.revealStage === "segment-flash") return "segment-flash";
  if (input.revealStage === "lottery-flip") return "lottery-flip";
  if (input.revealStage === "lottery-settle") return "lottery-settle";
  if (input.revealStage === "pickup" && hasPickup(input.session.lastMove)) return "pickup";
  if (input.revealStage === "done") return "published";
  if (input.revealStage === "arrival" || input.revealStage === "waiting") return "arrival";
  return "published";
}

function previousLastMove(input: TurnMomentDisplayInput): LastMove | null {
  return input.attempt?.origin.previousLastMove ?? null;
}

function originProgress(input: TurnMomentDisplayInput): DisplayedProgress {
  const origin = input.attempt?.origin;
  if (!origin) return input.progress;
  return {
    stationId: origin.stationId,
    position: platformPosition(input.network, origin.ride.serviceId, origin.stationId),
    completedSegmentIds: origin.completedSegmentIds,
    stepsCompleted: 0,
  };
}

function arrivalProgress(input: TurnMomentDisplayInput): DisplayedProgress {
  const { session, network, progress } = input;
  const move = session.lastMove;
  if (!move) return progress;
  return {
    ...progress,
    stationId: move.stopStationId,
    previousStationId: network.segmentsById.get(move.itemRecord?.traversedSegmentIds.at(-1) ?? "")?.from,
    position: platformPosition(network, move.serviceId, move.stopStationId),
  };
}

function visibleLastMove(input: TurnMomentDisplayInput, phase: TurnPublicationPhase): LastMove | null {
  return phase === "pre-move" ? previousLastMove(input)
    : phase === "moving" && input.attempt ? previousLastMove(input) : input.session.lastMove;
}

function visibleProgress(input: TurnMomentDisplayInput, phase: TurnPublicationPhase, lotteryPublished: boolean): DisplayedProgress {
  if (phase === "pre-move") return originProgress(input);
  if (phase === "moving") return input.progress;
  return lotteryPublished ? input.progress : arrivalProgress(input);
}

/** The line a deadhead train is running on right now; null for any other move. */
function deadheadRide({ session, progress }: TurnMomentDisplayInput): TurnMomentDisplay["ride"] | null {
  if (session.lastMove?.itemRecord?.kind !== "deadhead") return null;
  const hops = session.animation?.events.filter((event) => event.type === "segment-traversed") ?? [];
  const hop = hops[Math.min(progress.stepsCompleted, hops.length - 1)];
  return hop ? { serviceId: hop.serviceId, direction: hop.direction } : null;
}

function visibleRide(input: TurnMomentDisplayInput, phase: TurnPublicationPhase, lotteryPublished: boolean): TurnMomentDisplay["ride"] {
  if (lotteryPublished) return displayedRide(input.session);
  const deadhead = phase === "moving" ? deadheadRide(input) : null;
  if (deadhead) return deadhead;
  if (phase === "pre-move" || phase === "moving") {
    const originRide = input.attempt?.origin.ride;
    if (originRide) return originRide;
  }
  const move = input.session.lastMove;
  if (move) return { serviceId: move.serviceId, direction: move.direction };
  return input.attempt?.origin.ride ?? displayedRide(input.session);
}

function visibleTraversalVisits(input: TurnMomentDisplayInput, phase: TurnPublicationPhase): readonly CollectionVisit[] {
  const { session } = input;
  const history = session.game.movementHistory;
  const pending = isItemSave(session.game) && session.game.pending?.kind === "discard" ? session.game.pending.record : null;
  const records = pending && !history.some((record) => record.turn === pending.turn) ? [...history, pending] : [...history];
  const activeTurn = session.animation?.turn ?? input.attempt?.recordTurn;
  return records.flatMap((record) => {
    const current = record.turn === activeTurn;
    if (current && phase === "pre-move") return [];
    return [{ traversedSegmentIds: current && phase === "moving"
      ? record.traversedSegmentIds.slice(0, input.progress.stepsCompleted) : record.traversedSegmentIds }];
  });
}

function visibleDecision(
  view: ItemSessionView | null, attempt: RollAttempt | null, active: boolean, resultPublished: boolean,
): ItemSessionView["decision"] {
  const decision = view?.decision ?? null;
  if (!active) return decision;
  if (attempt?.stage === "awaiting-adjust" && decision?.kind === "adjust") return decision;
  if (resultPublished && decision?.kind === "discard") return decision;
  return null;
}

/** Previews read the dialog's own pending roll, so they appear and disappear with the decision. */
function visibleAdjustmentLandings(input: TurnMomentDisplayInput, decision: ItemSessionView["decision"]): readonly AdjustmentLanding[] {
  if (decision?.kind !== "adjust") return [];
  const position = { ...input.session.game, currentServiceId: decision.resolvedRide.serviceId, direction: decision.resolvedRide.direction };
  return adjustmentLandings(position, decision.rawRoll, decision.choices, input.network, input.presentation);
}

function visibleCandidates(move: LastMove | null, presentation: PresentationResolver): PresentationCandidateRow[] {
  if (!move?.landing || (!move.landing.serviceDrawRequired && !move.landing.directionDrawRequired)) return [];
  return presentation.candidateRows(move.landing.serviceCandidates);
}

function visibleLotteryCandidateServiceIds(
  input: TurnMomentDisplayInput,
  phase: TurnPublicationPhase,
): readonly string[] {
  if ((phase !== "lottery-flip" && phase !== "lottery-settle") ||
    input.attempt?.skipRequested || input.attempt?.motionOmitted ||
    input.attempt?.policy.showImportantMoments === false) return EMPTY_LOTTERY_CANDIDATE_SERVICE_IDS;
  const landing = input.session.lastMove?.landing;
  if (!landing || (!landing.serviceDrawRequired && !landing.directionDrawRequired)) {
    return EMPTY_LOTTERY_CANDIDATE_SERVICE_IDS;
  }
  const serviceIds = [...new Set(landing.serviceCandidates)];
  return serviceIds.length > 0 ? Object.freeze(serviceIds) : EMPTY_LOTTERY_CANDIDATE_SERVICE_IDS;
}

function visibleTurnResult(
  input: TurnMomentDisplayInput,
  lotteryPublished: boolean,
  resultPublished: boolean,
  goal: GoalModel,
): TurnResultModel | null {
  const { session, network, presentation, attempt } = input;
  let move: LastMove | null;
  let turn: number;
  let itemsPublished = true;

  if (attempt !== null || isItemSave(session.game)) {
    const cardIsCurrent = lotteryPublished;
    move = cardIsCurrent ? session.lastMove : previousLastMove(input);
    turn = move?.itemRecord?.turn ?? (cardIsCurrent ? session.game.turn : attempt?.origin.turn ?? session.game.turn);
    itemsPublished = cardIsCurrent ? resultPublished : true;
  } else {
    const history = session.game.movementHistory;
    const classicUnpublished = session.phase === "animating" || !lotteryPublished;
    if (classicUnpublished) {
      const previousRecord = history.at(-2);
      if (!previousRecord) return null;
      move = lastMoveOf({ ...session.game, movementHistory: history.slice(0, -1) }, network);
      turn = previousRecord.turn;
    } else {
      move = session.lastMove;
      turn = history.at(-1)?.turn ?? session.game.turn;
    }
  }

  return deriveTurnResult({
    sessionId: session.sessionId,
    turn,
    move,
    records: session.game.movementHistory,
    pending: isItemSave(session.game) ? session.game.pending ?? null : null,
    targetSegmentIds: goal.sectionIds,
    toSectionIds: goal.toSectionIds,
    initialServiceId: session.game.config.targetServiceId,
    itemsPublished,
    network,
    presentation,
  });
}

function publishedHintCandidate(
  input: TurnMomentDisplayInput,
  turn: number,
  request: GuideCopyRequest,
): GuideCandidate | null {
  return createGuideCandidate(
    input.session.sessionId,
    turn,
    buildGuideCopy(request),
  );
}

/** How far each direction of the published ride leaves the player from the goal. */
function offTargetDistances(
  serviceId: string,
  stationId: string,
  directions: readonly Direction[],
  { session, network, progress }: TurnMomentDisplayInput,
  goal: GoalModel,
): readonly number[] {
  const { config } = session.game;
  if (goal.kind === "coverage") {
    return directionHint({ config, currentStationId: stationId, currentServiceId: serviceId, direction: directions[0]!,
      completedSegmentIds: [...progress.completedSegmentIds] }, network).directions.map(({ targetHops }) => targetHops);
  }
  const distances = targetHopDistances(network, config.targetServiceId);
  return directions.map((direction) => {
    const nextStation = nextStationId(network, serviceId, stationId, direction);
    return nextStation === undefined ? Number.POSITIVE_INFINITY : distances.get(nextStation) ?? Number.POSITIVE_INFINITY;
  });
}

/** The loop goal goes by the name its line has in the data. */
function goalName({ presentation, session }: TurnMomentDisplayInput, goal: GoalModel): string {
  return goal.kind === "coverage" ? goal.copy.name : presentation.serviceName(session.game.config.targetServiceId);
}

/** Build the fixed-order candidates only from the current turn after its result is published. */
function publishedGuideCandidates(
  input: TurnMomentDisplayInput,
  current: LastMove | null,
  resultPublished: boolean,
  goal: GoalModel,
): readonly GuideCandidate[] {
  const { game } = input.session;
  if (resultPublished && !current && game.turn === 0) {
    const start = publishedHintCandidate(input, 0, {
      kind: "start",
      targetName: goalName(input, goal),
      targetSegmentCount: goal.requiredCount,
      returnName: goal.returnStationId === null ? null : mainStationName(input.network, goal.returnStationId, input.presentation),
    });
    return start ? [start] : [];
  }
  if (!resultPublished || !current) return [];
  const turn = current.itemRecord?.turn ?? input.session.game.turn;
  if (turn <= (input.entryTurn ?? 0)) return [];

  const { config } = input.session.game;
  const result: GuideCandidate[] = [];
  const add = (request: GuideCopyRequest): void => {
    const candidate = publishedHintCandidate(input, turn, request);
    if (candidate) result.push(candidate);
  };

  const landing = current.landing;
  if (landing) {
    add({ kind: "lottery", resultPublished, serviceDrawRequired: landing.serviceDrawRequired,
      directionDrawRequired: landing.directionDrawRequired });
    if (landing.directionCandidates.length === 2) {
      add({ kind: "off-target", resultPublished, config, targetName: goal.kind === "loop" ? goalName(input, goal) : null,
        landing: { serviceId: landing.serviceId,
          directionDistancesToTarget: offTargetDistances(landing.serviceId, landing.stationId,
            landing.directionCandidates, input, goal) } });
    }
  }

  const itemEvents = current.itemRecord?.itemEvents ?? [];
  const pendingDiscard = itemEvents.some((event) => event.type === "pickup-pending-discard");
  const hasPickup = pendingDiscard || itemEvents.some((event) => event.type === "pickup-retained");
  if (hasPickup) add({ kind: "item", resultPublished, pendingDiscard });

  const cancelled = itemEvents.some((event) => event.type === "cancelled-by-certificate");
  const harmfulScheduled = itemEvents.some((event) => event.type === "harmful-scheduled");
  if (cancelled || harmfulScheduled) add({ kind: "harmful-item", resultPublished, cancelled });

  if (current.stopReason !== "relocation") {
    add({ kind: "terminus", resultPublished, stopReason: current.stopReason,
      endpointKind: current.endpointKind, unusedPips: current.unusedPips });
  }
  return result;
}

export function deriveTurnMomentDisplay(input: TurnMomentDisplayInput): TurnMomentDisplay {
  const current = input.session.lastMove;
  const phase = publicationPhase(input);
  const lotteryCandidateServiceIds = visibleLotteryCandidateServiceIds(input, phase);
  const isBeforeArrival = phase === "pre-move" || phase === "moving";
  const isPublished = phase === "published";
  const lotteryPublished = isPublished || phase === "pickup";
  const progress = visibleProgress(input, phase, lotteryPublished);
  const ride = visibleRide(input, phase, lotteryPublished);
  const lastMove = visibleLastMove(input, phase);
  const attempt = input.attempt;
  const rollText = isBeforeArrival ? lastRollText(lastMove, input.network, input.presentation)
    : current ? lastRollText(current, input.network, input.presentation) : "—";
  const goalModel = createGoalModel(input.session.game.config, input.network, input.presentation);
  const { requiredCount, sectionIds } = goalModel;
  const reachedText = goalModel.copy.reached;
  const completedCount = goalModel.completedCount(progress.completedSegmentIds);
  const proximity = deriveGoalProximity({ stationId: progress.stationId, previousStationId: progress.previousStationId, ride, config: input.session.game.config,
    goal: goalModel, completedSegmentIds: progress.completedSegmentIds }, input.network);
  const collection = deriveCollectionProgress(input.session.game.config.startStationId,
    visibleTraversalVisits(input, phase), input.network, input.presentation);
  const goal = input.session.game.status === "completed";
  const toCompletionRecord = ({ turn: recordTurn, traversedSegmentIds }: Readonly<{ turn: number; traversedSegmentIds: readonly string[] }>) => ({
    turn: recordTurn,
    traversedSegmentIds: goalModel.toSectionIds(traversedSegmentIds),
  });
  const historicalRecords = input.session.game.movementHistory.map(toCompletionRecord);
  const pendingDiscardRecord = isItemSave(input.session.game) && input.session.game.pending?.kind === "discard"
    ? input.session.game.pending.record : null;
  const completionRecords = pendingDiscardRecord
    ? [...historicalRecords, toCompletionRecord(pendingDiscardRecord)]
    : historicalRecords;
  const firstCompletionTurn = firstTargetCompletionTurn(completionRecords, sectionIds);
  const publicationTurn = attempt?.recordTurn ?? current?.itemRecord?.turn ?? input.session.game.turn;
  const completionArrivalPublished = !isBeforeArrival;
  const goalGuidancePublished = firstCompletionTurn !== null && (
    firstCompletionTurn < publicationTurn || (firstCompletionTurn === publicationTurn && completionArrivalPublished)
  );
  const goalStationId = goalModel.returnStationId;
  const goalStationLabel = goalStationId === null ? "" : mainStationName(input.network, goalStationId, input.presentation);
  const goalGuidance: GoalGuidance | null = goalStationId !== null && goalGuidancePublished && !(goal && completionArrivalPublished)
    ? { stationId: goalStationId, stationName: goalStationLabel, text: `${goalStationLabel}に着けばクリア` }
    : null;
  const markerBearing = displayedHeading(progress, ride, input.network);
  const arrivalText = isBeforeArrival || !current ? null : arrivalLogText(
    current.itemRecord?.turn ?? input.session.game.turn,
    current,
    completedCount,
    requiredCount,
    input.network,
    input.presentation,
    reachedText,
  );
  const logArrival: TurnLogArrival | null = isBeforeArrival || !current ? null : {
    stationName: input.presentation.stationName(current.stopStationId),
    completed: completedCount,
    required: requiredCount,
    goal: current.stopReason === "goal",
  };
  const logRideMove = lotteryPublished ? current : phase === "pre-move" ? previousLastMove(input) : null;
  const lotteryText = lotteryPublished && current
    ? landingText(current, input.network, input.presentation)
    : landingText(previousLastMove(input), input.network, input.presentation);
  const lotteryDisplayText = phase === "moving" ? "移動中…" : lotteryText;
  const candidateMove = lotteryPublished ? current : previousLastMove(input);
  const candidateRows = visibleCandidates(candidateMove, input.presentation);
  const candidateDrawSlotCount = candidateMove?.landing?.serviceCandidates.length ?? 0;
  const showClear = goal && isPublished;
  const liveView = input.itemView ?? null;
  const preMoveActive = Boolean(attempt && PRE_MOVE_STAGES.has(attempt.stage));
  const revealActive = input.revealStage !== "done" && input.revealStage !== "waiting";
  const active = !input.restoredOrOmitted && (preMoveActive || input.session.phase === "animating" || revealActive);
  // Ride results publish after lottery settle; item results have their own later pickup boundary when present.
  const resultPublished = isPublished;
  const turnResult = visibleTurnResult(input, lotteryPublished, resultPublished, goalModel);
  const guideCandidates = publishedGuideCandidates(input, current, resultPublished, goalModel);
  const originView = attempt?.origin.itemView ?? liveView;
  const observedRecord = input.session.lastMove?.itemRecord;
  const record = observedRecord && (!attempt || observedRecord.turn === attempt.recordTurn) ? observedRecord : null;
  const consumedIds = attempt?.stage === "released" && record && record.kind !== "deadhead"
    ? record.itemEvents.filter((event) => event.type === "consumed").map((event) => event.item.id) : [];
  const maskedView = resultPublished ? liveView : maskTurnMomentItemView(originView, liveView, consumedIds);
  // Once this attempt's record exists its staged draft is spent: the origin draft must not reappear (as
  // 「この内容でサイコロを振る」 or a staged summary) while the arrival is presented.
  const itemView = maskedView && liveView && record && maskedView !== liveView ? { ...maskedView, draft: liveView.draft } : maskedView;
  const decision = visibleDecision(liveView, attempt, active, resultPublished);
  const landings = visibleAdjustmentLandings(input, decision);
  const turn = record?.turn ?? input.session.game.turn;
  const effectTurn = resultPublished ? turn : attempt?.origin.turn ?? turn;
  const effectModels = itemView && phase !== "moving"
    ? effectChipModels(itemView.effects, effectTurn, input.network, input.presentation) : [];
  const showItemNotice = resultPublished && Boolean(record?.itemEvents.length);
  // Toasts wait for the movement to finish, exactly like the reveal's `ready` that GameApp used to check.
  const movementComplete = input.session.phase !== "animating";
  const itemToasts = resultPublished && movementComplete && input.session.lastMove && (!attempt || record)
    ? turnToasts(input.session.sessionId, input.session.lastMove, input.network, input.presentation) : [];
  // The milestone is public with the guidance (arrival); it precedes this turn's item events.
  const milestoneToasts = goalGuidance && firstCompletionTurn !== null && movementComplete
    ? [targetSegmentsMilestoneToast(input.session.sessionId, firstCompletionTurn, goalGuidance.stationName, requiredCount)] : [];
  // A milestone below the full count that this turn newly crossed (D9: only the highest, so the completing turn has
  // none; D10: the full count keeps its own guidance, toast and sentence), public from its arrival. A turn the
  // session was entered with is history: it never toasts, announces or flashes.
  const currentCrossing = movementComplete && completionArrivalPublished && publicationTurn > (input.entryTurn ?? 0)
    ? deriveProgressCrossings(completionRecords, sectionIds, [...goalModel.milestones.map(({ count }) => count), requiredCount])
      .find((crossing) => crossing.turn === publicationTurn && crossing.threshold !== requiredCount) ?? null : null;
  const crossingToast = currentCrossing ? progressMilestoneToast(input.session.sessionId, currentCrossing, goalModel.milestones) : null;
  // A turn whose arrival is never presented: classic, reduced motion or Skip.
  const arrivalUnpresented = !liveView || input.restoredOrOmitted || attempt?.skipRequested === true;
  // Offered with the arrival card, or with the results of a turn that shows no card (also 重要なときだけ and speeds
  // without one): never during the card-less stages in between. The queue cursor rejects a second offer.
  const crossingToasts = crossingToast && (phase === "arrival"
    || (isPublished && (arrivalUnpresented || attempt?.policy.showArrival === false))) ? [crossingToast] : [];
  const toastInputs = [...crossingToasts, ...milestoneToasts, ...itemToasts];
  const canRoll = !active && input.session.phase === "idle" && input.session.game.status === "playing";
  const announcementStage = getAnnouncementStage(input, phase, showClear, decision);
  const carryClassicSummary = !liveView && !attempt && input.session.phase !== "idle";
  const baseAnnouncement = !liveView && input.restoredHistory ? ""
    : carryClassicSummary ? input.previousClassicAnnouncement?.baseText ?? ""
    : !liveView && phase === "published" && current
      ? arrivalSummary(current.itemRecord?.turn ?? input.session.game.turn, current, completedCount, requiredCount, input.network, input.presentation, reachedText)
      // A presented movement announces only what is public: the raw face and the stamped modifiers, never the
      // physical hops, unused pips or landing of the committed record.
      : liveView && phase === "moving" && attempt && current ? movementAnnouncement(current)
      // The goal banner announces the arrival only: ClearScreen owns the goal announcement once it replaces the panel.
      : liveView && (phase === "arrival" || phase === "segment-flash") && goal && current
        ? goalArrivalAnnouncement(current.itemRecord?.turn ?? input.session.game.turn, current, completedCount, requiredCount, input.network, input.presentation)
      // Attempt-less item mode, or an attempt whose moments are omitted (reduced motion, Skip, restored roll,
      // deadhead), is exactly P1 when no reveal runs: the real session phase decides the copy.
      : liveView && (phase === "moving" || ((!attempt || attempt.motionOmitted) && !revealActive && !showClear))
        ? itemTurnAnnouncement(input.session, liveView, completedCount, requiredCount, input.network, input.presentation, undefined, reachedText)
        : turnMomentAnnouncement({ session: input.session, view: resultPublished ? liveView : itemView, decision,
          stage: announcementStage, canRoll, completedCount, requiredCount, network: input.network, presentation: input.presentation, reachedText });
  // The milestone sentence is part of its turn's arrival copy: it stays through every stage worded with that copy
  // (dropping it at the lottery would change the text and announce the arrival again), and remains a candidate at
  // every published result. GameApp's commit-time consumption prevents a turn already announced from repeating it.
  const milestoneSentence = crossingToast ? crossingToast.text
    : goalGuidance !== null && firstCompletionTurn === publicationTurn && firstCompletionTurn > (input.entryTurn ?? 0)
      ? goalGuidance.text : null;
  const milestoneAnnounced = milestoneSentence !== null && (ARRIVAL_COPY_PHASES.has(phase) || isPublished);
  const milestoneCandidate: MilestoneAnnouncementCandidate | null = !baseAnnouncement ? null
    : carryClassicSummary ? input.previousClassicAnnouncement?.milestoneCandidate ?? null
    : milestoneAnnounced && milestoneSentence
      ? { key: `${input.session.sessionId}:${publicationTurn}:${currentCrossing?.threshold ?? requiredCount}`, text: milestoneSentence }
      : null;
  const hasPublishedSummary = phase === "published" && current !== null && !showClear && (liveView
    ? input.session.phase !== "animating" && input.session.phase !== "committing" && input.session.phase !== "resolving" &&
      !liveView.draft.items.length && decision?.kind !== "adjust"
    : !input.restoredHistory && (attempt !== null || input.session.phase === "idle"));
  const summaryTurn = hasPublishedSummary ? current.itemRecord?.turn ?? input.session.game.turn : null;
  const clearAnnouncement = showClear && liveView
    ? itemTurnAnnouncement(input.session, liveView, completedCount, requiredCount, input.network, input.presentation, false, reachedText) : "";
  const canSkip = input.session.phase === "animating" || (active && (preMoveActive || revealActive));
  const segmentFlash = turnSegmentFlash(input, phase, record, [...goalModel.segmentIds]);
  // D13: decorative, so only a fresh crossing whose moments are presented flashes.
  const milestoneFlash: MilestoneFlash | null = currentCrossing && attempt?.sessionId === input.session.sessionId
    && !input.restoredOrOmitted && !attempt.motionOmitted && !attempt.skipRequested && attempt.policy.showImportantMoments
    ? { key: `${input.session.sessionId}:${currentCrossing.turn}:${currentCrossing.threshold}`, threshold: currentCrossing.threshold }
    : null;

  return {
    phase,
    turn: isBeforeArrival ? attempt?.origin.turn ?? input.session.game.turn
      : current?.itemRecord?.turn ?? input.session.game.turn,
    progress,
    ride,
    proximity,
    collection,
    milestoneFlash,
    markerBearing,
    goalGuidance,
    adjustmentLandings: landings,
    rollText,
    arrivalText,
    logRoll: turnLogRoll(isBeforeArrival ? lastMove : current),
    logArrival,
    logRide: logRideMove ? shortTurnResultRide(logRideMove, input.network, input.presentation) : null,
    lotteryText,
    lotteryDisplayText,
    candidateRows,
    candidateDrawSlotCount,
    lotteryCandidateServiceIds,
    showClear,
    itemView,
    decision,
    effectModels,
    showItemNotice,
    itemNoticePublished: resultPublished,
    itemNoticeMove: resultPublished ? input.session.lastMove : null,
    announcement: baseAnnouncement,
    milestoneCandidate,
    summaryTurn,
    clearAnnouncement,
    toastInputs,
    canRoll,
    canSkip,
    itemUseLocked: active,
    segmentFlash,
    turnResult,
    guideCandidates,
  };
}

/** The accepted new target features stay requested for the entire arrival or standalone flash stage. */
function turnSegmentFlash(
  input: TurnMomentDisplayInput,
  phase: TurnPublicationPhase,
  record: LastMove["itemRecord"] | null,
  targetIds: readonly string[],
): SegmentFlashRequest | null {
  const { attempt, revealKey } = input;
  if ((phase !== "arrival" && phase !== "segment-flash") || input.revealStage !== phase || !revealKey) return null;
  if (!attempt || attempt.sessionId !== input.session.sessionId || attempt.motionOmitted || attempt.skipRequested ||
    !attempt.policy.showImportantMoments || !record || record.turn !== attempt.recordTurn) return null;
  const featureIds = segmentFlashFeatureIds(input.network, targetIds, attempt.newlyCompletedTargetSegmentIds);
  if (featureIds.length === 0) return null;
  return { key: revealKey, featureIds, durationMs: attempt.policy.timing.flashMs };
}

const MOVING_ANNOUNCEMENT = "移動中です。演出をスキップできます。";

/** Movement copy of a presented turn: raw face plus published modifier wording, then the movement wording. */
function movementAnnouncement(move: LastMove): string {
  const record = move.itemRecord;
  if (move.stopReason === "relocation" || record?.kind === "deadhead") return `回送列車で移動します。${MOVING_ANNOUNCEMENT}`;
  if (record?.kind === "local") return `各停で1駅進みます。${MOVING_ANNOUNCEMENT}`;
  if (record?.kind !== "item-ride") return move.roll === null ? MOVING_ANNOUNCEMENT : `出目は${move.roll}です。${MOVING_ANNOUNCEMENT}`;
  if (record.reroll !== null) return `振り直して、出目は${record.reroll.roll}です。${MOVING_ANNOUNCEMENT}`;
  const compact = compactRollText(compactRollFor(move));
  const roll = compact === `${record.rawRoll}マス` ? String(record.rawRoll) : `${record.rawRoll}、${compact}`;
  return `出目は${roll}です。${MOVING_ANNOUNCEMENT}`;
}

/** Arrival wording of the goal banner, without the goal sentence that ClearScreen announces next. */
function goalArrivalAnnouncement(
  turn: number, move: LastMove, completedCount: number, requiredCount: number,
  network: RailwayNetwork, presentation: PresentationResolver,
): string {
  return `${turn}ターン目：${stationName(network, move.stopStationId, presentation)}に到着。踏破 ${completedCount}/${requiredCount}`;
}

type AnnouncementStage = Parameters<typeof turnMomentAnnouncement>[0]["stage"];

function getAnnouncementStage(
  input: TurnMomentDisplayInput,
  phase: TurnPublicationPhase,
  showClear: boolean,
  decision: ItemSessionView["decision"],
): AnnouncementStage {
  if (showClear) return "goal";
  if (input.session.phase === "awaiting-adjust" && decision?.kind === "adjust") return "awaiting-adjust";
  if (input.restoredOrOmitted) return "restored";
  if (input.attempt?.stage === "waiting-roll") return "waiting-roll";
  if (input.attempt?.stage === "tumble") return "tumble";
  if (input.attempt?.stage === "awaiting-adjust") return "awaiting-adjust";
  if (input.attempt?.stage === "waiting-record" || input.session.phase === "committing" || input.session.phase === "resolving") return "waiting-record";
  if (input.attempt?.stage === "stamps") return "stamps";
  if (phase === "moving") return "movement";
  if (input.revealStage === "arrival" || input.revealStage === "segment-flash" || input.revealStage === "waiting") return "arrival";
  if (input.revealStage === "lottery-flip") return "lottery-flip";
  if (input.revealStage === "lottery-settle") return "lottery-settle";
  if (input.revealStage === "pickup") return "pickup";
  if (input.revealStage === "done" && hasPickup(input.session.lastMove)) return "pickup-done";
  return "ready";
}

function hasPickup(move: LastMove | null): boolean {
  return move?.itemRecord !== undefined && move.itemRecord.itemEvents.some((event) =>
    event.type === "pickup-retained" || event.type === "pickup-pending-discard");
}
