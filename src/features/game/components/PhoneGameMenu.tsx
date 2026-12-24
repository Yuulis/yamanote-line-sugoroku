import { useId, useLayoutEffect, type ReactNode, type RefObject } from "react";
import { flushSync } from "react-dom";
import { modalDialogOpen, saveExplanationOpen } from "./GameMenu";

export type PhoneMenuSection = "log" | "settings";

export interface PhoneGameMenuProps {
  expanded: boolean; section: PhoneMenuSection;
  /** Turn and collection numbers, which the compact panel leaves out. */
  numbers: ReactNode;
  openerRef: RefObject<HTMLElement | null>; triggerRef: RefObject<HTMLButtonElement | null>;
  onExpandedChange: (expanded: boolean) => void;
  onSectionChange: (section: PhoneMenuSection) => void;
  log: ReactNode; settings: ReactNode;
}

function isVisible(element: HTMLElement | null): element is HTMLElement {
  if (!element?.isConnected || element.getClientRects().length === 0) return false;
  const style = getComputedStyle(element);
  return style.display !== "none" && style.visibility !== "hidden";
}

export function PhoneGameMenu({ expanded, section, numbers, openerRef, triggerRef, onExpandedChange,
  onSectionChange, log, settings }: PhoneGameMenuProps): React.JSX.Element {
  const regionId = useId();
  useLayoutEffect(() => {
    if (!expanded) return;
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== "Escape" || event.defaultPrevented || modalDialogOpen() || saveExplanationOpen()) return;
      event.preventDefault();
      const opener = openerRef.current;
      openerRef.current = null;
      // The menu covers the pill that may have opened it: close first, so that opener can take focus again.
      flushSync(() => onExpandedChange(false));
      (isVisible(opener) ? opener : triggerRef.current)?.focus({ preventScroll: true });
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [expanded, onExpandedChange, openerRef, triggerRef]);
  const changeSection = (nextSection: PhoneMenuSection): void => {
    if (nextSection === "settings") openerRef.current = null;
    onSectionChange(nextSection);
  };
  return (
    <div className="phone-menu">
      <button ref={triggerRef} type="button" className="phone-menu__trigger" aria-label="メニュー" aria-expanded={expanded} aria-controls={regionId}
        onClick={() => { if (expanded) openerRef.current = null; onExpandedChange(!expanded); }}>
        <svg aria-hidden="true" focusable="false" viewBox="0 0 24 24">
          <path d={expanded ? "M6 6l12 12M18 6 6 18" : "M4 7h16M4 12h16M4 17h16"} fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
        </svg>
      </button>
      <div id={regionId} className="phone-menu__content" hidden={!expanded}>
        <div className="phone-menu__summary">{numbers}</div>
        <div className="phone-menu__sections">
          <button type="button" className="phone-menu__section-button" aria-pressed={section === "log"} onClick={() => changeSection("log")}>ログ</button>
          <button type="button" className="phone-menu__section-button" aria-pressed={section === "settings"} onClick={() => changeSection("settings")}>設定</button>
        </div>
        <div className="phone-menu__section" hidden={section !== "log"}>{log}</div>
        <div className="phone-menu__section" hidden={section !== "settings"}>{settings}</div>
      </div>
    </div>
  );
}
