import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode, type Ref } from "react";
import type { GameState, ItemGameState } from "../../../types/network";
import type { RailwayNetwork } from "../engine";
import type { ClearResult } from "../clearResult";
import { PHONE_MEDIA_QUERY } from "../../map/mapConfig";
import { browserResultShareActions, type ResultShareActions } from "../resultShareActions";
import { browserResultImageShareActions, buildXIntentUrl, type ResultImageShareActions } from "../resultImageShareActions";
import { useClearImageShare } from "../useClearImageShare";
import { ShareImageDialog } from "./ShareImageDialog";
import type { RouteImageState } from "../../map/routeImage";
import { type SaveWriteResult, saveStatusMessage } from "../store/persistence";
import { mainStationName } from "../presentation";
import type { PresentationResolver } from "../presentationResolver";
import type { CollectionProgress } from "../collectionProgress";
import { trackEvent } from "../../analytics/analytics";
import { linePlateTextColor } from "../hudText";
import { achievementNames } from "../../records/achievements";
import type { ClearReceipt } from "../../records/playerRecords";
import type { CoverageCount } from "../../records/coverage";
import { clearCoverageText, clearRecordText } from "../../records/recordsText";
import { ActionIcon } from "./ActionIcon";
import { ChevronIcon } from "./ChevronIcon";
import { PhraseText } from "./PhraseText";
import { ClearAnnouncements, type ClearAnnouncement } from "./ClearAnnouncements";
import { ClearHighlights } from "./ClearHighlights";
import { ClearHistory, HISTORY_PAGE_SIZE } from "./ClearHistory";
import { ClearReplayControls } from "./ClearReplayControls";
import type { ClearReplayStore } from "../clearReplayStore";
import type { HistoryRow } from "../historyRows";
import { createGoalModel } from "../goalModel";
import { buildHistoryRows } from "../historyRows";
import { createClearReplayStore } from "../clearReplayStore";

export { HISTORY_PAGE_SIZE };

function subscribePhoneWidth(listener: () => void): () => void {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return () => {};
  const query = window.matchMedia(PHONE_MEDIA_QUERY);
  if (typeof query.addEventListener === "function") {
    query.addEventListener("change", listener);
    return () => query.removeEventListener("change", listener);
  }
  query.addListener(listener);
  return () => query.removeListener(listener);
}

function getPhoneWidth(): boolean {
  return typeof window !== "undefined" && typeof window.matchMedia === "function"
    && window.matchMedia(PHONE_MEDIA_QUERY).matches;
}

function isVisibleInLayout(element: HTMLElement | null): element is HTMLElement {
  if (!element?.isConnected) return false;
  for (let current: HTMLElement | null = element; current; current = current.parentElement) {
    if (current.hidden || current.getAttribute("aria-hidden") === "true") return false;
    const style = window.getComputedStyle(current);
    if (style.display === "none" || style.visibility === "hidden") return false;
  }
  return true;
}

/** The end of a game with others, in place of the lone player's clear. */
export interface SharedResult {
  readonly title: string;
  /** Beside the title: how many played and how long. */
  readonly detail: ReactNode;
  readonly summary: string;
  readonly standings: ReactNode;
  readonly coveredSections: number;
  readonly requiredCount: number;
  /** Whether `onPlayAgain` leads anywhere, and what to know about it. */
  readonly again: { readonly possible: boolean; readonly note: string };
}

interface ClearScreenProps {
  game: GameState | ItemGameState;
  network: RailwayNetwork;
  presentation: PresentationResolver;
  /** Result derived once per published clear (see usePublishedClearResult). */
  result: ClearResult;
  historyRows?: readonly HistoryRow[];
  replayStore?: ClearReplayStore;
  reducedMotion?: boolean;
  /** Published collection counters; omitted by callers that render the screen outside the game (e.g. share tests). */
  collection?: CollectionProgress;
  shareActions?: ResultShareActions;
  /** The pre-generated route PNG; image actions exist only while it is pending or ready. */
  routeImage?: RouteImageState;
  imageShareActions?: ResultImageShareActions;
  /** Called in the click that starts a PNG download, so its object URL outlives the download. */
  onImageDownloadStarted?: () => void;
  itemNotice?: ReactNode;
  /** How this clear changed the player's records; absent when it was not recorded. */
  record?: { readonly receipt: ClearReceipt; readonly kept: boolean; readonly coverage: CoverageCount };
  /** The goal sentence announced once by the screen's single live region; empty when the turn has none. */
  completionAnnouncement?: string;
  /** Result of saving the clearing turn; a failure must stay visible here. A game with others is never saved. */
  saveStatus: SaveWriteResult | null;
  shared?: SharedResult;
  onPlayAgain: () => void;
  onShowTitle: () => void;
  /** The card element, so the map can frame the route in the area the card leaves open. */
  cardRef?: Ref<HTMLElement>;
}

