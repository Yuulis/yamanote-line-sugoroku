import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { linePlateTextColor, splitLineName, stationNameLayout, textWidthUnits } from "../../src/features/game/hudText";
import { contrastRatio } from "../../src/features/game/uiContrast";

describe("HUD text", () => {
  it("counts full-width characters as one unit and ASCII as less", () => {
    expect(textWidthUnits("武蔵小杉")).toBe(4);
    expect(textWidthUnits("第1・第2")).toBeCloseTo(3 + 2 * 0.62);
  });

  it("keeps ordinary names on one line and balances long joined names", () => {
    expect(stationNameLayout("南町田グランベリーパーク").lines).toEqual(["南町田グランベリーパーク"]);
    expect(stationNameLayout("武蔵溝ノ口・溝の口").lines).toEqual(["武蔵溝ノ口・溝の口"]);
    expect(stationNameLayout("御徒町・上野広小路・仲御徒町・上野御徒町")).toEqual({
      lines: ["御徒町・上野広小路・", "仲御徒町・上野御徒町"], units: 10,
    });
    expect(stationNameLayout("京王多摩センター・小田急多摩センター").lines).toEqual(["京王多摩センター・", "小田急多摩センター"]);
  });

  it("moves a trailing parenthesis to the strip's second row", () => {
    expect(splitLineName("湘南新宿ライン 快速 (高崎線・東海道線系統)")).toEqual({ name: "湘南新宿ライン 快速", detail: "高崎線・東海道線系統" });
    expect(splitLineName("東武小泉線 普通（館林-西小泉）")).toEqual({ name: "東武小泉線 普通", detail: "館林-西小泉" });
    expect(splitLineName("山手線")).toEqual({ name: "山手線", detail: null });
  });

  it("keeps every published line code readable on its white plate", () => {
    const manifest = JSON.parse(readFileSync("public/data/manifest.json", "utf8")) as { uiPresentation: { lineGroups: { color: string }[] } };
    expect(manifest.uiPresentation.lineGroups.length).toBeGreaterThan(100);
    for (const { color } of manifest.uiPresentation.lineGroups) expect(contrastRatio(linePlateTextColor(color), "#ffffff")).toBeGreaterThanOrEqual(4.5);
    expect(linePlateTextColor("#80c241")).toBe("#263238");
    expect(linePlateTextColor(null)).toBe("#263238");
  });
});
