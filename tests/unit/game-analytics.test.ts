import { describe, expect, it } from "vitest";
import {
  countCompletedSegments,
  progressMilestonesBetween,
  segmentsBucket,
  settingsParams,
} from "../../src/features/analytics/gameAnalytics";

describe("game analytics helpers", () => {
  it("counts only unique completed target segments", () => {
    const required = new Set(["target-a", "target-b"]);

    expect(countCompletedSegments(["target-a", "target-a", "other"], required)).toBe(1);
  });

  it("returns the largest segment bucket at each boundary", () => {
    expect(segmentsBucket(9)).toBe("0");
    expect(segmentsBucket(10)).toBe("10");
    expect(segmentsBucket(28)).toBe("25");
    expect(segmentsBucket(29)).toBe("29");
    expect(segmentsBucket(30)).toBe("29");
  });

  it("returns every crossed turn and segment threshold in one step", () => {
    expect(progressMilestonesBetween(
      { turn: 9, segments: 9 },
      { turn: 26, segments: 29 },
    )).toEqual([
      "turn_10",
      "turn_25",
      "segments_10",
      "segments_20",
      "segments_25",
      "segments_29",
    ]);
    expect(progressMilestonesBetween(
      { turn: 25, segments: 20 },
      { turn: 25, segments: 20 },
    )).toEqual([]);
    expect(progressMilestonesBetween(
      { turn: 26, segments: 21 },
      { turn: 9, segments: 9 },
    )).toEqual([]);
  });

  it("maps the follow setting to the whitelisted on/off values", () => {
    expect(settingsParams({ speedId: "fast", follow: true, presentationLevel: "important" })).toEqual({
      speed: "fast",
      follow: "on",
      presentation: "important",
    });
    expect(settingsParams({ speedId: "slow", follow: false, presentationLevel: "none" })).toEqual({
      speed: "slow",
      follow: "off",
      presentation: "none",
    });
  });
});
