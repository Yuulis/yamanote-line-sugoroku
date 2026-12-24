import { describe, expect, it } from "vitest";
import { sectionInView } from "../../src/features/game/components/useCurrentSection";

const tops = [{ id: "goal", top: -300 }, { id: "lottery", top: 80 }, { id: "items", top: 600 }] as const;

describe("sectionInView", () => {
  it("takes the last section above the reading line", () => {
    expect(sectionInView(tops, 200, false)).toBe("lottery");
    expect(sectionInView(tops, 80, false)).toBe("lottery");
    expect(sectionInView(tops, 79, false)).toBe("goal");
  });

  it("takes the first section while every heading is below the line", () => {
    expect(sectionInView([{ id: "goal", top: 300 }, { id: "lottery", top: 700 }], 200, false)).toBe("goal");
  });

  it("takes the last section at the end of the content", () => {
    expect(sectionInView(tops, 200, true)).toBe("items");
  });

  it("has no section without content", () => {
    expect(sectionInView([], 200, false)).toBeUndefined();
    expect(sectionInView([], 200, true)).toBeUndefined();
  });
});
