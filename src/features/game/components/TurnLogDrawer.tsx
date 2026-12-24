import { useLayoutEffect, useRef } from "react";
import { modalDialogOpen } from "./GameMenu";

export interface TurnLogDrawerProps {
  expanded: boolean;
  embedded?: boolean;
  onExpandedChange: (expanded: boolean) => void;
  logRegionId: string;
  logOpenerRef: React.RefObject<HTMLElement | null>;
  /** 出目, 到着 and 抽選 of the shown turn. */
  summary: React.ReactNode;
  notice: React.ReactNode;
  routeSummary: React.ReactNode;
  candidates: React.ReactNode;
  effectTexts: readonly string[];
}

export const LOG_REVEAL_PADDING_PX = 8;

/** True when the element is connected, laid out and not CSS-hidden, so focusing it lands somewhere visible. */
function isVisible(element: HTMLElement | null): element is HTMLElement {
  if (!element?.isConnected || element.getClientRects().length === 0) return false;
  const style: CSSStyleDeclaration = getComputedStyle(element);
  return style.display !== "none" && style.visibility !== "hidden";
}

/** The box that scrolls the panel content: the desktop panel body, or the compact menu. */
export function panelScroller(element: Element): HTMLElement | null {
  return element.closest<HTMLElement>(".phone-menu__content, .game-panel__body");
}

function revealInPanel(element: HTMLElement): void {
  const scroller = panelScroller(element);
  if (!scroller) return;
  const scrollerRect = scroller.getBoundingClientRect();
  const elementRect = element.getBoundingClientRect();
  if (elementRect.top < scrollerRect.top || elementRect.bottom > scrollerRect.bottom) {
    scroller.scrollTop += elementRect.top - scrollerRect.top - LOG_REVEAL_PADDING_PX;
  }
}

/** Persistent turn transcript and text route view, hidden as one disclosure. */
export function TurnLogDrawer({
  expanded,
  embedded = false,
  onExpandedChange,
  logRegionId,
  logOpenerRef,
  summary,
  notice,
  routeSummary,
  candidates,
  effectTexts,
}: TurnLogDrawerProps): React.JSX.Element {
  const triggerRef = useRef<HTMLButtonElement>(null);

  useLayoutEffect(() => {
    if (!expanded || embedded) return;
    // Capture phase so the log closes before the bubbling draft-clear handler.
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      // A native modal owns Escape: preventing it here would keep the dialog open.
      if (modalDialogOpen()) return;
      event.preventDefault();
      const opener = logOpenerRef.current;
      onExpandedChange(false);
      logOpenerRef.current = null;
      const returnTarget = isVisible(opener) ? opener : triggerRef.current;
      if (!returnTarget) return;
      if (returnTarget === triggerRef.current) revealInPanel(returnTarget);
      returnTarget.focus({ preventScroll: true });
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [expanded, embedded, onExpandedChange, logOpenerRef]);

  const close = (): void => {
    logOpenerRef.current = null;
    onExpandedChange(false);
    triggerRef.current?.focus({ preventScroll: true });
  };

  const open = (): void => {
    logOpenerRef.current = triggerRef.current;
    onExpandedChange(true);
  };

  return (
    <>
      {!embedded && <button
        ref={triggerRef}
        type="button"
        className="game-panel__log-trigger"
        aria-expanded={expanded}
        aria-controls={logRegionId}
        onClick={() => expanded ? close() : open()}
      >ログ</button>}
      <section id={logRegionId} className="game-panel__log" aria-label="ターンのログ" tabIndex={-1} hidden={!expanded}>
        {summary}
        {candidates}
        {notice}
        {effectTexts.length > 0 && <section className="game-panel__effect-texts" aria-label="効果の説明">
          <h2>効果の説明</h2>
          <ul>{effectTexts.map((text, index) => <li key={`${index}:${text}`}>{text}</li>)}</ul>
        </section>}
        {routeSummary}
      </section>
    </>
  );
}
