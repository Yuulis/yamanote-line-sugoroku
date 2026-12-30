import { vi } from "vitest";
import type { RouteImageCardInput } from "../../../src/features/map/routeImageCard";

export interface DrawnText { readonly text: string; readonly x: number; readonly y: number }
export type DrawingContext = CanvasRenderingContext2D & { readonly texts: DrawnText[] };

/** A 2D context that records its texts. Every character is `characterWidth` pixels wide, whatever the font. */
export function makeDrawingContext(characterWidth = 0): DrawingContext {
  const texts: DrawnText[] = [];
  const noop = Object.fromEntries([
    "save", "restore", "beginPath", "closePath", "moveTo", "lineTo", "arcTo", "arc", "fill", "stroke", "clip", "fillRect", "drawImage",
  ].map((name) => [name, vi.fn()]));
  return {
    ...noop,
    texts,
    fillStyle: "", strokeStyle: "", font: "", textAlign: "left", textBaseline: "alphabetic",
    measureText: vi.fn((text: string) => ({ width: Array.from(text).length * characterWidth } as TextMetrics)),
    fillText: vi.fn((text: string, x: number, y: number) => { texts.push({ text, x, y }); }),
  } as unknown as DrawingContext;
}

export const CARD_INPUT: RouteImageCardInput = {
  title: "山手線すごろく",
  editionName: "試験版",
  summary: { turns: 12, moves: 34, transfers: 5 },
  collection: {
    visitedStations: 21, totalStations: 1586, riddenLines: 2, totalLines: 134,
    stationsText: "訪れた駅 21/1,586", linesText: "乗った路線 2/134",
  },
  targetLine: { groupId: "loop", name: "山手線", code: "JY", color: "#9acd32", textColor: "#000000" },
  riddenLines: [
    { groupId: "loop", name: "山手線", code: "JY", color: "#9acd32", textColor: "#000000" },
    { groupId: "probe", name: "試験線", code: null, color: "#e600ff", textColor: "#ffffff" },
  ],
  headline: null,
  outcome: "クリア！",
  mark: { label: "全30区間", value: "踏破" },
  goalName: "新橋",
  finishName: null,
  siteLabel: "example.test",
};
