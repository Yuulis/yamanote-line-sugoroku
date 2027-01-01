import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { displayedProgress, sessionProgress } from "../features/game/animation/displayedProgress";
import type { buildGeometryIndex } from "../features/game/animation/movePath";
import { movementBudgetMs, type RollAttempt, type TurnMomentObservation, type TurnOrigin } from "../features/game/animation/turnMoments";
import { useMoveAnimation } from "../features/game/animation/useMoveAnimation";
import { attemptOwnsAnimation, useTurnMoments } from "../features/game/animation/useTurnMoments";
import type { PanelOpenRules } from "../features/game/components/GamePanel";
import { turnMomentArrivalModel, turnMomentDiceModel } from "../features/game/components/TurnMomentHost";
import type { RailwayNetwork } from "../features/game/engine";
import type { GuideCandidate } from "../features/game/firstPlayGuide";
import { ANIMATION_SPEEDS, type AnimationSpeedId } from "../features/game/gameConfig";
import type { GamePlay } from "../features/game/gamePlay";
import type { GameSession } from "../features/game/gameSession";
import { completedGoalFeatureIds, type GoalModel, newGoalSegmentEvents } from "../features/game/goalModel";
import { lineBadgeFor } from "../features/game/lineBadge";
import type { MilestoneAnnouncementLedger } from "../features/game/milestoneAnnouncement";
import { stationName } from "../features/game/presentation";
import type { PresentationResolver } from "../features/game/presentationResolver";
import { deriveRouteRail } from "../features/game/routeRail";
import type { RulesSectionId } from "../features/game/rulesGuide";
import type { NoticeAnnouncementCopy, SelectedNoticeAnnouncement } from "../features/game/saveNotice";
import type { StorageLike } from "../features/game/store/persistence";
import type { NoticeToastInput, ToastInput } from "../features/game/toastQueue";
import { deriveTurnMomentDisplay } from "../features/game/turnMomentPresentation";
import type { MilestoneAnnouncementCommit, OrdinaryAnnouncement, TurnMomentDisplay, TurnRevealState } from "../features/game/turnMomentPresentation";
import { useFirstPlayGuide } from "../features/game/useFirstPlayGuide";
import { useFirstTurnNotice } from "../features/game/useFirstTurnNotice";
import type { useGameSettings } from "../features/game/useGameSettings";
import { useToastQueue } from "../features/game/useToastQueue";
import type { MapFollow } from "../features/map/RailwayMap";
import type { MapProgress } from "../features/map/railwayLayers";
import type { PlayerRecords } from "../features/records/playerRecords";
import { useTurnAchievements } from "../features/records/useTurnAchievements";
import type { ItemRollDecision, ItemTurnCommand } from "../types/network";

/** Narrow input seam for mounted publication-boundary tests; production leaves it unset. */
export type TurnMomentBoundary = Readonly<{
  attempt: RollAttempt | null;
  revealStage: TurnRevealState;
  restoredOrOmitted: boolean;
  noticeAnnouncement?: NoticeAnnouncementCopy | null;
}>;

interface RulesRequest {
  readonly sectionId?: RulesSectionId;
  readonly returnFocus: HTMLElement | null;
  readonly getFallbackFocus: () => HTMLElement | null;
}

const NO_PROGRESS: MapProgress = { completedFeatureIds: [], currentPosition: null };
const NO_MOVE_EVENTS: TurnMomentObservation["movementEvents"] = [];
const NO_TOASTS: ReturnType<typeof useToastQueue> = [];
const NO_TOAST_INPUTS: readonly ToastInput[] = [];
const NO_GUIDE_CANDIDATES: readonly GuideCandidate[] = [];
/** Phases in which `lastMove` still describes the previous turn: the current record is not yet save-attempted. */
const PRE_RECORD_PHASES: ReadonlySet<GameSession["phase"]> = new Set(["committing", "awaiting-adjust", "resolving"]);

/** Toast keys of the record a session was entered with; they are never shown (no replay on resume). */
interface ToastBaseline {
  sessionId: number | null;
  keys: ReadonlySet<string>;
}

