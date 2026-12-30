import { useLayoutEffect, type RefObject } from "react";

/** The notices floating above the compact panel (effects, save warning, chosen item, previous turn), as one box. */
export const HUD_FLOATS_SELECTOR = ".hud-floats";
/** Sent on `window` when that box changes; everything that is placed around it measures again. */
export const HUD_FLOATS_LAYOUT_EVENT = "hud-floats-layout";

/** The box is laid out by CSS alone; this only reports its size changes, including to and from empty. */
export function useHudFloatsLayoutEvent(panelRef: RefObject<HTMLElement | null>): void {
  useLayoutEffect(() => {
    const floats = panelRef.current?.querySelector(HUD_FLOATS_SELECTOR);
    if (!floats || typeof ResizeObserver !== "function") return;
    const observer = new ResizeObserver(() => window.dispatchEvent(new Event(HUD_FLOATS_LAYOUT_EVENT)));
    observer.observe(floats);
    return () => observer.disconnect();
  }, [panelRef]);
}

/** Marks what covers the top of the map for a whole game; staged cards and hints keep clear of it. */
export const MAP_TOP_COVER_SELECTOR = "[data-map-top-cover]";
