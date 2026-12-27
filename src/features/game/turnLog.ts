import type { DeepReadonly, ItemRideRecord } from "../../types/network";
import type { LastMove } from "./gameSession";
import { itemRideModifierWording } from "./hudPresentation";

/** What the log shows for 出目: the die of the raw roll, the die it became, and what the move did with it. */
export interface TurnLogRoll {
  /** Raw roll, then the second die or the applied face when a ticket or a delay changed it; empty without a die. */
  readonly faces: readonly number[];
  /** What changed the distance: ×2, 快速, 遅延, 寝過ごし, 振り直し or the signed adjustment. */
  readonly modifier: string | null;
  /** The distance when neither the dice nor the modifier tell it; empty otherwise. */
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

/** Distance an item set without showing it on a die. A square is a transfer stop, so 快速 and 寝過ごし count stations. */
function changedDistance(record: DeepReadonly<ItemRideRecord>): string {
  if (record.movementMode === "oversleep") return `${record.physicalHops}駅`;
  if (record.movementMode === "rapid") return `${record.hopBudget}駅`;
  return "";
}

export function turnLogRoll(move: LastMove | null): TurnLogRoll {
  if (!move) return NO_ROLL;
  if (move.itemRecord?.kind === "local") return { faces: [], modifier: null, note: "各停（サイコロなし）" };
  if (move.stopReason === "relocation" || move.roll === null) return { faces: [], modifier: null, note: "回送（サイコロなし）" };
  const record = move.itemRecord;
  if (record?.kind !== "item-ride") return { faces: [move.roll], modifier: null, note: "" };
  // A second die always shows, even when it repeats the first face.
  const faces = record.reroll === null && record.effectiveFace === record.rawRoll ? [record.rawRoll] : [record.rawRoll, record.effectiveFace];
  return {
    faces,
    modifier: record.movementMode === "oversleep" ? "寝過ごし" : itemRideModifierWording(record),
    note: changedDistance(record),
  };
}
