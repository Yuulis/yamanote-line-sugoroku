import { describe, expect, it } from "vitest";
import type { LineBadgeModel } from "../../src/features/game/lineBadge";
import { drawCredits, drawGoals, drawResultCard, drawStops, placeLabels, ROUTE_IMAGE_CARD } from "../../src/features/map/routeImageCard";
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

describe("the labels of the start and the goal", () => {
  type Box = ReturnType<typeof placeLabels>[number];
  const AREA = { left: 400, top: 8, right: 1192, bottom: 667 };
  const CREDITS = { left: 456, top: 618, right: 1188, bottom: 663 };
  const meets = (one: Box, other: Box) => one.left < other.right && other.left < one.right && one.top < other.bottom && other.top < one.bottom;
  const marker = ({ x, y }: { x: number; y: number }): Box => ({ left: x - 11, top: y - 11, right: x + 11, bottom: y + 11 });

  it("puts a label right of its station while there is room", () => {
    expect(placeLabels([{ point: { x: 700, y: 300 }, width: 120 }], AREA, [CREDITS])).toEqual([{ left: 718, top: 285, right: 838, bottom: 315 }]);
  });

  it.each([
    ["as in the report, near the right edge", { x: 974, y: 272 }, { x: 1095, y: 258 }],
    ["neighbours side by side", { x: 700, y: 300 }, { x: 712, y: 304 }],
    ["one above the other", { x: 700, y: 300 }, { x: 702, y: 322 }],
    ["at the top right", { x: 1150, y: 40 }, { x: 1156, y: 52 }],
    ["next to the card", { x: 430, y: 300 }, { x: 440, y: 310 }],
    ["above the credits", { x: 1150, y: 575 }, { x: 1140, y: 579 }],
  ])("keeps two labels clear of each other, the markers and the edges: %s", (_, first, second) => {
    const [one, other] = placeLabels([{ point: first, width: 206 }, { point: second, width: 150 }], AREA, [CREDITS]) as [Box, Box];
    expect(meets(one, other)).toBe(false);
    for (const box of [one, other]) {
      for (const taken of [marker(first), marker(second), CREDITS]) expect(meets(box, taken)).toBe(false);
      expect([box.left >= AREA.left, box.top >= AREA.top, box.right <= AREA.right, box.bottom <= AREA.bottom]).toEqual([true, true, true, true]);
    }
  });

  it("writes both names, over both markers", () => {
    const context = makeDrawingContext(10);
    drawGoals(context, [{ point: { x: 974, y: 272 }, name: "クリア：府中" }, { point: { x: 1095, y: 258 }, name: "出発：新宿" }], CANVAS, CREDITS);
    expect(context.texts.map(({ text }) => text)).toEqual(["クリア：府中", "出発：新宿"]);
    expect(context.arc).toHaveBeenCalledTimes(4);
  });
});
