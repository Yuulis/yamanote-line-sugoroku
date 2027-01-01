import type { GameSettings } from "../game/gameSettings";
import type { GameSummary } from "../game/gameSummary";

export const TURN_PROGRESS_THRESHOLDS = [10, 25, 50, 100, 150] as const;
export const SEGMENT_PROGRESS_THRESHOLDS = [10, 20, 25, 29] as const;
/** Percent of an operator goal's sections; its sections differ too much in number for fixed counts. */
export const COVERAGE_PROGRESS_THRESHOLDS = [25, 50, 75] as const;

type TurnProgressMilestone = `turn_${(typeof TURN_PROGRESS_THRESHOLDS)[number]}`;
type SegmentProgressMilestone = `segments_${(typeof SEGMENT_PROGRESS_THRESHOLDS)[number]}`;
type CoverageProgressMilestone = `coverage_${(typeof COVERAGE_PROGRESS_THRESHOLDS)[number]}`;

export type ProgressMilestone = TurnProgressMilestone | SegmentProgressMilestone | CoverageProgressMilestone;

/** How far a game is. `segments` counts for the loop, `coverage` (percent) for an operator goal. */
export interface ProgressPoint {
  readonly turn: number;
  readonly segments: number;
  readonly coverage: number;
}

export function settingsParams(settings: GameSettings): {
  speed: string;
  follow: "on" | "off";
  presentation: string;
} {
  return {
    speed: settings.speedId,
    follow: settings.follow ? "on" : "off",
    presentation: settings.presentationLevel,
  };
}

/** The goal in play, once an edition has more than one. */
export function goalParams(goalId: string | undefined): { goal?: string } {
  return goalId === undefined ? {} : { goal: goalId };
}

const TURN_RANGE_SIZE = 10;
const MOVE_RANGE_SIZE = 50;
const TRANSFER_RANGE_SIZE = 10;

/** `0040-0049` for 47 in tens: GA4 sorts dimension values as text, so both ends are zero-padded. */
export function countRange(count: number, size: number): string {
  const start = Math.floor(count / size) * size;
  return [start, start + size - 1].map((value) => String(value).padStart(4, "0")).join("-");
}

/** The counts feed GA4 custom metrics (averages); the ranges feed custom dimensions (distributions). */
export function clearParams({ turns, moves, transfers }: GameSummary): Record<string, string | number> {
  return {
    turns,
    moves,
    transfers,
    turns_range: countRange(turns, TURN_RANGE_SIZE),
    moves_range: countRange(moves, MOVE_RANGE_SIZE),
    transfers_range: countRange(transfers, TRANSFER_RANGE_SIZE),
  };
}

type SegmentsBucket = "0" | `${(typeof SEGMENT_PROGRESS_THRESHOLDS)[number]}`;

export function segmentsBucket(count: number): SegmentsBucket {
  const threshold = [...SEGMENT_PROGRESS_THRESHOLDS].reverse().find((value) => count >= value);
  return threshold === undefined ? "0" : String(threshold) as SegmentsBucket;
}

export function progressMilestonesBetween(
  previous: ProgressPoint,
  next: ProgressPoint,
): readonly ProgressMilestone[] {
  const turnMilestones = TURN_PROGRESS_THRESHOLDS
    .filter((threshold) => previous.turn < threshold && threshold <= next.turn)
    .map((threshold) => `turn_${threshold}` as TurnProgressMilestone);
  const segmentMilestones = SEGMENT_PROGRESS_THRESHOLDS
    .filter((threshold) => previous.segments < threshold && threshold <= next.segments)
    .map((threshold) => `segments_${threshold}` as SegmentProgressMilestone);
  const coverageMilestones = COVERAGE_PROGRESS_THRESHOLDS
    .filter((threshold) => previous.coverage < threshold && threshold <= next.coverage)
    .map((threshold) => `coverage_${threshold}` as CoverageProgressMilestone);

  return [...turnMilestones, ...segmentMilestones, ...coverageMilestones];
}
