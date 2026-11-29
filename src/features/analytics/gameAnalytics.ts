import type { GameSettings } from "../game/gameSettings";

export const TURN_PROGRESS_THRESHOLDS = [10, 25, 50, 100, 150] as const;
export const SEGMENT_PROGRESS_THRESHOLDS = [10, 20, 25, 29] as const;

type TurnProgressMilestone = `turn_${(typeof TURN_PROGRESS_THRESHOLDS)[number]}`;
type SegmentProgressMilestone = `segments_${(typeof SEGMENT_PROGRESS_THRESHOLDS)[number]}`;

export type ProgressMilestone = TurnProgressMilestone | SegmentProgressMilestone;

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

export function countCompletedSegments(
  completed: readonly string[],
  required: ReadonlySet<string>,
): number {
  return new Set(completed.filter((segmentId) => required.has(segmentId))).size;
}

type SegmentsBucket = "0" | `${(typeof SEGMENT_PROGRESS_THRESHOLDS)[number]}`;

export function segmentsBucket(count: number): SegmentsBucket {
  const threshold = [...SEGMENT_PROGRESS_THRESHOLDS].reverse().find((value) => count >= value);
  return threshold === undefined ? "0" : String(threshold) as SegmentsBucket;
}

export function progressMilestonesBetween(
  previous: { turn: number; segments: number },
  next: { turn: number; segments: number },
): readonly ProgressMilestone[] {
  const turnMilestones = TURN_PROGRESS_THRESHOLDS
    .filter((threshold) => previous.turn < threshold && threshold <= next.turn)
    .map((threshold) => `turn_${threshold}` as TurnProgressMilestone);
  const segmentMilestones = SEGMENT_PROGRESS_THRESHOLDS
    .filter((threshold) => previous.segments < threshold && threshold <= next.segments)
    .map((threshold) => `segments_${threshold}` as SegmentProgressMilestone);

  return [...turnMilestones, ...segmentMilestones];
}
