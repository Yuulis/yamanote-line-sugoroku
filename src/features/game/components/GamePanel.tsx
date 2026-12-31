import { memo, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { ItemKind, ItemRollDecision, ItemTurnCommand, LineMetadata, PreRollItemCommand } from "../../../types/network";
import { stopsAhead, type RailwayNetwork } from "../engine";
import { createGoalModel, goalLineProgress } from "../goalModel";
import type { AnimationSpeedId } from "../gameConfig";
import type { PresentationLevel } from "../gameSettings";
import type { GameSession } from "../gameSession";
import { createPresentationResolver, type PresentationResolver } from "../presentationResolver";
import {
  directionLabel,
  serviceName,
  stationName,
} from "../presentation";
import { type SaveWriteResult, saveStatusMessage } from "../store/persistence";
import { buildMapPresentationGroups } from "../../map/mapPresentation";
import {
  setVisibleLineGroupIds,
  updateLineGroupSelection,
  useVisibleLineGroupIds,
} from "../../map/lineVisibilityStore";
import { GameMenu, modalDialogOpen } from "./GameMenu";
import { PhoneGameMenu, type PhoneMenuSection } from "./PhoneGameMenu";
import { EDITIONS } from "../../editions/registry";
import type { EditionDisplay } from "../../editions/types";
import { ITEM_DESCRIPTIONS } from "../itemPresentation";
import type {
  MilestoneAnnouncementCommit,
  MilestoneAnnouncementSurface,
  TurnMomentDisplay,
} from "../turnMomentPresentation";
import { composeMilestoneAnnouncement, type MilestoneAnnouncementLedger } from "../milestoneAnnouncement";
import type { OpenRules, RulesSectionId } from "../rulesGuide";
import { isFocusRestorable } from "./RulesDialog";
import { lineBadgeFor } from "../lineBadge";
import { InventoryPanel } from "./InventoryPanel";
import { GameHud } from "./GameHud";
import { HudNumbers } from "./HudNumbers";
import { ChevronIcon } from "./ChevronIcon";
import { LineBadge } from "./LineBadge";
import { isSaveWarning, SaveStatusLine } from "./SaveStatusLine";
import { RemainingSections } from "./RemainingSections";
import { TurnLogSummary } from "./TurnLogSummary";
import type { TurnMomentTargets } from "./TurnMomentHost";
import { ItemUseDialog } from "./ItemUseDialog";
import { RollAdjustment } from "./RollAdjustment";
import { ItemEventNotice } from "./ItemEventNotice";
import { FirstPlayHint } from "./FirstPlayHint";
import { DiscardChoice } from "./DiscardChoice";
import { LOG_REVEAL_PADDING_PX, panelScroller, TurnLogDrawer } from "./TurnLogDrawer";
import { useGameShortcuts } from "../useGameShortcuts";
import { PhraseText } from "./PhraseText";
import { TurnResultCard, TurnResultPill } from "./TurnResultCard";
import { COMPACT_HUD_MEDIA_QUERY } from "../../map/mapConfig";
import { useHudFloatsLayoutEvent } from "../hudFloats";
import { deriveRouteRail } from "../routeRail";
import {
  isNoticeAnnouncementOwned,
  noticeAnnouncementIdentity,
  selectAnnouncement,
  type NoticeAnnouncementCopy,
  type NoticeAnnouncementState,
  type SelectedNoticeAnnouncement,
} from "../saveNotice";
import type { GuideAcknowledgement, GuideAnnouncement, GuideCandidate } from "../firstPlayGuide";

const UPCOMING_STATION_COUNT = 5;

/** The opener comes from the activating event (Safari does not focus a clicked button); the panel adds its fallback. */
export type PanelOpenRules = (
  sectionId: RulesSectionId | undefined, opener: HTMLElement, getFallbackFocus: () => HTMLElement | null,
) => void;

export interface GamePanelProps {
  session: GameSession;
  turnDisplay: TurnMomentDisplay;
  /** Mutable ref-backed ledger read at render time, including child-only renders after a commit report. */
  milestoneLedger?: MilestoneAnnouncementLedger;
  network: RailwayNetwork;
  presentation?: PresentationResolver;
  display?: EditionDisplay;
  lines: readonly LineMetadata[];
  requiredCount: number;
  saveStatus: SaveWriteResult | null;
  follow: boolean;
  speedId: AnimationSpeedId;
  presentationLevel: PresentationLevel;
  reducedMotion: boolean;
  confirmationOpen?: boolean;
  /** The in-game rules dialog is open: suspends shortcuts and defers the decision modals. */
  rulesOpen?: boolean;
  onOpenRules?: PanelOpenRules;
  /** The #68 notice after ToastHost actually displays it; key and selected copy stay paired. */
  firstTurnNoticeAnnouncement?: NoticeAnnouncementCopy | null;
  /** A hint status item, paired with its display-generation acknowledgement. */
  hintAnnouncement?: GuideAnnouncement | null;
  /** The currently visible guide card; kept outside the HUD and ToastHost. */
  hintCard?: { readonly candidate: GuideCandidate; readonly acknowledgement: GuideAcknowledgement } | null;
  /** The retained candidate, including when its card is obscured. */
  hintCandidateKey?: string | null;
  onHintShown?: (acknowledgement: GuideAcknowledgement) => void;
  onHintClose?: () => void;
  onHintDisable?: () => void;
  /** Called after the existing status region commits the #68 notice. */
  onNoticeAnnounced?: (announcement: SelectedNoticeAnnouncement) => void;
  /** Called after a live region commits its text, so milestone candidates are consumed only after publication. */
  onMilestoneAnnouncementCommit?: (commit: MilestoneAnnouncementCommit) => void;
  /** Called after the existing status region commits the current hint. */
  onHintStatusAcknowledged?: (acknowledgement: GuideAcknowledgement) => void;
  onRoll: () => void;
  onSkip: () => void;
  onToggleFollow: () => void;
  onSelectSpeed: (speedId: AnimationSpeedId) => void;
  onSelectPresentation: (level: PresentationLevel) => void;
  /** Absent in a game with others: nobody starts it over alone, and nothing of it is saved here. */
  onNewGame?: () => void;
  onShowTitle: () => void;
  onEditItemDraft?: (command: ItemTurnCommand) => void;
  onAdjustItemRoll?: (decision: ItemRollDecision | null) => void;
  onDiscardItem?: (instanceId: string) => void;
  onItemDialogOpenChange?: (open: boolean) => void;
  /** The time left to decide, for the dialogs that cover the rest. Absent without others. */
  timeLimit?: React.ReactNode;
  /** Optional animation target refs for the turn moments; absent = today's markup. */
  turnMomentTargets?: TurnMomentTargets;
}

type DisclosureSurface = "log" | "menu" | "card" | "phone-menu";
type BreakpointFocusTarget =
  | { kind: "log-region" }
  | { kind: "settings-control" }
  | { kind: "surface-trigger"; section: PhoneMenuSection };

interface BreakpointLayoutContext {
  isCompact: boolean;
  activeSurface: DisclosureSurface | null;
  phoneSection: PhoneMenuSection;
}

interface PendingBreakpointFocus {
  target: BreakpointFocusTarget;
  phone: boolean;
  surface: DisclosureSurface | null;
  section: PhoneMenuSection;
}

/** Maps the open disclosure to its equivalent on the other side of the compact breakpoint. */
export function translateSurfaceForLayout(
  current: DisclosureSurface | null,
  phone: boolean,
  section: PhoneMenuSection,
): { surface: DisclosureSurface | null; section: PhoneMenuSection } {
  if (phone) {
    if (current === "log") return { surface: "phone-menu", section: "log" };
    if (current === "menu") return { surface: "phone-menu", section: "settings" };
    return { surface: current, section };
  }
  if (current !== "phone-menu") return { surface: current, section };
  return { surface: section === "settings" ? "menu" : "log", section };
}

function captureBreakpointFocusTarget(activeElement: Element | null, context: BreakpointLayoutContext): BreakpointFocusTarget | null {
  if (!(activeElement instanceof HTMLElement)) return null;
  if (activeElement.closest(".game-panel__log")) return { kind: "log-region" };
  if (activeElement.closest(".game-panel__menu")) return { kind: "settings-control" };

  const phoneSectionButton = activeElement.closest<HTMLButtonElement>(".phone-menu__sections button");
  if (phoneSectionButton) {
    return { kind: "surface-trigger", section: phoneSectionButton.textContent?.trim() === "設定" ? "settings" : "log" };
  }
  if (activeElement.closest(".phone-menu__trigger")) {
    return { kind: "surface-trigger", section: context.phoneSection };
  }
  if (activeElement.closest(".game-panel__log-trigger, .turn-result__pill")) return { kind: "surface-trigger", section: "log" };
  if (activeElement.closest(".game-panel__menu-trigger")) return { kind: "surface-trigger", section: "settings" };
  return null;
}

function showAllLineGroups(): void {
  setVisibleLineGroupIds(null);
}

function compactMediaQuery(): MediaQueryList | null {
  return typeof window !== "undefined" && typeof window.matchMedia === "function"
    ? window.matchMedia(COMPACT_HUD_MEDIA_QUERY)
    : null;
}

function isDocumentVisible(): boolean {
  return typeof document === "undefined" || document.visibilityState === "visible";
}

function useDocumentVisibility(): boolean {
  const [visible, setVisible] = useState(isDocumentVisible);
  useEffect(() => {
    const updateVisibility = (): void => setVisible(isDocumentVisible());
    document.addEventListener("visibilitychange", updateVisibility);
    updateVisibility();
    return () => document.removeEventListener("visibilitychange", updateVisibility);
  }, []);
  return visible;
}

function getCompactLayoutSnapshot(): boolean {
  return compactMediaQuery()?.matches ?? false;
}

/**
 * `matches` is live, but the MQL `change` event arrives only at the next rendering update (WebKit can lag
 * a resize by many ms). The snapshot therefore advances only from the change handler, after
 * `onBreakpointChange` has captured focus, so no unrelated render can flip the layout first.
 */
function useCompactLayout(onBreakpointChange: (compact: boolean) => void): boolean {
  const onBreakpointChangeRef = useRef(onBreakpointChange);
  onBreakpointChangeRef.current = onBreakpointChange;
  const deliveredRef = useRef<boolean | null>(null);
  if (deliveredRef.current === null) deliveredRef.current = getCompactLayoutSnapshot();
  const subscribe = useCallback((onChange: () => void) => {
    const query = compactMediaQuery();
    const handleChange = (): void => {
      const next = query?.matches ?? false;
      if (next === deliveredRef.current) return;
      onBreakpointChangeRef.current(next);
      deliveredRef.current = next;
      onChange();
    };
    query?.addEventListener("change", handleChange);
    handleChange(); // a flip between the first render and this subscription has no event of its own
    return () => query?.removeEventListener("change", handleChange);
  }, []);
  const getSnapshot = useCallback(() => deliveredRef.current ?? false, []);
  return useSyncExternalStore(subscribe, getSnapshot, () => false);
}

/** Memoised: re-renders when a hop finishes or a control changes, not on animation frames. */
export const GamePanel = memo(function GamePanel(props: GamePanelProps) {
  const { session, network, saveStatus, follow, reducedMotion, lines, turnDisplay } = props;
  const documentVisible = useDocumentVisibility();
  const rollRequestKey = `${session.sessionId}:${session.game.turn}:${session.item?.decisionRevision ?? 0}`;
  const latestRollRequestRef = useRef({
    key: rollRequestKey,
    canRoll: turnDisplay.canRoll,
    onRoll: props.onRoll,
  });
  latestRollRequestRef.current = {
    key: rollRequestKey,
    canRoll: turnDisplay.canRoll,
    onRoll: props.onRoll,
  };
  const consumedReadyKeyRef = useRef<string | null>(null);
  const requestRoll = useCallback(() => {
    const latest = latestRollRequestRef.current;
    if (!latest.canRoll || consumedReadyKeyRef.current === latest.key) return false;
    consumedReadyKeyRef.current = latest.key;
    latest.onRoll();
    return true;
  }, []);
  const presentation = useMemo(
    () => props.presentation ?? createPresentationResolver(network),
    [props.presentation, network],
  );
  const { game, phase } = session;
  const itemView = turnDisplay.itemView;
  const display = props.display ?? EDITIONS[0]!.display;
  const animating = phase === "animating";
  const canRoll = turnDisplay.canRoll;
  const ride = turnDisplay.ride;
  const currentService = network.servicesById.get(ride.serviceId);
  const currentRideName = serviceName(network, ride.serviceId, presentation);
  const lineBadge = lineBadgeFor(ride.serviceId, presentation, currentService?.color);
  const effectModels = turnDisplay.effectModels;
  const selectedGroupIds = useVisibleLineGroupIds();
  const candidates = turnDisplay.candidateRows;
  const legendGroups = useMemo(
    () => buildMapPresentationGroups(
      [...network.servicesById.values()],
      lines,
      presentation.lineGroups(),
    ).map((group) => ({
      id: group.id,
      name: group.name,
      operatorId: group.operatorId,
      color: presentation.lineGroupColor(group.serviceIds[0] ?? "") ?? group.color,
      serviceIds: group.serviceIds,
    })),
    [network, lines, presentation],
  );
  const allGroupIds = useMemo(() => legendGroups.map((group) => group.id), [legendGroups]);
  const goal = useMemo(() => createGoalModel(game.config, network, presentation), [game.config, network, presentation]);
  const lockedGroupIds = useMemo(
    () => new Set(goal.sections.map(({ serviceId }) => presentation.lineGroupId(serviceId))),
    [goal, presentation],
  );
  const goalLines = useMemo(
    () => goalLineProgress(goal, turnDisplay.progress.completedSegmentIds, network, presentation),
    [goal, turnDisplay.progress.completedSegmentIds, network, presentation],
  );
  const upcomingStations = useMemo(() => {
    const ids: string[] = [];
    const { stationId, previousStationId } = turnDisplay.progress;
    for (const next of stopsAhead(network, ride.serviceId, stationId, ride.direction, previousStationId)) {
      if (ids.length === UPCOMING_STATION_COUNT) break;
      ids.push(next);
    }
    return ids;
  }, [network, turnDisplay.progress.stationId, turnDisplay.progress.previousStationId, ride.direction, ride.serviceId]);
  const rail = useMemo(
    () => deriveRouteRail({
      serviceId: ride.serviceId, stationId: turnDisplay.progress.stationId,
      previousStationId: turnDisplay.progress.previousStationId, direction: ride.direction,
    }, network),
    [network, ride.serviceId, ride.direction, turnDisplay.progress.stationId, turnDisplay.progress.previousStationId],
  );
  const panelRef = useRef<HTMLElement>(null);
  const logRegionId = useId();
  const logOpenerRef = useRef<HTMLElement | null>(null);
  const [logRevealRequest, setLogRevealRequest] = useState(0);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const toggleGroup = useCallback((groupId: string, checked: boolean) => {
    if (lockedGroupIds.has(groupId)) return;
    setVisibleLineGroupIds(updateLineGroupSelection(selectedGroupIds, allGroupIds, [groupId], checked));
  }, [selectedGroupIds, allGroupIds, lockedGroupIds]);
  const setOperator = useCallback((operatorId: string, checked: boolean) => {
    const groupIds = legendGroups
      .filter((group) => group.operatorId === operatorId && !lockedGroupIds.has(group.id)).map((group) => group.id);
    setVisibleLineGroupIds(updateLineGroupSelection(selectedGroupIds, allGroupIds, groupIds, checked));
  }, [legendGroups, selectedGroupIds, allGroupIds, lockedGroupIds]);
  const [itemDialog, setItemDialog] = useState<{
    kind: "route-ticket" | "direction-ticket";
    instanceId: string;
  } | null>(null);
  // One disclosure surface at a time; both disclosures start closed.
  const [activeSurface, setActiveSurface] = useState<DisclosureSurface | null>(null);
  const [phoneSection, setPhoneSection] = useState<PhoneMenuSection>("log");
  const phoneTriggerRef = useRef<HTMLButtonElement>(null);
  const layoutContextRef = useRef<BreakpointLayoutContext>({ isCompact: false, activeSurface: null, phoneSection: "log" });
  const pendingBreakpointFocusRef = useRef<PendingBreakpointFocus | null>(null);
  const isCompact = useCompactLayout((phone) => {
    const context = layoutContextRef.current;
    if (phone === context.isCompact) return;
    const focusTarget = captureBreakpointFocusTarget(document.activeElement, context);
    const next = translateSurfaceForLayout(context.activeSurface, phone, context.phoneSection);
    pendingBreakpointFocusRef.current = focusTarget ? { target: focusTarget, phone, surface: next.surface, section: next.section } : null;
    logOpenerRef.current = null;
  });
  layoutContextRef.current = { isCompact, activeSurface, phoneSection };
  useHudFloatsLayoutEvent(panelRef);
  const phoneLogOpen = activeSurface === "phone-menu" && phoneSection === "log";
  const phoneSettingsOpen = activeSurface === "phone-menu" && phoneSection === "settings";
  const [openCardId, setOpenCardId] = useState<string | null>(null);
  const itemDialogOpenerRef = useRef<HTMLElement | null>(null);
  const setOpenItemCard = useCallback((id: string | null) => {
    if (id) logOpenerRef.current = null;
    setOpenCardId(id);
    setActiveSurface(id ? "card" : (current => current === "card" ? null : current));
  }, []);
  const setLogExpanded = useCallback((expanded: boolean) => {
    if (expanded) { setOpenCardId(null); setActiveSurface("log"); }
    else setActiveSurface((current) => current === "log" ? null : current);
  }, []);
  const setPhoneMenuExpanded = useCallback((expanded: boolean) => {
    if (!expanded) {
      setActiveSurface((current) => current === "phone-menu" ? null : current);
      return;
    }
    logOpenerRef.current = null;
    setOpenCardId(null);
    setPhoneSection("log");
    setActiveSurface("phone-menu");
  }, []);
  const activateLogPill = useCallback((opener: HTMLButtonElement) => {
    logOpenerRef.current = opener;
    setOpenCardId(null);
    setPhoneSection("log");
    setActiveSurface("phone-menu");
    setLogRevealRequest((request) => request + 1);
  }, []);
  const wasPhoneRef = useRef(isCompact);
  useLayoutEffect(() => {
    if (wasPhoneRef.current === isCompact) return;
    wasPhoneRef.current = isCompact;
    const next = translateSurfaceForLayout(activeSurface, isCompact, phoneSection);
    logOpenerRef.current = null;
    setActiveSurface(next.surface);
    setPhoneSection(next.section);
  }, [isCompact, activeSurface, phoneSection]);
  useLayoutEffect(() => {
    const pending = pendingBreakpointFocusRef.current;
    if (!pending || pending.phone !== isCompact || pending.surface !== activeSurface || pending.section !== phoneSection) return;
    pendingBreakpointFocusRef.current = null;

    const focusTrigger = (): void => {
      if (isCompact) {
        phoneTriggerRef.current?.focus({ preventScroll: true });
        return;
      }
      const section = pending.target.kind === "surface-trigger" ? pending.target.section : pending.section;
      const triggerSelector = section === "settings" ? ".game-panel__menu-trigger" : ".game-panel__log-trigger";
      panelRef.current?.querySelector<HTMLButtonElement>(triggerSelector)?.focus({ preventScroll: true });
    };

    if (pending.target.kind === "log-region") {
      const logRegion = document.getElementById(logRegionId);
      if (logRegion && !logRegion.hidden) logRegion.focus({ preventScroll: true });
      return;
    }
    if (pending.target.kind === "settings-control") {
      const settingsRegion = panelRef.current?.querySelector<HTMLElement>(".game-panel__menu .game-panel__options");
      const firstControl = settingsRegion?.querySelector<HTMLElement>(
        'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      );
      if (firstControl && firstControl.getClientRects().length > 0) firstControl.focus({ preventScroll: true });
      else focusTrigger();
      return;
    }
    focusTrigger();
  }, [isCompact, activeSurface, phoneSection, logRegionId]);
  const setMenuExpanded = useCallback((expanded: boolean) => {
    if (expanded) logOpenerRef.current = null;
    if (expanded) { setOpenCardId(null); setActiveSurface("menu"); }
    else setActiveSurface((current) => current === "menu" ? null : current);
  }, []);
  // Desktop: the opened log or menu unfolds below the fold on a full panel. Scroll it into view, but never the dice out.
  useLayoutEffect(() => {
    const body = panelRef.current?.querySelector<HTMLElement>(".game-panel__body");
    if (isCompact || activeSurface === null || !body) return;
    const region = body.querySelector<HTMLElement>(".game-panel__log:not([hidden]), .game-panel__menu:not([hidden])");
    const actions = body.querySelector<HTMLElement>(".game-panel__actions");
    if (!region || !actions) return;
    const bodyRect = body.getBoundingClientRect();
    const hidden = region.getBoundingClientRect().bottom + LOG_REVEAL_PADDING_PX - bodyRect.bottom;
    const room = actions.getBoundingClientRect().top - LOG_REVEAL_PADDING_PX - bodyRect.top;
    if (hidden > 0 && room > 0) body.scrollTop += Math.min(hidden, room);
  }, [isCompact, activeSurface]);
  const itemDialogOpen = Boolean(itemView && itemDialog);
  const rulesOpen = props.rulesOpen ?? false;
  const [noticeAnnouncementState, setNoticeAnnouncementState] = useState<NoticeAnnouncementState>({
    current: null,
    coveredOrdinary: null,
    deliveredIds: [],
  });
  const [previousOrdinary, setPreviousOrdinary] = useState<string | null>(null);
  const committedAnnouncementIdsRef = useRef<Set<string>>(new Set());
  const [detailsFocusKey, setDetailsFocusKey] = useState<string | null>(null);
  const restoreNextHintFocusRef = useRef(false);
  const firstTurnNotice = props.firstTurnNoticeAnnouncement ?? null;
  const hintAnnouncement = props.hintAnnouncement ?? null;
  const adjustmentDecision = !rulesOpen && turnDisplay.decision?.kind === "adjust" ? turnDisplay.decision : null;
  const discardDecision = !rulesOpen && turnDisplay.decision?.kind === "discard" ? turnDisplay.decision : null;
  const announcementSurface: MilestoneAnnouncementSurface | null = adjustmentDecision ? "adjustment"
    : discardDecision ? "discard"
    : turnDisplay.decision === null ? "panel" : null;
  const baseAnnouncement = turnDisplay.announcement;
  const milestoneCandidate = turnDisplay.milestoneCandidate;
  const milestoneComposition = composeMilestoneAnnouncement({
    baseText: baseAnnouncement,
    candidate: milestoneCandidate,
    surface: announcementSurface,
    canPublish: documentVisible && !rulesOpen && !props.confirmationOpen && !itemDialogOpen,
    consumed: milestoneCandidate !== null
      && props.milestoneLedger?.consumed.has(milestoneCandidate.key) === true,
    held: props.milestoneLedger?.held ?? null,
  });
  const decisionOwned = isNoticeAnnouncementOwned({
    engineDecisionOpen: turnDisplay.decision !== null,
    rulesOpen,
    confirmationOpen: props.confirmationOpen ?? false,
    itemDialogOpen,
  });
  // A notice can end the milestone hold without changing the ordinary copy it covers.
  const announcement = selectAnnouncement({
    state: noticeAnnouncementState,
    ordinaryAnnouncement: baseAnnouncement,
    previousOrdinary,
    firstTurnNotice,
    hintAnnouncement: documentVisible ? hintAnnouncement : null,
    decisionOwned,
  });
  const selectedAnnouncement = announcement.announcement;
  const selectedAnnouncementId = selectedAnnouncement === null ? null : noticeAnnouncementIdentity(selectedAnnouncement);
  const statusText = selectedAnnouncement === null ? milestoneComposition.text : announcement.text;
  const ordinaryCommitted = announcementSurface !== null && selectedAnnouncement === null;
  const committedCandidate = ordinaryCommitted && milestoneComposition.candidateKey !== null ? milestoneCandidate : null;
  useLayoutEffect(() => {
    props.onMilestoneAnnouncementCommit?.({
      sessionId: session.sessionId,
      surface: announcementSurface,
      text: announcementSurface === null ? null : statusText,
      ordinary: ordinaryCommitted ? { baseText: baseAnnouncement, milestoneCandidate: committedCandidate } : null,
    });
  }, [announcementSurface, baseAnnouncement, committedCandidate, ordinaryCommitted, props.onMilestoneAnnouncementCommit,
    session.sessionId, statusText]);
  useEffect(() => {
    setPreviousOrdinary(baseAnnouncement);
    if (announcement.announcesNotice && selectedAnnouncement !== null && selectedAnnouncementId !== null
      && !committedAnnouncementIdsRef.current.has(selectedAnnouncementId)
      && (selectedAnnouncement.source !== "hint" || isDocumentVisible())) {
      committedAnnouncementIdsRef.current.add(selectedAnnouncementId);
      setNoticeAnnouncementState((current) => ({
        current: selectedAnnouncement,
        coveredOrdinary: baseAnnouncement,
        deliveredIds: current.deliveredIds.includes(selectedAnnouncementId)
          ? current.deliveredIds : [...current.deliveredIds, selectedAnnouncementId],
      }));
      if (selectedAnnouncement.source === "first-turn") props.onNoticeAnnounced?.(selectedAnnouncement);
      else props.onHintStatusAcknowledged?.(selectedAnnouncement.acknowledgement);
      return;
    }
    const sameCurrent = noticeAnnouncementState.current !== null
      && selectedAnnouncementId === noticeAnnouncementIdentity(noticeAnnouncementState.current);
    if (noticeAnnouncementState.current !== null
      && (decisionOwned || baseAnnouncement !== noticeAnnouncementState.coveredOrdinary || !sameCurrent)) {
      setNoticeAnnouncementState((current) => current.current === noticeAnnouncementState.current
        ? { ...current, current: null, coveredOrdinary: null }
        : current);
    }
  }, [announcement.announcesNotice, selectedAnnouncement, selectedAnnouncementId, baseAnnouncement,
    decisionOwned, noticeAnnouncementState.current, noticeAnnouncementState.coveredOrdinary,
    props.onNoticeAnnounced, props.onHintStatusAcknowledged]);
  useGameShortcuts({
    canRoll: turnDisplay.canRoll,
    canSkip: turnDisplay.canSkip,
    surfaceOpen: activeSurface !== null,
    itemDialogOpen: itemDialogOpen || rulesOpen,
  }, { onRoll: requestRoll, onSkip: props.onSkip });
  useEffect(() => {
    if (!props.onItemDialogOpenChange) return;
    props.onItemDialogOpenChange(itemDialogOpen);
    return () => props.onItemDialogOpenChange?.(false);
  }, [itemDialogOpen, props.onItemDialogOpenChange]);
  const rollButtonRef = useRef<HTMLButtonElement>(null);
  const restoreRollFocusRef = useRef(false);
  // Rules fallback when the opener is gone: the menu trigger (the phone one on phones), the dice, the heading.
  const getRulesFallbackFocus = useCallback((): HTMLElement | null => {
    const menuTrigger = phoneTriggerRef.current ?? panelRef.current?.querySelector<HTMLElement>(".game-panel__menu-trigger");
    return [menuTrigger, rollButtonRef.current, headingRef.current]
      .find((candidate) => isFocusRestorable(candidate ?? null, { allowAriaDisabled: true })) ?? null;
  }, []);
  // The one child-facing opener (menu, lottery, and the item card in 6B); the panel binds its fallback.
  const onOpenRules = props.onOpenRules;
  const openRules = useCallback<OpenRules>((sectionId, opener) => {
    onOpenRules?.(sectionId, opener, getRulesFallbackFocus);
  }, [onOpenRules, getRulesFallbackFocus]);
  const openHintRules = useCallback((sectionId: RulesSectionId, opener: HTMLElement, candidateKey: string): void => {
    setDetailsFocusKey(candidateKey);
    onOpenRules?.(sectionId, opener, () => null);
  }, [onOpenRules]);
  const restoreHintActionFocus = useCallback((): void => {
    restoreNextHintFocusRef.current = true;
  }, []);
  const completeHintDetailsFocus = useCallback((candidateKey: string): void => {
    setDetailsFocusKey((current) => current === candidateKey ? null : current);
  }, []);
  const restoreHintDetails = !decisionOwned && detailsFocusKey !== null
    && props.hintCard?.candidate.key === detailsFocusKey;
  useLayoutEffect(() => {
    if (decisionOwned) return;
    if (detailsFocusKey !== null && props.hintCandidateKey !== detailsFocusKey) {
      setDetailsFocusKey(null);
      getRulesFallbackFocus()?.focus({ preventScroll: true });
    }

    if (!restoreNextHintFocusRef.current) return;
    const currentHint = props.hintCard ?? null;
    const root = panelRef.current?.parentElement?.querySelector<HTMLElement>(".first-play-hint");
    const closeButton = currentHint !== null && root?.getAttribute("data-guide-candidate-key") === currentHint.candidate.key
      ? root.querySelector<HTMLElement>("[data-guide-action=close]") : null;
    const fallback = rollButtonRef.current ?? headingRef.current;
    const focusTarget = isFocusRestorable(closeButton) ? closeButton : fallback;
    restoreNextHintFocusRef.current = false;
    if (isFocusRestorable(focusTarget, { allowAriaDisabled: true })) focusTarget.focus({ preventScroll: true });
  }, [props.hintCard?.candidate.key, props.hintCandidateKey, decisionOwned, detailsFocusKey, getRulesFallbackFocus]);
  const draftItem = itemView?.draft.items[0];
  const presentedDecision = turnDisplay.decision;
  // Always read the latest presentation lock, so a callback captured earlier is a no-op once a lock starts.
  const itemUseLockedRef = useRef<boolean>(turnDisplay.itemUseLocked);
  itemUseLockedRef.current = turnDisplay.itemUseLocked;

  const selectItem = useCallback((instanceId: string, kind: ItemKind) => {
    if (!itemView || itemView.phase !== "idle" || itemUseLockedRef.current) return;
    if (kind === "route-ticket" || kind === "direction-ticket") {
      setItemDialog({ kind, instanceId });
      return;
    }
    if (kind === "double" || kind === "rapid" || kind === "deadhead" || kind === "transfer-guide" || kind === "local") {
      props.onEditItemDraft?.({ items: [{ kind, instanceId }] });
    }
  }, [itemView, props.onEditItemDraft]);

  const activateInventoryItem = useCallback((instanceId: string, kind: ItemKind, opener: HTMLElement) => {
    const current = itemView;
    const usable = current?.usableItems.find((item) => item.instanceId === instanceId);
    if (!current || current.phase !== "idle" || current.decision || usable?.usable !== true || itemUseLockedRef.current) return;
    setOpenItemCard(null);
    itemDialogOpenerRef.current = opener;
    opener.focus({ preventScroll: true });
    selectItem(instanceId, kind);
  }, [itemView, selectItem, setOpenItemCard]);
  const restoreItemDialogFocus = useCallback(() => {
    const opener = itemDialogOpenerRef.current;
    itemDialogOpenerRef.current = null;
    if (opener?.isConnected) opener.focus({ preventScroll: true });
  }, []);
  const chooseItemDialogCommand = useCallback((command: PreRollItemCommand) => {
    if (itemUseLockedRef.current) return;
    props.onEditItemDraft?.({ items: [command] });
    setItemDialog(null);
    restoreItemDialogFocus();
  }, [props.onEditItemDraft, restoreItemDialogFocus]);

  // A time limit can play the turn while the dialog is open; its choices belong to the station before the move.
  const choosing = itemView?.phase === "idle";
  useEffect(() => {
    if (!itemDialog || choosing) return;
    setItemDialog(null);
    restoreItemDialogFocus();
  }, [itemDialog, choosing, restoreItemDialogFocus]);

  // The presented decision (not the raw session decision) closes any open item card.
  useEffect(() => {
    if (!presentedDecision || !openCardId) return;
    setOpenCardId(null);
    setActiveSurface((current) => current === "card" ? null : current);
  }, [presentedDecision, openCardId]);

  const clearDraft = useCallback(() => {
    if (itemView?.phase === "idle" && !itemUseLockedRef.current) props.onEditItemDraft?.({ items: [] });
  }, [itemView?.phase, props.onEditItemDraft]);

  useEffect(() => {
    if (!itemView || itemView.phase !== "idle" || !draftItem || itemDialog || turnDisplay.itemUseLocked) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented || itemUseLockedRef.current) return;
      // e.g. the 新規 confirmation: its Escape must close it, not clear the draft behind it.
      if (modalDialogOpen()) return;
      event.preventDefault();
      clearDraft();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [itemView, draftItem, itemDialog, clearDraft, turnDisplay.itemUseLocked]);

  // A presented decision arms the final dice focus. It is spent only once interaction is available; while the
  // presentation still runs, a modal teardown that would drop focus on <body> parks it on the aria-disabled dice.
  useEffect(() => {
    if (presentedDecision) {
      restoreRollFocusRef.current = true;
      return;
    }
    if (!restoreRollFocusRef.current) return;
    const dice = rollButtonRef.current;
    if (!dice) return;
    if (turnDisplay.canRoll) {
      restoreRollFocusRef.current = false;
      dice.focus({ preventScroll: true });
      return;
    }
    const active = document.activeElement;
    if (!active || active === document.body) dice.focus({ preventScroll: true });
  }, [presentedDecision, turnDisplay.canRoll]);

  useLayoutEffect(() => {
    if (logRevealRequest === 0) return;
    const region = document.getElementById(logRegionId);
    const scroller = region && panelScroller(region);
    if (!scroller || region.hidden) return;
    const scrollerRect = scroller.getBoundingClientRect();
    const regionRect = region.getBoundingClientRect();
    if (regionRect.top < scrollerRect.top || regionRect.top >= scrollerRect.bottom) {
      scroller.scrollTop += regionRect.top - scrollerRect.top - LOG_REVEAL_PADDING_PX;
    }
    region.focus({ preventScroll: true });
  }, [logRevealRequest, logRegionId]);

  useLayoutEffect(() => {
    if (!presentedDecision) headingRef.current?.focus({ preventScroll: true });
  }, []);

  // The pill gives way to other notices on short screens; its focus then moves to the visible menu trigger.
  useLayoutEffect(() => {
    const active = document.activeElement;
    if (active?.classList.contains("turn-result__pill") && getComputedStyle(active).display === "none") {
      phoneTriggerRef.current?.focus({ preventScroll: true });
    }
  });

  const turnLog = (
    <TurnLogDrawer
      embedded={isCompact}
      expanded={isCompact ? phoneLogOpen : activeSurface === "log"}
      onExpandedChange={isCompact ? setPhoneMenuExpanded : setLogExpanded}
      logRegionId={logRegionId}
      logOpenerRef={logOpenerRef}
      summary={<TurnLogSummary display={turnDisplay} />}
      notice={itemView && turnDisplay.itemNoticePublished ? <ItemEventNotice
        lastMove={turnDisplay.itemNoticeMove} turn={turnDisplay.turn} network={network} presentation={presentation}
      /> : null}
      effectTexts={effectModels.map((model) => model.text)}
      routeSummary={<details className="game-panel__route-summary">
        <summary><span className="menu-row__label">未踏破の区間と次の駅</span><ChevronIcon /></summary>
        <RemainingSections goal={goal} lines={goalLines} />
        <section aria-label="乗車中の次の駅">
          <h2>乗車中の次の駅</h2>
          <p><PhraseText text={`${serviceName(network, ride.serviceId, presentation)}・${directionLabel(network, ride.serviceId, ride.direction)}`} /></p>
          {upcomingStations.length > 0 ? (
            <ol>{upcomingStations.map((stationId) => <li key={stationId}><PhraseText text={stationName(network, stationId, presentation)} /></li>)}</ol>
          ) : <p>この路線に次の駅はありません。</p>}
        </section>
      </details>}
      candidates={turnDisplay.logRide && turnDisplay.candidateDrawSlotCount > 1 ? (
        <details className="game-panel__candidates" key={game.turn}>
          <summary>
            <span className="menu-row__label">抽選の候補</span>
            <span className="menu-row__value">{turnDisplay.candidateDrawSlotCount}</span>
            <ChevronIcon />
          </summary>
          <ul>{candidates.map((row) => <li key={row.groupId}>
            <LineBadge size="sm" model={lineBadgeFor(row.serviceIds[0]!, presentation, network.servicesById.get(row.serviceIds[0]!)?.color)} />
            {row.serviceIds.length > 1 && <span className="menu-row__value">抽選枠{row.serviceIds.length}</span>}
          </li>)}</ul>
          {onOpenRules && <button type="button" className="rules-opener"
            onClick={(event) => openRules("lottery", event.currentTarget)}>抽選の確率を見る</button>}
        </details>
      ) : null}
    />
  );
  const gameMenu = (
    <GameMenu
      embedded={isCompact}
      parentTriggerRef={phoneTriggerRef}
      expanded={isCompact ? phoneSettingsOpen : activeSurface === "menu"}
      onExpandedChange={isCompact ? setPhoneMenuExpanded : setMenuExpanded}
      saveStatus={props.onNewGame && <SaveStatusLine status={saveStatus} message={saveStatusMessage(saveStatus)} />}
      saveStatusFirst={isSaveWarning(saveStatus)}
      follow={follow}
      reducedMotion={reducedMotion}
      speedId={props.speedId}
      presentationLevel={props.presentationLevel}
      lines={legendGroups}
      targetColor={goal.badge.color ?? undefined}
      lockedGroupIds={lockedGroupIds}
      selectedGroupIds={selectedGroupIds}
      onToggleFollow={props.onToggleFollow}
      onSelectSpeed={props.onSelectSpeed}
      onSelectPresentation={props.onSelectPresentation}
      onNewGame={props.onNewGame}
      onShowTitle={props.onShowTitle}
      onToggleGroup={toggleGroup}
      onSetOperator={setOperator}
      onShowAll={showAllLineGroups}
      onOpenRules={onOpenRules ? openRules : undefined}
    />
  );

  return (
    <>
    <main ref={panelRef} className={`game-panel${isCompact ? " game-panel--compact" : ""}`} aria-label="ゲーム操作" inert={Boolean(adjustmentDecision)}>
      <GameHud
        compact={isCompact}
        floatsCovered={activeSurface === "phone-menu"}
        turnResult={isCompact
          ? <TurnResultPill model={turnDisplay.turnResult} logRegionId={logRegionId} expanded={phoneLogOpen} onActivate={activateLogPill} />
          : <TurnResultCard model={turnDisplay.turnResult} />}
        milestoneFlash={turnDisplay.milestoneFlash}
        proximity={turnDisplay.proximity}
        goalCopy={goal.copy}
        collection={turnDisplay.collection}
        inventory={itemView && <InventoryPanel
          view={itemView} openItemId={openCardId} onOpenItemChange={setOpenItemCard} onUse={activateInventoryItem}
          itemUseLocked={turnDisplay.itemUseLocked} decisionOpen={presentedDecision !== null}
          slotTargetRefs={props.turnMomentTargets?.slots} headerTargetRef={props.turnMomentTargets?.inventoryHeader}
          onOpenRules={onOpenRules ? openRules : undefined}
          stationName={(stationId) => stationName(network, stationId, presentation)}
          goalCopy={goal.copy}
        />}
        stagedItem={draftItem && itemView && <div className="item-staged-summary">
          <p className="item-staged-summary__text"><span className="item-staged-summary__label">選択中：</span>
            <strong><PhraseText text={ITEM_DESCRIPTIONS[draftItem.kind].name} /></strong>
            {draftItem.kind === "route-ticket" && <span><PhraseText text={`（${serviceName(network, draftItem.serviceId, presentation)}。向きは抽選）`} /></span>}
            {draftItem.kind === "direction-ticket" && <span><PhraseText text={`（${directionLabel(network, itemView.position.currentServiceId, draftItem.direction)}）`} /></span>}
          </p>
          <button type="button" onClick={clearDraft} disabled={phase !== "idle" || turnDisplay.itemUseLocked}>選択を解除</button>
          <span className="visually-hidden">Escapeキーで選択を解除できます。</span>
        </div>}
        title={display.title}
        subtitle={display.subtitle}
        headingRef={headingRef}
        station={stationName(network, turnDisplay.progress.stationId, presentation)}
        ride={currentRideName}
        lineBadge={lineBadge}
        direction={directionLabel(network, ride.serviceId, ride.direction)}
        rail={rail}
        turn={turnDisplay.turn}
        completed={goal.completedCount(turnDisplay.progress.completedSegmentIds)}
        required={props.requiredCount}
        goalGuidance={turnDisplay.goalGuidance}
        saveStatus={saveStatus}
        saveStatusMessage={saveStatusMessage(saveStatus)}
        canRoll={canRoll}
        animating={animating}
        drawing={turnDisplay.phase === "lottery-flip" || turnDisplay.phase === "lottery-settle"}
        awaitingOthers={session.phase === "waiting" && turnDisplay.phase === "published"}
        draftSelected={Boolean(draftItem)}
        draftSkipsDie={draftItem?.kind === "local" || draftItem?.kind === "deadhead"}
        rollButtonRef={rollButtonRef}
        onRoll={requestRoll}
        onSkip={props.onSkip}
        effects={effectModels}
        decisionOpen={adjustmentDecision !== null}
        policy={game.config.itemPolicy}
        canSkip={turnDisplay.canSkip}
        rideTargetRef={props.turnMomentTargets?.ride}
        directionTargetRef={props.turnMomentTargets?.direction}
        disclosures={isCompact
          ? <PhoneGameMenu expanded={activeSurface === "phone-menu"} section={phoneSection}
            numbers={<HudNumbers turn={turnDisplay.turn} collection={turnDisplay.collection} />}
            openerRef={logOpenerRef} triggerRef={phoneTriggerRef} onExpandedChange={setPhoneMenuExpanded}
            onSectionChange={setPhoneSection} log={turnLog} settings={gameMenu} />
          : <div className="game-panel__disclosures">{turnLog}{gameMenu}</div>}
      />
      {announcementSurface === "panel" && <p className="visually-hidden" role="status" aria-live="polite" aria-atomic="true">
        {statusText}
      </p>}
      {itemView && itemDialog && (
        <ItemUseDialog
          kind={itemDialog.kind}
          instanceId={itemDialog.instanceId}
          view={itemView}
          network={network}
          presentation={presentation}
          onChoose={chooseItemDialogCommand}
          timeLimit={props.timeLimit}
          goalCopy={goal.copy}
          onClose={() => { setItemDialog(null); restoreItemDialogFocus(); }}
        />
      )}
      {discardDecision && <DiscardChoice
        announcement={statusText}
        decision={discardDecision}
        timeLimit={props.timeLimit}
        onDiscard={(instanceId) => props.onDiscardItem?.(instanceId)}
        goalCopy={goal.copy}
      />}
    </main>
    {/* Deferred under the rules (state retained); it mounts after the inert panel when shown. */}
    {adjustmentDecision && <RollAdjustment
      announcement={statusText}
      decision={adjustmentDecision}
      timeLimit={props.timeLimit}
      landings={turnDisplay.adjustmentLandings}
      onContinue={(decision) => props.onAdjustItemRoll?.(decision)}
      onSkip={props.onSkip}
      canSkip={turnDisplay.canSkip}
    />}
    {props.hintCard && (
      <FirstPlayHint
        key={props.hintCard.candidate.key}
        candidate={props.hintCard.candidate}
        acknowledgement={props.hintCard.acknowledgement}
        onShown={props.onHintShown}
        onClose={props.onHintClose ?? (() => undefined)}
        onDisable={props.onHintDisable ?? (() => undefined)}
        onDetails={(sectionId, opener) => openHintRules(sectionId, opener, props.hintCard!.candidate.key)}
        onRestoreFocus={restoreHintActionFocus}
        onDetailsFocusRestored={restoreHintDetails ? completeHintDetailsFocus : undefined}
      />
    )}
    </>
  );
});