const UNAVAILABLE_IMAGE: RouteImageState = { kind: "unavailable" };
const IMAGE_FAILED_NOTE = "画像を作成できませんでした。文面だけで共有できます。";
const noop = (): void => {};

function formatCount(value: number): string {
  return value.toLocaleString("ja-JP");
}

function Stat({ label, value, unit }: { label: string; value: number; unit: string }): React.JSX.Element {
  return <div><dt><PhraseText text={label} /></dt><dd>{formatCount(value)}<span className="clear-screen__stat-unit">{unit}</span></dd></div>;
}

/** Commemorative head mark, like the plate on a special train. Decorative: the sentence below says the same. */
function ClearHeadMark({ text }: { text: string }): React.JSX.Element {
  return (
    <span className="clear-screen__head-mark" aria-hidden="true">
      <span>{text}</span><strong>踏破</strong>
    </span>
  );
}

/** Shown once the clearing move has finished animating (spec 6.1). */
export function ClearScreen({ game, network, presentation, result, historyRows, replayStore, reducedMotion = false, collection, saveStatus, shared, itemNotice, record, completionAnnouncement = "", shareActions = browserResultShareActions(), routeImage = UNAVAILABLE_IMAGE, imageShareActions: injectedImageActions, onImageDownloadStarted = noop, onPlayAgain, onShowTitle, cardRef }: ClearScreenProps) {
  const [shareMessage, setShareMessage] = useState<string | null>(null);
  const [showShareText, setShowShareText] = useState(false);
  const [announcement, setAnnouncement] = useState<ClearAnnouncement | null>(null);
  const [historyDialogOpen, setHistoryDialogOpen] = useState(false);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const clearCardRef = useRef<HTMLElement | null>(null);
  const focusedRegionRef = useRef<"content" | "controls" | "other">("other");
  const focusedElementRef = useRef<HTMLElement | null>(null);
  const historyOpenerRef = useRef<HTMLButtonElement | null>(null);
  const ownedReplayStore = useMemo(() => createClearReplayStore({ route: result.route, reducedMotion }), [result.route]);
  const activeReplayStore = replayStore ?? ownedReplayStore;
  const replayUi = useSyncExternalStore(activeReplayStore.subscribeUi, activeReplayStore.getUiSnapshot, activeReplayStore.getUiSnapshot);
  const replayPhase = replayUi.phase;
  const phoneWidth = useSyncExternalStore(subscribePhoneWidth, getPhoneWidth, () => false);
  const replayCollapsed = !replayUi.cardExpanded && replayPhase !== "idle" && !reducedMotion;
  const previousReplayCollapsedRef = useRef(replayCollapsed);
  const previousHistoryDialogOpenRef = useRef(historyDialogOpen);
  const setCardRef = useCallback((node: HTMLElement | null): void => {
    clearCardRef.current = node;
    if (typeof cardRef === "function") cardRef(node);
    else if (cardRef) cardRef.current = node;
  }, [cardRef]);
  const goal = useMemo(() => createGoalModel(game.config, network, presentation), [game, network, presentation]);
  const savedRows = useMemo(() => historyRows ?? buildHistoryRows(game.movementHistory, network, presentation, goal.copy.reached),
    [historyRows, game, network, presentation, goal]);
  useEffect(() => {
    ownedReplayStore.activate();
    return () => ownedReplayStore.dispose();
  }, [ownedReplayStore]);
  useLayoutEffect(() => {
    const onFocusIn = (event: FocusEvent): void => {
      const target = event.target instanceof HTMLElement ? event.target : null;
      focusedElementRef.current = target;
      const card = clearCardRef.current;
      if (!target || !card?.contains(target)) {
        focusedRegionRef.current = "other";
        return;
      }
      if (target.closest(".clear-screen__content")) {
        focusedRegionRef.current = "content";
      } else if (target.closest(".clear-replay-controls")) {
        focusedRegionRef.current = "controls";
      } else {
        focusedRegionRef.current = "other";
      }
    };
    // A blur to nowhere (e.g. tapping empty space) leaves no focusin, so record it here; a blur caused by the
    // element being removed keeps the last region so the collapse/expand handoff can still restore focus.
    const onFocusOut = (event: FocusEvent): void => {
      const target = event.target instanceof HTMLElement ? event.target : null;
      if (!target || event.relatedTarget !== null) return;
      queueMicrotask(() => {
        const active = document.activeElement;
        if (!target.isConnected || (active !== null && active !== document.body)) return;
        focusedRegionRef.current = "other";
        focusedElementRef.current = null;
      });
    };
    document.addEventListener("focusin", onFocusIn);
    document.addEventListener("focusout", onFocusOut);
    return () => {
      document.removeEventListener("focusin", onFocusIn);
      document.removeEventListener("focusout", onFocusOut);
    };
  }, []);
  useLayoutEffect(() => {
    const wasCollapsed = previousReplayCollapsedRef.current;
    previousReplayCollapsedRef.current = replayCollapsed;
    const card = clearCardRef.current;
    if (!card) return;

    const focusedElement = focusedElementRef.current;
    const focusStayedOnElement = focusedElement?.isConnected && document.activeElement === focusedElement;
    const transitionChanged = wasCollapsed !== replayCollapsed;
    const focusWasLostFromControls = focusedRegionRef.current === "controls" && !focusStayedOnElement;
    if (transitionChanged && !wasCollapsed && replayCollapsed) {
      if (focusedRegionRef.current === "content" || focusWasLostFromControls) {
        const target = replayPhase === "playing"
          ? card.querySelector<HTMLButtonElement>(".clear-replay-controls__toggle")
          : card.querySelector<HTMLButtonElement>(".clear-replay-controls__results");
        target?.focus({ preventScroll: true });
      }
      return;
    }
    if (transitionChanged && wasCollapsed && !replayCollapsed) {
      card.scrollTop = 0;
      if (focusWasLostFromControls) {
        const target = card.querySelector<HTMLButtonElement>(".clear-replay-controls__start") ?? headingRef.current;
        target?.focus({ preventScroll: true });
      }
      return;
    }

    // Pause, natural completion and finish replace the focused strip control while the strip remains visible.
    if (!transitionChanged && focusWasLostFromControls && (replayPhase === "playing" || replayPhase === "paused" || replayPhase === "done")) {
      const target = replayPhase === "playing"
        ? card.querySelector<HTMLButtonElement>(".clear-replay-controls__toggle")
        : replayPhase === "paused"
          ? card.querySelector<HTMLButtonElement>(".clear-replay-controls__toggle")
          : replayUi.cardExpanded
            ? card.querySelector<HTMLButtonElement>(".clear-replay-controls__start")
            : card.querySelector<HTMLButtonElement>(".clear-replay-controls__results");
      target?.focus({ preventScroll: true });
    }
  }, [replayPhase, replayUi.cardExpanded, replayCollapsed, phoneWidth]);
  useLayoutEffect(() => {
    const wasOpen = previousHistoryDialogOpenRef.current;
    previousHistoryDialogOpenRef.current = historyDialogOpen;
    if (!wasOpen || historyDialogOpen) return;
    const card = clearCardRef.current;
    if (!card || isVisibleInLayout(historyOpenerRef.current)) return;
    const target = [".clear-replay-controls__toggle", ".clear-replay-controls__results"]
      .map((selector) => card.querySelector<HTMLButtonElement>(selector)).find(isVisibleInLayout);
    target?.focus({ preventScroll: true });
  }, [historyDialogOpen, phoneWidth, replayCollapsed, replayPhase, replayUi.cardExpanded]);
  useLayoutEffect(() => {
    const map = document.querySelector<HTMLElement>(".map-container");
    const card = clearCardRef.current;
    if (!map || !card || !replayCollapsed || phoneWidth) {
      map?.style.removeProperty("--clear-replay-attribution-bottom");
      return;
    }

    const updateAttributionPosition = (): void => {
      const lift = Math.max(0, window.innerHeight - card.getBoundingClientRect().top + 12);
      map.style.setProperty("--clear-replay-attribution-bottom", `${lift}px`);
    };
    updateAttributionPosition();
    window.addEventListener("resize", updateAttributionPosition);
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(updateAttributionPosition);
    observer?.observe(card);
    return () => {
      window.removeEventListener("resize", updateAttributionPosition);
      observer?.disconnect();
      map.style.removeProperty("--clear-replay-attribution-bottom");
    };
  }, [replayCollapsed, phoneWidth, replayPhase, replayUi.cardExpanded]);
  useLayoutEffect(() => {
    const screen = headingRef.current?.closest<HTMLElement>(".clear-screen");
    if (!headingRef.current || !screen) return;
    screen.scrollTop = 0;
    headingRef.current.focus({ preventScroll: true });
  }, []);
  const { turns, moves, transfers } = result.summary;
  const { shareText } = result;
  const canShare = shareActions.canShare(shareText);
  const imageActions = useMemo(() => injectedImageActions ?? browserResultImageShareActions(), [injectedImageActions]);
  const imageShareProbeFile = useMemo(() => typeof File === "undefined"
    ? null
    : new File(["png"], "yamanote-sugoroku-route.png", { type: "image/png" }), []);
  const fileShareSupported = useMemo(() => {
    if (routeImage.kind === "ready") return imageActions.canShareFile(routeImage.image.file);
    if (routeImage.kind === "pending" && imageShareProbeFile) return imageActions.canShareFile(imageShareProbeFile);
    return false;
  }, [imageActions, imageShareProbeFile, routeImage]);
  // Where "Xでシェア" opens the native sheet with the PNG and the same text, a text-only 共有 button would only repeat it.
  const fileShareActive = routeImage.kind === "ready" && fileShareSupported;
  const announce = useCallback((text: string): void => setAnnouncement((previous) => ({ id: (previous?.id ?? 0) + 1, text })), []);
  const showMessage = (text: string | null, textFallback: boolean): void => {
    setShowShareText(textFallback);
    setShareMessage(text);
    if (text !== null) announce(text);
  };
  // Every share, copy or save completes a running replay first, so the route is whole when the action starts.
  const finishReplay = useCallback((): void => {
    const phase = activeReplayStore.getPhase();
    if (phase === "playing" || phase === "paused") activeReplayStore.finish();
  }, [activeReplayStore]);
  const openHistoryFromReplay = useCallback((opener: HTMLButtonElement): void => {
    historyOpenerRef.current = opener;
    activeReplayStore.pause();
    setHistoryDialogOpen(true);
  }, [activeReplayStore]);
  // An image message keeps the selectable text fallback of an earlier failed copy on screen.
  const showImageMessage = useCallback((text: string | null): void => {
    setShareMessage(text);
    if (text !== null) announce(text);
  }, [announce]);
  const againNote = shared?.again.note ?? "";
  const saidAgainNote = useRef(againNote);
  useEffect(() => {
    if (saidAgainNote.current === againNote) return;
    saidAgainNote.current = againNote;
    if (againNote) announce(againNote);
  }, [againNote, announce]);
  // An image failure is only shown as a note, never announced: it can land in the same commit as the publication and
  // would replace the completion sentence in the single polite region before it is spoken.
  // When the image becomes ready, 共有 is replaced by Xでシェア; keep keyboard focus on the share row.
  const textShareFocusedRef = useRef(false);
  const shareToXRef = useRef<HTMLButtonElement | null>(null);
  useLayoutEffect(() => {
    if (!fileShareActive || !textShareFocusedRef.current) return;
    textShareFocusedRef.current = false;
    shareToXRef.current?.focus({ preventScroll: true });
  }, [fileShareActive]);
  const imageShare = useClearImageShare({
    image: routeImage, shareText, actions: imageActions, finishReplay,
    onMessage: showImageMessage, onDownloadStarted: onImageDownloadStarted, measured: !shared,
  });
  const [sharingImage, setSharingImage] = useState(false);
  const copyResult = async () => {
    finishReplay();
    const copied = await shareActions.copy(shareText);
    if (!shared) trackEvent("result_share", { method: "copy", outcome: copied ? "success" : "failed" });
    showMessage(copied
      ? "結果をコピーしました"
      : "コピーできませんでした。下の文面を選択してコピーしてください。", !copied);
  };
  const shareResult = async () => {
    finishReplay();
    const outcome = await shareActions.share(shareText);
    if (!shared) trackEvent("result_share", { method: "share", outcome: outcome === "shared" ? "success" : outcome });
    if (outcome === "cancelled") return;
    showMessage(outcome === "failed"
      ? "共有できませんでした。下の文面を選択してコピーしてください。"
      : null, outcome === "failed");
  };
  const recordText = record ? clearRecordText(record.receipt) : null;
  const coverageText = record ? clearCoverageText(record.receipt, record.coverage) : null;
  const newAchievements = record ? achievementNames(record.receipt.achievements) : [];
  // A failed save already warns that this clear is lost.
  const recordNotKept = record?.kept === false && saveStatus === "saved";
  const goalName = mainStationName(network, game.config.startStationId, presentation);
  const targetBadge = goal.badge;
  const bandStyle = {
    "--strip-color": targetBadge.color ?? "var(--color-ink)",
    "--strip-text": targetBadge.textColor ?? "var(--color-surface)",
  } as CSSProperties;
  const imageActionsAvailable = routeImage.kind === "pending" || routeImage.kind === "ready";
  const imagePending = routeImage.kind === "pending";
  return (
    <section ref={setCardRef} className={`clear-screen${shared ? " clear-screen--shared" : ""}${replayCollapsed ? " clear-screen--replay-collapsed" : ""}`} aria-labelledby="clear-title">
      <ClearAnnouncements completion={[completionAnnouncement, recordText].filter(Boolean).join(" ")} message={announcement} />
      <div className="clear-screen__content" hidden={replayCollapsed} aria-hidden={replayCollapsed} inert={replayCollapsed}>
        <div className="clear-screen__band" style={bandStyle}>
          {targetBadge.code !== null && <span className="hud-strip__code" aria-hidden="true"
            style={{ color: linePlateTextColor(targetBadge.color) }}>{targetBadge.code}</span>}
          <h1 ref={headingRef} id="clear-title" className="clear-screen__title" tabIndex={-1}>
            {shared?.title ?? "クリア！"}
          </h1>
          {shared ? <p className="clear-screen__detail">{shared.detail}</p> : <ClearHeadMark text={goal.copy.clearMark} />}
        </div>
        <p className={`clear-screen__summary${recordText === null ? "" : " clear-screen__summary--with-record"}`}><PhraseText text={shared?.summary ?? goal.copy.clearSummary(goalName)} /></p>
        {shared?.standings}
        {recordText !== null && <p className="clear-screen__record"><PhraseText text={recordText} /></p>}
        {!shared && saveStatus !== "saved" && (
          <p className="clear-screen__save-warning" role="alert">
            セーブ: {saveStatusMessage(saveStatus)}。再読み込みするとこのクリアは残りません。
          </p>
        )}
        {recordNotKept && (
          <p className="clear-screen__save-warning" role="alert">この環境では記録を保存できません。ページを閉じると、今回の記録は残りません。</p>
        )}
        {itemNotice}
        {shared ? (
          <section className="clear-screen__own" aria-labelledby="clear-own">
            <h2 id="clear-own" className="clear-screen__subtitle">あなたの経路</h2>
            <dl className="clear-screen__own-stats">
              <Stat label="踏破した区間" value={shared.coveredSections} unit={`/${formatCount(shared.requiredCount)}`} />
              <Stat label="移動回数（駅間）" value={moves} unit="回" />
              <Stat label="乗換回数" value={transfers} unit="回" />
            </dl>
          </section>
        ) : <dl className="clear-screen__stats">
          <Stat label="所要ターン数" value={turns} unit="ターン" />
          <Stat label="移動回数（駅間）" value={moves} unit="回" />
          <Stat label="乗換回数" value={transfers} unit="回" />
          {collection && (
            <>
              <Stat label="訪れた駅" value={collection.visitedStations} unit={`/${formatCount(collection.totalStations)}`} />
              <Stat label="乗った路線" value={collection.riddenLines} unit={`/${formatCount(collection.totalLines)}`} />
            </>
          )}
        </dl>}
      </div>
      <div className="clear-screen__review">
        {result.route !== null && (
          <ClearReplayControls
            store={activeReplayStore}
            rows={savedRows}
            reducedMotion={reducedMotion}
            onAnnounce={announce}
            onShowHistory={openHistoryFromReplay}
          />
        )}
        <ClearHistory
          game={game}
          network={network}
          presentation={presentation}
          rows={savedRows}
          onBeforeOpen={() => activeReplayStore.pause()}
          open={historyDialogOpen}
          onOpenChange={setHistoryDialogOpen}
          openerRef={historyOpenerRef}
        />
      </div>
      <div className="clear-screen__content" hidden={replayCollapsed} aria-hidden={replayCollapsed} inert={replayCollapsed}>
        {result.route === null && <p className="clear-screen__replay-unavailable">経路を描画できないため、軌跡を再生できません。</p>}
        <div className="clear-screen__share">
          <button type="button" onClick={copyResult}><ActionIcon kind="copy" />結果をコピー</button>
          {canShare && !fileShareSupported && (
            <button
              type="button"
              onClick={shareResult}
              onFocus={() => { textShareFocusedRef.current = true; }}
              onBlur={() => { textShareFocusedRef.current = false; }}
            ><ActionIcon kind="share" />共有</button>
          )}
          {imageActionsAvailable && (
            <>
              <button
                type="button"
                ref={shareToXRef}
                onClick={fileShareActive ? imageShare.shareToX : () => setSharingImage(true)}
                disabled={imagePending}
                aria-describedby={imagePending ? "clear-image-pending-note" : undefined}
              ><ActionIcon kind="x" />Xでシェア</button>
              <button
                type="button"
                onClick={imageShare.saveImage}
                disabled={imagePending}
                aria-describedby={imagePending ? "clear-image-pending-note" : undefined}
              ><ActionIcon kind="save" />画像を保存</button>
            </>
          )}
        </div>
        {sharingImage && routeImage.kind === "ready" && (
          <ShareImageDialog
            imageUrl={routeImage.image.url}
            onContinue={() => { setSharingImage(false); imageShare.shareToX(); }}
            onCancel={() => setSharingImage(false)}
          />
        )}
        <p className="clear-screen__share-status">{shareMessage}</p>
        {routeImage.kind === "failed" && <p className="clear-screen__image-note">{IMAGE_FAILED_NOTE}</p>}
        {showShareText && (
          <div className="clear-screen__share-fallback">
            <label htmlFor="clear-share-text">共有する結果</label>
            <textarea id="clear-share-text" readOnly value={shareText} rows={4} />
          </div>
        )}
        <div className="clear-screen__actions">
          <button type="button" className="button-primary" onClick={onPlayAgain} disabled={shared?.again.possible === false}
            aria-describedby={shared ? "clear-again-note" : undefined}>
            <ActionIcon kind="newGame" />{shared ? "同じメンバーでもう一度" : "もう一度遊ぶ"}
          </button>
          <button type="button" onClick={onShowTitle}>
            タイトルへ
          </button>
          {imageActionsAvailable && (
            <p
              id="clear-image-pending-note"
              className={`clear-screen__image-pending-note${imagePending ? "" : " clear-screen__image-pending-note--reserved"}`}
              aria-hidden={!imagePending}
            >画像を準備中…</p>
          )}
        </div>
        {shared && <p id="clear-again-note" className="clear-screen__again-note">{shared.again.note}</p>}
        <a
          className="menu-row clear-screen__x-text-link"
          href={buildXIntentUrl(shareText)}
          target="_blank"
          rel="noopener"
          onClick={imageShare.handOffTextToX}
        >
          <ActionIcon kind="x" />
          <span className="menu-row__label">文面だけXに投稿</span>
          <ChevronIcon kind="link" />
        </a>
        {(coverageText !== null || newAchievements.length > 0) && (
          <section className="clear-screen__new-records" aria-labelledby="clear-new-records">
            <h2 id="clear-new-records" className="clear-screen__subtitle">記録</h2>
            {coverageText !== null && <p><PhraseText text={coverageText} /></p>}
            {newAchievements.length > 0 && (
              <>
                <p id="clear-new-achievements">新しい実績</p>
                <ul aria-labelledby="clear-new-achievements">{newAchievements.map((name) => <li key={name}>{name}</li>)}</ul>
              </>
            )}
          </section>
        )}
        <ClearHighlights
          highlights={result.highlights}
          network={network}
          presentation={presentation}
          startStationId={game.config.startStationId}
          targetServiceId={goal.kind === "loop" ? game.config.targetServiceId : null}
        />
      </div>
    </section>
  );
}
