import { type CoverageCount, coveragePercentText } from "./coverage";
import type { ClearReceipt } from "./playerRecords";

/** One sentence for the clear screen: how this clear compares with the ones before it. */
export function clearRecordText({ turns, previousBest }: ClearReceipt): string {
  if (previousBest === null) return "はじめての記録です！";
  if (turns < previousBest) return `最短記録を更新！（これまで ${previousBest.toLocaleString("ja-JP")}ターン）`;
  if (turns === previousBest) return "最短記録とタイ！";
  return `最短記録は ${previousBest.toLocaleString("ja-JP")}ターンです。`;
}

/** Null when every segment of this clear had been ridden before. */
export function clearCoverageText({ newSegments }: ClearReceipt, coverage: CoverageCount): string | null {
  if (newSegments === 0) return null;
  return `はじめて乗った区間は${newSegments.toLocaleString("ja-JP")}、制覇率は${coveragePercentText(coverage)}です。`;
}
