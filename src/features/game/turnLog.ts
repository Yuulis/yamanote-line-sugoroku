import type { LastMove } from "./gameSession";
import { itemRideModifierWording } from "./hudPresentation";

/** What the log shows for 出目: the die of the raw roll, the die it became, and what the move did with it. */
export interface TurnLogRoll {
  /** Raw roll, then the applied face when a ticket or a delay changed it; empty when no die was rolled. */
  readonly faces: readonly number[];
  /** ×2, 快速, 遅延 or the signed adjustment. */
  readonly modifier: string | null;
  readonly note: string;
}

/** Structured counterpart of `arrivalLogText`. */
export interface TurnLogArrival {
  readonly stationName: string;
  readonly completed: number;
  readonly required: number;
  readonly goal: boolean;
}

const NO_ROLL: TurnLogRoll = { faces: [], modifier: null, note: "—" };

function unusedNote(unusedPips: number): string {
  return unusedPips > 0 ? `（残り${unusedPips}は使わず）` : "";
}

export function turnLogRoll(move: LastMove | null): TurnLogRoll {
  if (!move) return NO_ROLL;
  if (move.stopReason === "relocation" || move.roll === null) return { faces: [], modifier: null, note: "回送（サイコロなし）" };
  const record = move.itemRecord;
  if (record?.kind !== "item-ride") return { faces: [move.roll], modifier: null, note: unusedNote(move.unusedPips) };
  const faces = record.effectiveFace === record.rawRoll ? [record.rawRoll] : [record.rawRoll, record.effectiveFace];
  const moved = `${record.physicalHops}駅進む`;
  return {
    faces,
    modifier: itemRideModifierWording(record),
    note: record.movementMode === "oversleep" ? `寝過ごして${moved}` : `${moved}${unusedNote(record.unusedPips)}`,
  };
}