const NO_TOAST_BASELINE: ToastBaseline = { sessionId: null, keys: new Set() };

function speedById(id: AnimationSpeedId) {
  return ANIMATION_SPEEDS.find((speed) => speed.id === id) ?? ANIMATION_SPEEDS[1];
}

export interface PlayScreenOptions {
  readonly play: GamePlay;
  readonly network: RailwayNetwork;
  readonly geometry: ReturnType<typeof buildGeometryIndex>;
  readonly goal: GoalModel;
  readonly presentation: PresentationResolver;
  readonly settings: ReturnType<typeof useGameSettings>;
  readonly reducedMotion: boolean;
  readonly storage: StorageLike | null;
  /** Null for a game that is not on record. */
  readonly records: PlayerRecords | null;
  readonly confirmOpen: boolean;
  /** The torn title ticket still covers the screen. */
  readonly ticketTearing: boolean;
  /** The game has ended, whether this player finished or not; the result follows the last turn. */
  readonly gameOver?: boolean;
  readonly turnMomentBoundary?: TurnMomentBoundary;
  /** What others did in the latest turn; shown after everything about the own turn. */
  readonly news?: readonly ToastInput[];
  /** Said at once, whatever is on screen. Keep the identity while nothing changes. */
  readonly announcements?: readonly NoticeToastInput[];
  /** Others share the screen's upper edge: toasts come one after the other. */
  readonly oneToastAtATime?: boolean;
}

/**
 * Everything a running game shows, from the turn's staged presentation to the
 * map. It only reads `play`, so it works for any source of results.
 */
