import { useId, useLayoutEffect, useRef, type ReactNode, type RefObject } from "react";
import { ANIMATION_SPEEDS, type AnimationSpeedId } from "../gameConfig";
import { PRESENTATION_LEVELS, type PresentationLevel } from "../gameSettings";
import type { OpenRules } from "../rulesGuide";
import { ChevronIcon } from "./ChevronIcon";
import { GameLegend, type LegendLine } from "./GameLegend";

const REDUCED_MOTION_NOTE = "端末の「視差効果を減らす」設定により、アニメーションを省略しています。";

export interface GameMenuProps {
  /** Owned by `GamePanel`, which keeps the menu and the turn log mutually exclusive. */
  expanded: boolean;
  embedded?: boolean;
  parentTriggerRef?: RefObject<HTMLElement | null>;
  onExpandedChange: (expanded: boolean) => void;
  follow: boolean;
  reducedMotion: boolean;
  speedId: AnimationSpeedId;
  presentationLevel: PresentationLevel;
  lines: readonly LegendLine[];
  targetColor: string | undefined;
  /** The target line's group, which cannot be hidden. */
  lockedGroupId?: string;
  selectedGroupIds: ReadonlySet<string> | null;
  onToggleFollow: () => void;
  onSelectSpeed: (speedId: AnimationSpeedId) => void;
  onSelectPresentation: (level: PresentationLevel) => void;
  onNewGame: () => void;
  onShowTitle: () => void;
  onToggleGroup: (groupId: string, checked: boolean) => void;
  onSetOperator: (operatorId: string, checked: boolean) => void;
  onShowAll: () => void;
  saveStatus?: ReactNode;
  /** The game is not being saved: the state moves from the end of the menu to its start. */
  saveStatusFirst?: boolean;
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

const MENU_LINK_ICONS = {
  rules: "M8 4C6.4 2.8 4.4 2.6 2 2.8v9.6c2.4-.2 4.4 0 6 1.2 1.6-1.2 3.6-1.4 6-1.2V2.8C11.6 2.6 9.6 2.8 8 4Zm0 0v9.6",
  title: "M2 3.5h12v3a1.5 1.5 0 0 0 0 3v3H2v-3a1.5 1.5 0 0 0 0-3zM10 4v8",
  newGame: "M13 8a5 5 0 1 1-1.5-3.5M13 2v3h-3",
} as const;

function MenuLink({ icon, label, onClick }: {
  icon: keyof typeof MENU_LINK_ICONS; label: string; onClick: (event: React.MouseEvent<HTMLButtonElement>) => void;
}): React.JSX.Element {
  return (
    <button type="button" className="menu-row" onClick={onClick}>
      <svg className="menu-row__icon" width="18" height="18" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
        <path d={MENU_LINK_ICONS[icon]} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      <span className="menu-row__label">{label}</span>
      <ChevronIcon kind="link" />
    </button>
  );
}

/** One of a few fixed values, all visible. Native radios keep the arrow keys and the group semantics. */
function SegmentedSetting<Id extends string>({ label, options, value, disabled, onSelect }: {
  label: string; options: readonly { readonly id: Id; readonly label: string }[]; value: Id; disabled: boolean; onSelect: (id: Id) => void;
}): React.JSX.Element {
  const name = useId();
  return (
    <fieldset className="menu-setting" disabled={disabled}>
      <legend className="menu-row__label">{label}</legend>
      <div className="segmented">
        {options.map((option) => (
          <label className="segmented__option" key={option.id}>
            <input type="radio" name={name} checked={option.id === value} onChange={() => onSelect(option.id)} />
            <span>{option.label}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/** Persistent game controls and the grouped line legend, hidden as one disclosure. */
export function GameMenu({
  expanded,
  embedded = false,
  parentTriggerRef,
  onExpandedChange,
  follow,
  reducedMotion,
  speedId,
  presentationLevel,
  lines,
  targetColor,
  lockedGroupId,
  selectedGroupIds,
  onToggleFollow,
  onSelectSpeed,
  onSelectPresentation,
  onNewGame,
  onShowTitle,
  onToggleGroup,
  onSetOperator,
  onShowAll,
  saveStatus,
  saveStatusFirst = false,
  onOpenRules,
}: GameMenuProps): React.JSX.Element {
  const triggerRef = useRef<HTMLButtonElement>(null);
  const regionId = useId();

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
      >メニュー</button>}
      <section id={regionId} className="game-panel__menu" aria-label="メニュー" hidden={!expanded}>
        {saveStatusFirst && saveStatus}
        <div className="game-panel__options">
          <button type="button" role="switch" className="menu-row" aria-checked={follow} onClick={onToggleFollow}>
            <span className="menu-row__label">現在地を追う</span><span className="menu-switch" aria-hidden="true" />
          </button>
          <SegmentedSetting label="駒の速さ" options={ANIMATION_SPEEDS} value={speedId} disabled={reducedMotion} onSelect={onSelectSpeed} />
          <SegmentedSetting label="演出" options={PRESENTATION_LEVELS} value={presentationLevel} disabled={reducedMotion} onSelect={onSelectPresentation} />
          {reducedMotion && <p className="game-panel__menu-note">{REDUCED_MOTION_NOTE}</p>}
        </div>
        <GameLegend
          lines={lines}
          targetColor={targetColor}
          lockedGroupId={lockedGroupId}
          selectedGroupIds={selectedGroupIds}
          onToggleGroup={onToggleGroup}
          onSetOperator={onSetOperator}
          onShowAll={onShowAll}
        />
        <div className="game-panel__links">
          {onOpenRules && <MenuLink icon="rules" label="遊び方" onClick={(event) => onOpenRules(undefined, event.currentTarget)} />}
          <MenuLink icon="title" label="タイトルに戻る" onClick={showTitle} />
          <MenuLink icon="newGame" label="新しく始める" onClick={startNewGame} />
        </div>
        {!saveStatusFirst && saveStatus}
        <p className="game-panel__shortcut-hint">Space / Enter：サイコロを振る　S / Escape：演出をスキップ</p>
      </section>
    </>
  );
}
