import { useMemo } from "react";
import type { RailwayNetwork } from "../game/engine";
import { PhraseText } from "../game/components/PhraseText";
import type { PresentationResolver } from "../game/presentationResolver";
import { type Achievement, ACHIEVEMENT_GROUPS, ACHIEVEMENTS } from "./achievements";
import { deriveCoverage } from "./coverage";
import { cumulativeRecords, type PlayerRecords } from "./playerRecords";

export interface AchievementsSectionProps {
  readonly records: PlayerRecords;
  readonly network: RailwayNetwork;
  readonly presentation: PresentationResolver;
}

const HIDDEN_NAME = "？？？";
const HIDDEN_CONDITION = "達成するとわかります";

function AchievementItem({ achievement, date, progress }: {
  achievement: Achievement;
  date: string | undefined;
  progress: string | null;
}): React.JSX.Element {
  const concealed = achievement.group === "hidden" && date === undefined;
  return (
    <li className={`achievement${date === undefined ? "" : " achievement--achieved"}`}>
      <span className="achievement__mark" aria-hidden="true">{date === undefined ? "" : "✓"}</span>
      <span className="achievement__name"><PhraseText text={concealed ? HIDDEN_NAME : achievement.name} /></span>
      <span className="achievement__condition"><PhraseText text={concealed ? HIDDEN_CONDITION : achievement.condition} /></span>
      <span className="achievement__state">{date === undefined ? progress : (
        <>
          <span className="visually-hidden">達成日 </span>
          <time dateTime={date}>{date.replaceAll("-", "/")}</time>
        </>
      )}</span>
    </li>
  );
}

/** Every achievement: when it was reached, or what it takes. The hidden ones keep their secret until then. */
export function AchievementsSection({ records, network, presentation }: AchievementsSectionProps): React.JSX.Element {
  const facts = useMemo(() => ({
    clears: cumulativeRecords(records).clears, network, game: null,
    coverage: deriveCoverage(records.segmentIds, network, presentation),
  }), [records, network, presentation]);
  const dateOf = (id: string): string | undefined => Object.hasOwn(records.achievements, id) ? records.achievements[id] : undefined;
  const progressOf = ({ cumulative, progress }: Achievement): string | null => {
    const { value, goal } = progress(facts);
    return cumulative && goal > 1 ? `${value.toLocaleString("ja-JP")}/${goal.toLocaleString("ja-JP")}` : null;
  };
  const achieved = ACHIEVEMENTS.filter(({ id }) => dateOf(id) !== undefined).length;
  return (
    <section className="records-screen__section" aria-labelledby="records-achievements">
      <h2 id="records-achievements">実績<span className="achievements__count">{achieved}/{ACHIEVEMENTS.length}</span></h2>
      {ACHIEVEMENT_GROUPS.map(({ id: groupId, name }) => (
        <div key={groupId} className="achievements__group">
          <h3>{name}</h3>
          <ul>
            {ACHIEVEMENTS.filter((achievement) => achievement.group === groupId).map((achievement) => (
              <AchievementItem key={achievement.id} achievement={achievement} date={dateOf(achievement.id)} progress={progressOf(achievement)} />
            ))}
          </ul>
        </div>
      ))}
    </section>
  );
}
