import { describe, expect, it } from "vitest";
import type { LineBadgeModel } from "../../src/features/game/lineBadge";
import { drawCredits, drawResultCard, drawStops, ROUTE_IMAGE_CARD } from "../../src/features/map/routeImageCard";
import { CARD_INPUT, makeDrawingContext } from "./helpers/routeImage";

const CANVAS = { width: 1200, height: 675 } as const;

function lines(count: number): LineBadgeModel[] {
  return Array.from({ length: count }, (_, index) => ({
    groupId: `group-${index}`, name: `路線${index}`, code: `L${index}`, color: "#123456", textColor: "#ffffff",
  }));
}

function badgeTexts(count: number): string[] {
  const context = makeDrawingContext();
  drawResultCard(context, { ...CARD_INPUT, riddenLines: lines(count) }, null);
  return context.texts.map(({ text }) => text).filter((text) => /^(L\d+|\+\d+)$/.test(text));
}

describe("drawResultCard", () => {
  it("shows the wordmark in place of the written title when it is loaded", () => {
    const context = makeDrawingContext();
    const logo = {} as CanvasImageSource;
    drawResultCard(context, CARD_INPUT, logo);
    expect(context.drawImage).toHaveBeenCalledOnce();
    expect(context.texts.map(({ text }) => text)).not.toContain(CARD_INPUT.title);
  });

  it("writes the start of the name for a line without a mark", () => {
    const context = makeDrawingContext();
    drawResultCard(context, CARD_INPUT, null);
    expect(context.texts.map(({ text }) => text)).toContain("試験");
  });

  it.each([[0], [1], [36]])("shows every line mark for %i lines", (count) => {
    expect(badgeTexts(count)).toEqual(lines(count).map(({ code }) => code));
  });

  it("replaces the marks that do not fit by their count", () => {
    const texts = badgeTexts(40);
    expect(texts).toHaveLength(36);
    expect(texts.at(-2)).toBe("L34");
    expect(texts.at(-1)).toBe("+5");
  });

  it("keeps every text inside the card", () => {
    const context = makeDrawingContext();
    drawResultCard(context, { ...CARD_INPUT, riddenLines: lines(40) }, null);
    for (const { text, x, y } of context.texts) {
      expect(x, text).toBeGreaterThan(ROUTE_IMAGE_CARD.left);
      expect(x, text).toBeLessThan(ROUTE_IMAGE_CARD.left + ROUTE_IMAGE_CARD.width);
      expect(y, text).toBeGreaterThan(ROUTE_IMAGE_CARD.top);
      expect(y, text).toBeLessThan(ROUTE_IMAGE_CARD.top + ROUTE_IMAGE_CARD.height);
    }
  });
});

describe("drawCredits", () => {
  it("wraps long credits without losing a character, right of the card and inside the picture", () => {
    const context = makeDrawingContext(10);
    const credits = ["短い出典", "長".repeat(200)];
    drawCredits(context, credits, CANVAS);
    expect(context.texts.map(({ text }) => text).join("")).toBe(credits.join(""));
    expect(context.texts.length).toBeGreaterThan(credits.length);
    for (const { text, x, y } of context.texts) {
      expect(x).toBeGreaterThan(ROUTE_IMAGE_CARD.left + ROUTE_IMAGE_CARD.width);
      expect(x + text.length * 10).toBeLessThan(CANVAS.width);
      expect(y).toBeLessThan(CANVAS.height);
    }
  });
});

describe("drawStops", () => {
  it("draws one mark per station", () => {
    const context = makeDrawingContext();
    drawStops(context, [{ x: 500, y: 100 }, { x: 600, y: 200 }]);
    expect(context.arc).toHaveBeenCalledTimes(2);
  });
});
