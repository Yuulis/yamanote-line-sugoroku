import { useId, useLayoutEffect, useRef, type ReactNode, type RefObject } from "react";
import { PRESENTATION_LEVELS, type PresentationLevel } from "../gameSettings";
import type { OpenRules } from "../rulesGuide";
import { GameLegend, type LegendLine } from "./GameLegend";

const MENU_ICON_SIZE = 16;

export interface GameMenuProps {
  /** Owned by `GamePanel`, which keeps the menu and the turn log mutually exclusive. */
  expanded: boolean;
  embedded?: boolean;
  parentTriggerRef?: RefObject<HTMLElement | null>;
  onExpandedChange: (expanded: boolean) => void;
  follow: boolean;
  reducedMotion: boolean;
  speedLabel: string;
  presentationLevel: PresentationLevel;
  lines: readonly LegendLine[];
  targetColor: string | undefined;
  selectedGroupIds: ReadonlySet<string> | null;
  onToggleFollow: () => void;
  onCycleSpeed: () => void;
  onCyclePresentation: () => void;
  onNewGame: () => void;
  onShowTitle: () => void;
  onToggleGroup: (groupId: string, checked: boolean) => void;
  onSetOperator: (operatorId: string, checked: boolean) => void;
  onShowAll: () => void;
  /** Save state, shown first. */
  saveStatus?: ReactNode;
  /** Opens the in-game rules; the button renders only when supplied. */
  onOpenRules?: OpenRules;
}

/** True while any native `<dialog>` is open, including a non-modal adjustment decision. */
export function modalDialogOpen(): boolean {
  return document.querySelector("dialog[open]") !== null;
}

/** True while the save explanation is open; it lives inside the menu, so it takes the first Escape. */
export function saveExplanationOpen(): boolean {
  return document.querySelector('.game-panel .save-status__trigger[aria-expanded="true"]') !== null;
}

/** Persistent game controls and the grouped line legend, hidden as one disclosure. */
export function GameMenu({
  expanded,
  embedded = false,
  parentTriggerRef,
  onExpandedChange,
  follow,
  reducedMotion,
  speedLabel,
  presentationLevel,
  lines,
  targetColor,
  selectedGroupIds,
  onToggleFollow,
  onCycleSpeed,
  onCyclePresentation,
  onNewGame,
  onShowTitle,
  onToggleGroup,
  onSetOperator,
  onShowAll,
  saveStatus,
  onOpenRules,
}: GameMenuProps): React.JSX.Element {
  const triggerRef = useRef<HTMLButtonElement>(null);
  const regionId = useId();
  const presentationLabel = reducedMotion ? "省略" : PRESENTATION_LEVELS.find((level) => level.id === presentationLevel)!.label;

  useLayoutEffect(() => {
    if (!expanded || embedded) return;
    // Capture phase so the menu closes before the bubbling draft-clear handler.
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      // An open dialog owns Escape: preventing it here would keep the decision open.
      if (modalDialogOpen() || saveExplanationOpen()) return;
      event.preventDefault();
      onExpandedChange(false);
      triggerRef.current?.focus({ preventScroll: true });
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [expanded, embedded, onExpandedChange]);

  const close = (): void => {
    onExpandedChange(false);
    triggerRef.current?.focus({ preventScroll: true });
  };

  const focusReturn = (): void => {
    const target = embedded ? parentTriggerRef?.current : triggerRef.current;
    target?.focus({ preventScroll: true });
  };

  const startNewGame = (): void => {
    focusReturn();
    onExpandedChange(false);
    onNewGame();
  };

  const showTitle = (): void => {
    if (embedded) focusReturn();
    onShowTitle();
  };

  return (
    <>
      {!embedded && <button
        ref={triggerRef}
        type="button"
        className="game-panel__menu-trigger"
        aria-expanded={expanded}
        aria-controls={regionId}
        onClick={() => expanded ? close() : onExpandedChange(true)}
      >
        <svg className="game-panel__menu-icon" aria-hidden="true" focusable="false" width={MENU_ICON_SIZE} height={MENU_ICON_SIZE} viewBox="0 0 16 16">
          <path d="M2 3.5h12M2 8h12M2 12.5h12" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
        </svg>
        <span>メニュー</span>
        <svg className="game-panel__menu-chevron" aria-hidden="true" focusable="false" width={MENU_ICON_SIZE} height={MENU_ICON_SIZE} viewBox="0 0 16 16">
          <path d={expanded ? "M3 10.5 8 5.5l5 5" : "M3 5.5 8 10.5l5-5"} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>}
      <section id={regionId} className="game-panel__menu" aria-label="メニュー" hidden={!expanded}>
        {saveStatus}
        <div className="game-panel__options">
          <button type="button" aria-pressed={follow} onClick={onToggleFollow}>
            追尾: {follow ? "ON" : "OFF"}
          </button>
          <button
            type="button"
            onClick={onCycleSpeed}
            disabled={reducedMotion}
            aria-label={`アニメーション速度: ${speedLabel}（押すと切り替え）`}
            title={reducedMotion ? "視差効果を減らす設定のためアニメーションは省略されます" : undefined}
          >
            速度: {reducedMotion ? "省略" : speedLabel}
          </button>
          <button
            type="button"
            onClick={onCyclePresentation}
            disabled={reducedMotion}
            aria-label={`演出: ${presentationLabel}（押すと切り替え）`}
            title={reducedMotion ? "視差効果を減らす設定のためアニメーションは省略されます" : undefined}
            className="game-panel__option--wide"
          >
            演出: {presentationLabel}
          </button>
          <button type="button" onClick={startNewGame}>新規</button>
          <button type="button" onClick={showTitle}>タイトル</button>
        </div>
        {onOpenRules && <button type="button" className="rules-opener rules-opener--menu"
          onClick={(event) => onOpenRules(undefined, event.currentTarget)}>遊び方</button>}
        <GameLegend
          lines={lines}
          targetColor={targetColor}
          selectedGroupIds={selectedGroupIds}
          onToggleGroup={onToggleGroup}
          onSetOperator={onSetOperator}
          onShowAll={onShowAll}
        />
        <p className="game-panel__shortcut-hint">Space / Enter：サイコロを振る　S / Escape：演出をスキップ</p>
      </section>
    </>
  );
}
