import { progressSegments } from "../hudPresentation";
import { LOOP_GOAL_COPY } from "../goalCopy";
import { LOOP_FULL_COUNT, type MilestoneFlash } from "../progressMilestones";

const PERCENT = 100;

export interface TargetProgressBarProps {
  completed: number;
  required: number;
  label?: string;
  milestoneFlash?: MilestoneFlash | null;
}

/** ARIA values use the same clamped counts as the drawn segments, so the two never disagree. */
export function TargetProgressBar({ completed, required, label = LOOP_GOAL_COPY.progressLabel, milestoneFlash = null }: TargetProgressBarProps): React.JSX.Element {
  const segments = progressSegments(completed, required);
  const safeRequired: number = segments.length;
  const safeCompleted: number = segments.filter((segment) => segment.completed).length;
  return (
    <div
      className="target-progress"
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={safeRequired}
      aria-valuenow={safeCompleted}
      aria-valuetext={`${safeCompleted}/${safeRequired}`}
    >
      <div className="target-progress__segments" aria-hidden="true">
        {/* More sections than the loop has would be too thin to tell apart: one bar shows the share instead. */}
        {safeRequired > LOOP_FULL_COUNT ? (
          <span className="target-progress__track">
            <span className="target-progress__fill" style={{ width: `${(safeCompleted / safeRequired) * PERCENT}%` }} />
          </span>
        ) : segments.map((segment) => (
          <span
            className={`target-progress__segment${segment.completed ? " target-progress__segment--completed" : ""}`}
            key={segment.index}
          />
        ))}
      </div>
      {milestoneFlash && <span key={milestoneFlash.key} className="target-progress__flash" aria-hidden="true" />}
    </div>
  );
}
