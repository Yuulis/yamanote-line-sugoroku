// @vitest-environment jsdom
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ItemIcon } from "../../src/features/game/components/ItemIcon";
import { BENEFICIAL_ITEM_KINDS, HARMFUL_ITEM_KINDS, type ItemKind } from "../../src/types/network";

const ITEM_KINDS: readonly ItemKind[] = [...BENEFICIAL_ITEM_KINDS, ...HARMFUL_ITEM_KINDS];

describe("ItemIcon", () => {
  it("renders one decorative, self-contained SVG for every item kind", () => {
    for (const kind of ITEM_KINDS) {
      const markup: string = renderToStaticMarkup(createElement(ItemIcon, { kind }));
      const document: Document = new DOMParser().parseFromString(markup, "image/svg+xml");
      const svg: SVGSVGElement | null = document.querySelector("svg");

      expect(document.querySelectorAll("svg"), kind).toHaveLength(1);
      expect(svg?.getAttribute("aria-hidden"), kind).toBe("true");
      expect(svg?.getAttribute("focusable"), kind).toBe("false");
      // Digits are drawn as strokes, so an icon never adds characters to a toast, chip or slot.
      expect(svg?.textContent, kind).toBe("");
      expect(document.querySelector("[id], title, use, image, [href], [xlink\\:href]"), kind).toBeNull();
      expect(svg?.querySelectorAll("text"), kind).toHaveLength(0);
      expect(svg?.querySelectorAll("path, circle, rect").length, kind).toBeGreaterThan(0);
    }
  });

  it("uses the requested dimensions and its own fixed colours", () => {
    const markup: string = renderToStaticMarkup(createElement(ItemIcon, { kind: "delay", size: 32 }));

    expect(markup).toContain('width="32"');
    expect(markup).toContain('height="32"');
    // The icon always sits on a light surface, so text colour (white on a harmful card) must not reach it.
    expect(markup).not.toContain("currentColor");
    expect(markup).not.toContain("style=");
    expect(markup).not.toContain("var(");
  });

  it("draws every item differently", () => {
    const markups: string[] = ITEM_KINDS.map((kind) => renderToStaticMarkup(createElement(ItemIcon, { kind })));

    expect(new Set(markups).size).toBe(ITEM_KINDS.length);
  });
});
