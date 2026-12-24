import { type FocusEvent, type RefObject, useEffect, useRef, useState } from "react";
import type { RulesSectionId } from "../rulesGuide";

export interface SectionTop {
  readonly id: RulesSectionId;
  /** Distance from the scroll container's top edge, in CSS px. */
  readonly top: number;
}

/** A section is the current one once its heading has passed this share of the scroll container's height. */
const READING_LINE_RATIO = 0.25;
/** Fractional scroll offsets can leave the end of the content a pixel short. */
const END_TOLERANCE_PX = 2;

/** The section being read: the last one above the reading line, or the last of all at the end of the content. */
export function sectionInView(tops: readonly SectionTop[], readingLine: number, atEnd: boolean): RulesSectionId | undefined {
  if (atEnd) return tops.at(-1)?.id;
  return (tops.filter(({ top }) => top <= readingLine).at(-1) ?? tops[0])?.id;
}

function sectionElements(root: HTMLElement | null): readonly HTMLElement[] {
  return root ? [...root.querySelectorAll<HTMLElement>("section.rules-guide__section")] : [];
}

export interface CurrentSection {
  readonly currentId: RulesSectionId | undefined;
  /** For the element that holds the sections: focusing a heading makes its section the current one. */
  readonly onFocus: (event: FocusEvent) => void;
}

/**
 * Tracks which section of the guide is current while its host scrolls. `rootRef` must be a direct child of the
 * scroll container. A section reached by focus stays current until the player scrolls away from it: a short
 * section near the end cannot reach the top of the container.
 */
export function useCurrentSection(rootRef: RefObject<HTMLElement | null>, ids: readonly RulesSectionId[]): CurrentSection {
  const [currentId, setCurrentId] = useState<RulesSectionId | undefined>(ids[0]);
  const focusedAt = useRef<{ scrollTop: number | null } | null>(null);

  useEffect(() => {
    const scroller = rootRef.current?.parentElement;
    if (!scroller) return;
    const onScroll = (): void => {
      if (focusedAt.current) {
        focusedAt.current.scrollTop ??= scroller.scrollTop;
        if (focusedAt.current.scrollTop === scroller.scrollTop) return;
        focusedAt.current = null;
      }
      const origin = scroller.getBoundingClientRect().top;
      const tops = sectionElements(rootRef.current).flatMap((element, index) => {
        const id = ids[index];
        return id ? [{ id, top: element.getBoundingClientRect().top - origin }] : [];
      });
      const atEnd = scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - END_TOLERANCE_PX;
      setCurrentId(sectionInView(tops, scroller.clientHeight * READING_LINE_RATIO, atEnd));
    };
    scroller.addEventListener("scroll", onScroll, { passive: true });
    return () => scroller.removeEventListener("scroll", onScroll);
  }, [rootRef, ids]);

  const onFocus = (event: FocusEvent): void => {
    if (!(event.target instanceof HTMLHeadingElement)) return;
    const index = sectionElements(rootRef.current).findIndex((section) => section.contains(event.target));
    if (index < 0) return;
    focusedAt.current = { scrollTop: null };
    setCurrentId(ids[index]);
  };
  return { currentId, onFocus };
}
