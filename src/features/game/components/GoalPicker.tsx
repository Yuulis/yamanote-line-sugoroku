import { useId } from "react";
import type { GoalDefinition, GoalId } from "../../editions/types";
import { ChevronIcon } from "./ChevronIcon";

interface GoalPickerProps {
  goals: readonly GoalDefinition[];
  value: GoalId;
  onChange: (id: GoalId) => void;
  disabled?: boolean;
}

/** The ticket's destination: which goal to play for, with a rough length. Omitted while there is only one. */
export function GoalPicker({ goals, value, onChange, disabled = false }: GoalPickerProps): React.JSX.Element | null {
  const id = useId();
  const chosen = goals.find((goal) => goal.id === value);
  if (goals.length < 2) return null;
  return (
    <div className="goal-picker">
      <label htmlFor={id}>目標</label>
      <span className="goal-picker__field">
        <select id={id} value={value} disabled={disabled} onChange={(event) => onChange(event.currentTarget.value)}>
          {goals.map((goal) => (
            <option key={goal.id} value={goal.id}>{`${goal.label}（約${goal.typicalTurns}ターン）`}</option>
          ))}
        </select>
        {/* The closed field on small tickets has room for the name only; the open list has both. */}
        <span className="goal-picker__value" aria-hidden="true">
          <span>{chosen?.label}</span> <span>約{chosen?.typicalTurns}ターン</span>
        </span>
        <ChevronIcon />
      </span>
    </div>
  );
}