export function usePlayScreen({
  play, network, geometry, goal, presentation, reducedMotion, storage, records, confirmOpen, ticketTearing, gameOver = false, turnMomentBoundary, news = NO_TOAST_INPUTS, announcements, oneToastAtATime,
  settings: { settings: { speedId, follow, presentationLevel }, stopFollowing, resumeFollowing, beginAdjustmentPreview, endAdjustmentPreview },
}: PlayScreenOptions) {
  const { session } = play;
  const rideTarget = useRef<HTMLElement>(null);
  const directionTarget = useRef<HTMLElement>(null);
  const inventorySlot0Target = useRef<HTMLElement>(null);
  const inventorySlot1Target = useRef<HTMLElement>(null);
  const inventorySlot2Target = useRef<HTMLElement>(null);
  const inventoryHeaderTarget = useRef<HTMLElement>(null);
  const turnMomentTargets = useMemo(() => ({ ride: rideTarget, direction: directionTarget,
    slots: [inventorySlot0Target, inventorySlot1Target, inventorySlot2Target], inventoryHeader: inventoryHeaderTarget }), []);
  const [firstTurnNoticeAnnouncement, setFirstTurnNoticeAnnouncement] = useState<NoticeAnnouncementCopy | null>(null);
  const [itemDialogOpen, setItemDialogOpen] = useState(false);
  const [rulesRequest, setRulesRequest] = useState<RulesRequest | null>(null);
  const openRules = useCallback<PanelOpenRules>((sectionId, returnFocus, getFallbackFocus) => {
    setRulesRequest({ sectionId, returnFocus, getFallbackFocus });
  }, []);
  const closeRules = useCallback(() => setRulesRequest(null), []);

  const game = session?.game ?? null;
  const speed = speedById(speedId);
  const itemView = play.itemView;
  // Item mode only: the attempt snapshot of what is on screen when the roll is accepted.
  const turnOrigin = useMemo<TurnOrigin | null>(() => session && itemView ? {
    stationId: session.game.currentStationId,
    ride: { serviceId: session.game.currentServiceId, direction: session.game.direction },
    completedSegmentIds: session.game.completedSegmentIds,
    turn: session.game.turn,
    itemView,
    previousLastMove: session.lastMove,
  } : null, [session, itemView]);
  const animation = session?.animation ?? null;
  const goalEvents = useMemo(() => animation && game
    ? newGoalSegmentEvents(goal, animation.events, game.completedSegmentIds) : NO_MOVE_EVENTS, [goal, animation, game]);
  // The current turn's record exists for presentation only once its save was attempted.
  const acceptedRecord = session && !PRE_RECORD_PHASES.has(session.phase) ? session.lastMove?.itemRecord ?? null : null;
  // Entry baseline: the turn and record the session was entered with. Records up to it are restored, never revealed.
  const resumeBaseline = useRef<{ sessionId: number | null; turn: number; recordTurn: number } | null>(null);
  if (resumeBaseline.current?.sessionId !== (session?.sessionId ?? null)) {
    resumeBaseline.current = { sessionId: session?.sessionId ?? null, turn: game?.turn ?? 0,
      recordTurn: session?.lastMove?.itemRecord?.turn ?? 0 };
  }
  const latestRecord = session?.lastMove?.itemRecord ?? null;
  const entryTurn = Math.max(resumeBaseline.current.turn, resumeBaseline.current.recordTurn);
  const moments = useTurnMoments({
    sessionId: session?.sessionId ?? 0,
    gameTurn: game?.turn ?? 0,
    decisionRevision: session?.item?.decisionRevision ?? 0,
    origin: turnOrigin,
    speedId,
    presentationLevel,
    reducedMotion,
    observation: {
      decision: itemView?.decision ?? null,
      // Read-only use: the reducer never mutates the observed record.
      record: acceptedRecord as TurnMomentObservation["record"],
      movementEvents: goalEvents,
      // While animating, the animation and lastMove come from the same save attempt (a pending discard animates
      // under the prior engine turn), so the movement belongs to the accepted record's turn.
      movementSessionId: animation?.sessionId,
      movementTurn: animation && acceptedRecord ? acceptedRecord.turn : undefined,
    },
    revealObservation: {
      sessionId: session?.sessionId ?? 0,
      recordTurn: session?.lastMove?.itemRecord?.turn ?? null,
      gameTurn: game?.turn ?? 0,
      pendingDecisionTurn: itemView?.decision ? game?.turn ?? null : null,
      movementComplete: session?.phase !== "animating",
    },
    latestRecord,
    restoredRecord: latestRecord !== null && latestRecord.turn <= entryTurn,
    suppressRevealStages: turnMomentBoundary !== undefined,
    segmentFlashGeometry: { segmentsById: network.segmentsById, targetSegmentIds: [...goal.segmentIds] },
    animation,
    finishAnimation: play.finishAnimation,
  });
  const reveal = moments.reveal;
  const liveAttempt = moments.attempt;
  const presentedAttempt = turnMomentBoundary ? turnMomentBoundary.attempt : liveAttempt;
  const presentationGame = useMemo(() => session ? sessionProgress(session) : null, [session]);
  // The attempt's movement runs at the speed captured with its roll and only once its pre-move moment released it.
  const ownsAnimation = attemptOwnsAnimation(liveAttempt, animation);
  // Reduced motion seen at any point of the attempt finishes its movement instantly, even if turned off again since.
  const stepMs = reducedMotion || (ownsAnimation && moments.attemptMotionReduced) ? 0
    : ownsAnimation && liveAttempt ? liveAttempt.policy.timing.stepMs : speed?.stepMs ?? 0;
  const movementStartAllowed = !ownsAnimation || moments.movementStartAllowed;
  const movementLimitMs = play.presentationLimitMs !== undefined && acceptedRecord && liveAttempt
    ? movementBudgetMs(play.presentationLimitMs, acceptedRecord, liveAttempt.newlyCompletedTargetSegmentIds, liveAttempt.policy) : undefined;
  const { view, livePosition } = useMoveAnimation(
    animation,
    network,
    geometry,
    stepMs,
    play.finishAnimation,
    { startAllowed: movementStartAllowed, maxDurationMs: movementLimitMs },
  );
  const shown = useMemo(
    () => (presentationGame ? displayedProgress(presentationGame, network, view) : null),
    [presentationGame, network, view],
  );
  const classicAnnouncement = useRef<{
    sessionId: number;
    ordinary: OrdinaryAnnouncement;
  } | null>(null);
  const restoredHistory = (game?.turn ?? 0) <= (resumeBaseline.current?.turn ?? 0);
  // The record the session was entered with stays published, until an attempt for a newer turn takes over.
  const baselineTurn = resumeBaseline.current?.turn ?? 0;
  const restoredRecordShown = reveal.key !== null && Number(reveal.key.split(":").at(-1)) <= baselineTurn
    && !(liveAttempt !== null && liveAttempt.recordTurn > baselineTurn);
  const presentedRevealStage: TurnRevealState = turnMomentBoundary?.revealStage ?? moments.revealStage;
  const turnResultDisplay = useMemo(() => session && shown ? deriveTurnMomentDisplay({
    session,
    network,
    presentation,
    progress: shown,
    attempt: presentedAttempt,
    revealStage: presentedRevealStage,
    restoredOrOmitted: turnMomentBoundary?.restoredOrOmitted ?? (moments.restoredOrOmitted || restoredRecordShown),
    itemView,
    restoredHistory,
    previousClassicAnnouncement: classicAnnouncement.current?.sessionId === session.sessionId
      ? classicAnnouncement.current.ordinary : undefined,
    revealKey: reveal.key,
    entryTurn,
  }) : null, [session, shown, network, presentation, turnMomentBoundary, presentedAttempt, presentedRevealStage, moments.restoredOrOmitted, restoredRecordShown, itemView, restoredHistory, reveal.key, entryTurn]);
  const achievementToasts = useTurnAchievements({
    sessionId: session?.sessionId ?? null, game, records,
    published: turnResultDisplay?.phase === "published" && session?.phase === "idle",
    entryTurn: baselineTurn, network, presentation,
  });
  // The achievements join the turn's result: one queue of toasts, one announcement.
  const turnDisplay = useMemo(() => turnResultDisplay && achievementToasts.length > 0 ? {
    ...turnResultDisplay,
    toastInputs: [...turnResultDisplay.toastInputs, ...achievementToasts],
    announcement: [turnResultDisplay.announcement.replace(/。$/, ""), ...achievementToasts.map(({ text, detail }) => detail ? `${text}（${detail}）` : text)]
      .filter(Boolean).join("。"),
  } : turnResultDisplay, [turnResultDisplay, achievementToasts]);
  // Presented permissions, read at call time so a direct or stale invocation cannot bypass them.
  const turnDisplayRef = useRef<TurnMomentDisplay | null>(null);
  turnDisplayRef.current = turnDisplay;
  const progress = useMemo<MapProgress>(
    () =>
      turnDisplay
        ? {
            completedFeatureIds: completedGoalFeatureIds(goal, turnDisplay.progress.completedSegmentIds, network),
            currentPosition: turnDisplay.progress.position,
            highlightedServiceId: turnDisplay?.ride.serviceId,
          }
        : NO_PROGRESS,
    [goal, network, turnDisplay],
  );

  const animating = session?.phase === "animating";
  const mapFollow = useMemo<MapFollow>(
    () => ({
      // Keep the network overview until the first move; turn 0 starts visible.
      enabled: follow && game !== null && game.turn > 0,
      immediate: reducedMotion || animating,
      onUserCameraMove: stopFollowing,
      onResumeFollowing: resumeFollowing,
      onAdjustmentPreviewOpen: beginAdjustmentPreview,
      onAdjustmentPreviewClose: endAdjustmentPreview,
    }),
    [follow, game, reducedMotion, animating, stopFollowing, resumeFollowing, beginAdjustmentPreview, endAdjustmentPreview],
  );

  // Callbacks passed to the memoised panel keep their identity between turns.
  const { finishAnimation, roll, editItemDraft, adjustItemRoll, discardItem } = play;
  const { begin: beginTurnMoment, skip: skipTurnMoment } = moments;
  const { startedTurn } = play;
  const startsOnRoll = startedTurn === undefined;
  // One accepted handler begins the presentation attempt (capturing timing and movement speed) and commits the roll.
  const guardedRoll = useCallback(() => {
    if (!turnDisplayRef.current?.canRoll) return;
    if (startsOnRoll) beginTurnMoment("click");
    roll();
  }, [roll, startsOnRoll, beginTurnMoment]);
  const guardedEditItemDraft = useCallback((command: ItemTurnCommand) => {
    const presented = turnDisplayRef.current;
    if (presented && !presented.itemUseLocked) editItemDraft(command);
  }, [editItemDraft]);
  const guardedAdjustItemRoll = useCallback((decision: ItemRollDecision | null) => {
    if (turnDisplayRef.current?.decision?.kind === "adjust") adjustItemRoll(decision);
  }, [adjustItemRoll]);
  const guardedDiscardItem = useCallback((instanceId: string) => {
    if (turnDisplayRef.current?.decision?.kind === "discard") discardItem(instanceId);
  }, [discardItem]);


  const currentAnimationRef = useRef(animation);
  currentAnimationRef.current = animation;
  // The one shared Skip (panel, card tap, adjustment dialog): ends tumble, stamps, movement and reveal together.
  const skip = useCallback(() => {
    if (!turnDisplayRef.current?.canSkip) return;
    skipTurnMoment();
    const current = currentAnimationRef.current;
    if (current) finishAnimation(current);
  }, [finishAnimation, skipTurnMoment]);

  // A game resumed at its pending adjustment never tumbles: the restored attempt keeps the saved die as published.
  // Results from elsewhere start their own attempt, once for each turn of a session.
  const presentedStart = useRef<{ sessionId: number; startedTurn: number | null } | null>(null);
  const sessionId = session?.sessionId ?? null;
  const milestoneAnnouncementPublication = useRef<MilestoneAnnouncementLedger>({
    sessionId,
    consumed: new Set(),
    held: null,
  });
  const enteredAwaitingAdjust = session?.phase === "awaiting-adjust";
  const playedTurns = game?.turn ?? 0;
  useEffect(() => {
    if (sessionId === null) return;
    const entered = presentedStart.current?.sessionId !== sessionId;
    const presentedTurn = entered ? null : presentedStart.current!.startedTurn;
    presentedStart.current = { sessionId, startedTurn: startedTurn ?? null };
    if (startedTurn != null && startedTurn !== presentedTurn) {
      // Steps that arrive together can end the turn before it was drawn: there is nothing left to wait for.
      if (startedTurn > playedTurns) beginTurnMoment("click");
    }
    else if (entered && enteredAwaitingAdjust) beginTurnMoment("restored-roll");
  }, [sessionId, enteredAwaitingAdjust, startedTurn, playedTurns, beginTurnMoment]);
  const lotteryStage = turnDisplay?.phase === "lottery-flip" || turnDisplay?.phase === "lottery-settle" ? turnDisplay.phase : null;
  const lottery = lotteryStage && session?.lastMove?.landing ? {
    landing: session.lastMove.landing, stage: lotteryStage,
    durationMs: lotteryStage === "lottery-flip" ? moments.revealTiming.lotteryFlipMs
      : moments.revealTiming.lotterySettleMs,
    network, presentation, rideTarget, directionTarget,
  } : null;
  const record = session?.lastMove?.itemRecord;
  const pickupEvent = record?.kind === "item-ride" ? record.itemEvents.find((event) =>
    event.type === "pickup-retained" || event.type === "pickup-pending-discard") : undefined;
  const pickup = turnDisplay?.phase === "pickup" && pickupEvent
    && (pickupEvent.type === "pickup-retained" || pickupEvent.type === "pickup-pending-discard") ? {
      kind: pickupEvent.item.kind,
      durationMs: moments.revealTiming.pickupMs,
      targetRef: pickupEvent.type === "pickup-pending-discard"
        ? turnMomentTargets.inventoryHeader ?? null
        : turnMomentTargets.slots?.[turnDisplay.itemView?.inventory.length ?? 0] ?? null,
    } : null;
  const diceModel = session ? turnMomentDiceModel(presentedAttempt, acceptedRecord, reducedMotion) : null;
  const arrivalModel = turnDisplay ? turnMomentArrivalModel(turnDisplay.phase, presentedRevealStage,
    stationName(network, turnDisplay.progress.stationId, presentation),
    // The published ride is still the one that arrived here: the draw for the next one comes after this banner.
    deriveRouteRail({
      ...turnDisplay.ride, stationId: turnDisplay.progress.stationId, previousStationId: turnDisplay.progress.previousStationId,
    }, network),
    lineBadgeFor(turnDisplay.ride.serviceId, presentation, network.servicesById.get(turnDisplay.ride.serviceId)?.color).color) : null;

  const showClear = turnDisplay?.showClear === true || (gameOver && turnDisplay?.phase === "published" && animation === null);

  const panelShown = Boolean(session && shown && turnDisplay && !showClear);
  // The one source for every rules suspension; the rules live only beside a mounted panel.
  const rulesOpen = panelShown && rulesRequest !== null;
  const handleMilestoneAnnouncementCommit = useCallback((commit: MilestoneAnnouncementCommit): void => {
    const current = milestoneAnnouncementPublication.current;
    if (current.sessionId !== commit.sessionId) {
      current.sessionId = commit.sessionId;
      current.consumed.clear();
      current.held = null;
    }
    const { ordinary, surface } = commit;
    if (surface === null || !ordinary?.milestoneCandidate) {
      current.held = null;
    } else {
      const key = ordinary.milestoneCandidate.key;
      current.consumed.add(key);
      current.held = { key, baseText: ordinary.baseText, surface };
    }
    if (surface === "panel" && ordinary && !itemView && session?.phase === "idle" && !restoredHistory) {
      classicAnnouncement.current = { sessionId: commit.sessionId, ordinary };
    }
  }, [itemView, restoredHistory, session?.phase]);
  useLayoutEffect(() => {
    const current = milestoneAnnouncementPublication.current;
    if (classicAnnouncement.current?.sessionId !== sessionId) classicAnnouncement.current = null;
    if (current.sessionId !== sessionId) {
      current.sessionId = sessionId;
      current.consumed.clear();
      current.held = null;
    } else if (!panelShown) {
      current.held = null;
    }
  }, [panelShown, sessionId]);
  const publicationState = milestoneAnnouncementPublication.current;
  const firstTurnNotice = useFirstTurnNotice({
    saveAttempt: play.saveAttempt,
    currentSessionId: session?.sessionId ?? null,
    storage,
    publicationReady: turnDisplay?.phase === "published",
    decisionOpen: turnDisplay?.decision !== null && turnDisplay?.decision !== undefined,
    confirmOpen,
    rulesOpen,
  });
  const firstTurnNoticeForPanel = turnMomentBoundary && "noticeAnnouncement" in turnMomentBoundary
    ? turnMomentBoundary.noticeAnnouncement ?? null : firstTurnNoticeAnnouncement;
  const handleNoticeShown = useCallback((key: string): void => {
    const displayed = firstTurnNotice.notice;
    firstTurnNotice.onNoticeShown(key);
    if (displayed?.key === key) {
      setFirstTurnNoticeAnnouncement({ key: displayed.key, text: displayed.text });
    }
  }, [firstTurnNotice.notice, firstTurnNotice.onNoticeShown]);
  /** Everything about the latest turn is on screen. */
  const turnShown = turnDisplay?.phase === "published" && animation === null;
  const ownToastInputs = turnDisplay?.toastInputs ?? NO_TOAST_INPUTS;
  // The own turn goes first: the queue takes nothing older than what it has seen.
  const newsDue = turnShown && !(game && "pending" in game && game.pending);
  const toastInputs = useMemo(() => newsDue && news.length > 0 ? [...ownToastInputs, ...news] : ownToastInputs, [newsDue, news, ownToastInputs]);
  const [toastBaseline, setToastBaseline] = useState<ToastBaseline>(NO_TOAST_BASELINE);
  if (toastBaseline.sessionId !== sessionId) {
    setToastBaseline({ sessionId, keys: new Set(toastInputs.map((input) => input.key)) });
  }
  const acceptedToastInputs = useMemo(
    () => toastBaseline.sessionId === sessionId
      ? toastInputs.filter((input) => !toastBaseline.keys.has(input.key)) : NO_TOAST_INPUTS,
    [sessionId, toastBaseline, toastInputs],
  );
  useEffect(() => {
    setItemDialogOpen(false);
  }, [sessionId]);
  const toastObscured = rulesOpen || confirmOpen || itemDialogOpen || turnDisplay?.decision != null;
  const queuedToasts = useToastQueue({
    sessionId,
    inputs: acceptedToastInputs,
    saveFailed: play.saveStatus === "failed",
    obscured: toastObscured,
    notice: firstTurnNotice.notice,
    announcements,
    oneAtATime: oneToastAtATime,
    announceable: panelShown && !toastObscured,
    onNoticeShown: handleNoticeShown,
  });
  // The result of a game with others has the last word, and the news of the last turn would lie over it.
  const visibleToasts = gameOver && showClear ? NO_TOASTS : queuedToasts;
  const firstPlayGuide = useFirstPlayGuide({
    sessionId,
    candidates: turnDisplay?.guideCandidates ?? NO_GUIDE_CANDIDATES,
    turn: game?.turn ?? 0,
    storage,
    // A sticky failure holds the slot until a successful save or a session change clears it.
    obscured: toastObscured || ticketTearing || visibleToasts.length > 0
      || (turnDisplay !== null && turnDisplay.phase !== "published")
      || diceModel !== null || arrivalModel !== null || lottery !== null || pickup !== null,
    showClear,
  });
  const handleNoticeAnnounced = useCallback((announcement: SelectedNoticeAnnouncement): void => {
    if (announcement.source !== "first-turn") return;
    const current = firstTurnNoticeAnnouncement;
    if (current === null || current.key !== announcement.key || current.text !== announcement.text) return;
    firstTurnNotice.onNoticeAnnounced(announcement.key);
    setFirstTurnNoticeAnnouncement((latest) => latest?.key === announcement.key && latest.text === announcement.text
      ? null : latest);
  }, [firstTurnNotice.onNoticeAnnounced, firstTurnNoticeAnnouncement]);
  useEffect(() => {
    if (!panelShown) setRulesRequest(null);
  }, [panelShown]);

  const resetNoticeAnnouncement = useCallback((): void => setFirstTurnNoticeAnnouncement(null), []);

  return {
    session,
    turnDisplay,
    showClear,
    panelShown,
    rulesOpen,
    rulesRequest,
    openRules,
    closeRules,
    turnMomentTargets,
    publicationState,
    firstTurnNoticeForPanel,
    firstPlayGuide,
    handleNoticeAnnounced,
    handleMilestoneAnnouncementCommit,
    setItemDialogOpen,
    guardedRoll,
    guardedEditItemDraft,
    guardedAdjustItemRoll,
    guardedDiscardItem,
    skip,
    diceModel,
    arrivalModel,
    lottery,
    pickup,
    visibleToasts,
    resetNoticeAnnouncement,
    /** What the pieces of other players go by. */
    movement: {
      held: animation !== null && !movementStartAllowed,
      riding: animation !== null && movementStartAllowed,
      stepMs,
      maxMs: movementLimitMs,
    },
    turnShown,
    map: {
      progress,
      markerBearing: turnDisplay?.markerBearing ?? null,
      goalStationId: showClear ? goal.returnStationId : (turnDisplay?.goalGuidance?.stationId ?? null),
      segmentFlash: turnDisplay?.segmentFlash ?? null,
      lotteryCandidateServiceIds: session && !showClear ? turnDisplay?.lotteryCandidateServiceIds : undefined,
      adjustmentCandidates: turnDisplay?.adjustmentLandings,
      livePosition,
      follow: mapFollow,
      panelKey: session && shown && !showClear ? session.sessionId : undefined,
      overviewKey: session?.game.turn === 0 ? session.sessionId : undefined,
    },
  };
}

export type PlayScreenModel = ReturnType<typeof usePlayScreen>;
