/** A count of completed sections worth a notice, below the full count that ends or nearly ends the game. */
export interface ProgressMilestone {
  readonly count: number;
  readonly text: string;
}

export interface ProgressCrossing {
  readonly turn: number;
  readonly threshold: number;
}

export interface MilestoneFlash {
  readonly key: string;
  readonly threshold: number;
}

/** The Yamanote Line's full count; reaching it has its own notice, because the player still has to return. */
export const LOOP_FULL_COUNT = 30;

export const LOOP_MILESTONES: readonly ProgressMilestone[] = [
  { count: 10, text: "10区間突破！" },
  { count: 20, text: "20区間突破！あと10区間" },
  { count: 25, text: "あと5区間！" },
  { count: 29, text: "あと1区間！" },
];

export const PROGRESS_THRESHOLDS: readonly number[] = [...LOOP_MILESTONES.map(({ count }) => count), LOOP_FULL_COUNT];

const COVERAGE_SHARES = [
  { share: 1 / 4, label: "4分の1" },
  { share: 1 / 2, label: "半分" },
  { share: 3 / 4, label: "4分の3" },
] as const;
const COVERAGE_COUNTDOWN = [10, 5, 1] as const;

/** Goals range from 19 to 176 sections: shares of the whole first, then a countdown they never overlap. */
export function coverageMilestones(required: number): readonly ProgressMilestone[] {
  const shares = COVERAGE_SHARES.map(({ share, label }) => {
    const count = Math.ceil(required * share);
    return { count, remaining: required - count, text: `${label}を踏破！あと${required - count}区間` };
  }).filter(({ remaining }) => remaining > COVERAGE_COUNTDOWN[0]);
  const countdown = COVERAGE_COUNTDOWN.map((remaining) => ({ count: required - remaining, text: `あと${remaining}区間！` }));
  return [...shares, ...countdown].filter(({ count }) => count > 0).map(({ count, text }) => ({ count, text }));
}

/** The highest threshold each turn newly reached. `thresholds` ascend. */
export function deriveProgressCrossings(
  records: readonly Readonly<{ turn: number; traversedSegmentIds: readonly string[] }>[],
  requiredSegmentIds: readonly string[],
  thresholds: readonly number[] = PROGRESS_THRESHOLDS,
): readonly ProgressCrossing[] {
  const required = new Set(requiredSegmentIds);
  const completed = new Set<string>();
  const crossings = new Map<number, number>();
  let thresholdIndex = 0;

  for (const record of records) {
    let highestCrossed: number | null = null;
    for (const segmentId of record.traversedSegmentIds) {
      if (!required.has(segmentId) || completed.has(segmentId)) continue;
      completed.add(segmentId);
      while (thresholdIndex < thresholds.length && completed.size >= thresholds[thresholdIndex]!) {
        highestCrossed = thresholds[thresholdIndex]!;
        thresholdIndex += 1;
      }
    }
    if (highestCrossed === null) continue;
    const previous = crossings.get(record.turn);
    if (previous === undefined || highestCrossed > previous) crossings.set(record.turn, highestCrossed);
  }

  return [...crossings].map(([turn, threshold]) => ({ turn, threshold }));
}
