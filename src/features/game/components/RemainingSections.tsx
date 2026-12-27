import type { GoalLineProgress, GoalModel, RemainingRun } from "../goalModel";
import { ChevronIcon } from "./ChevronIcon";
import { LineBadge } from "./LineBadge";
import { PhraseText } from "./PhraseText";

interface RemainingSectionsProps {
  goal: GoalModel;
  lines: readonly GoalLineProgress[];
}

/** 「A ↔ B」: a section of a coverage goal counts in either direction. Longer runs add their number of sections. */
function runText({ from, to, sectionCount }: RemainingRun): string {
  return `${from} ↔ ${to}${sectionCount > 1 ? `（${sectionCount}区間）` : ""}`;
}

function LineRow({ line }: { line: GoalLineProgress }): React.JSX.Element {
  const count = <span className="menu-row__value">踏破 {line.completed}/{line.total}</span>;
  if (line.remaining.length === 0) {
    return <div className="remaining-line remaining-line--done"><LineBadge size="sm" model={line.badge} />{count}</div>;
  }
  return (
    <details className="remaining-line">
      <summary><LineBadge size="sm" model={line.badge} />{count}<ChevronIcon /></summary>
      <ol>{line.remaining.map((run) => <li key={run.id}><PhraseText text={runText(run)} /></li>)}</ol>
    </details>
  );
}

/** What is left of the goal: the loop section by section, an operator line by line. */
export function RemainingSections({ goal, lines }: RemainingSectionsProps): React.JSX.Element {
  const { remainingLabel } = goal.copy;
  const runs = lines.flatMap((line) => line.remaining);
  const count = runs.reduce((sum, run) => sum + run.sectionCount, 0);
  return (
    <section aria-label={remainingLabel}>
      <h2>{remainingLabel}（{count}）</h2>
      {goal.kind === "coverage"
        ? <ul className="remaining-lines">{lines.map((line) => <li key={line.groupId}><LineRow line={line} /></li>)}</ul>
        : count > 0
          ? <ol>{runs.map((run) => <li key={run.id}><PhraseText text={`${run.from} → ${run.to}`} /></li>)}</ol>
          : <p>未踏破区間はありません。</p>}
    </section>
  );
}
