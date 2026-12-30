import { useLayoutEffect, useRef, useState } from "react";
import { ConfirmDialog } from "../game/components/ConfirmDialog";
import { PhraseText } from "../game/components/PhraseText";
import { AchievementsSection } from "./AchievementsSection";
import { CoverageSection, type CoverageSectionProps } from "./CoverageSection";
import { type PersonalBest, personalBest } from "./playerRecords";
import type { PlayerRecordsControls } from "./usePlayerRecords";

export const RECORDS_TITLE_ID = "records-title";

interface GoalRecord {
  readonly label: string;
  readonly bestKey: string;
}

export interface RecordsScreenProps extends Pick<CoverageSectionProps, "network" | "presentation"> {
  readonly controls: PlayerRecordsControls;
  /** Which goal and ruleset the bests are for. */
  readonly bestKey: string;
  /** Every goal, to list the others that were cleared; absent while there is only one. */
  readonly goals?: readonly GoalRecord[];
  readonly onBack: () => void;
}

const NO_VALUE = "—";
const NO_GOALS: readonly GoalRecord[] = [];

function Bests({ best, goalLabel, others }: {
  best: PersonalBest;
  goalLabel: string | undefined;
  others: readonly (GoalRecord & { best: PersonalBest })[];
}): React.JSX.Element {
  return (
    <section className="records-screen__section" aria-labelledby="records-bests">
      <h2 id="records-bests">自己記録{goalLabel && <span className="records-screen__goal">{goalLabel}</span>}</h2>
      <dl className="records-screen__bests">
        <div>
          <dt>最短ターン数</dt>
          <dd>{best.bestTurns === null ? NO_VALUE : <>{best.bestTurns.toLocaleString("ja-JP")}<span>ターン</span></>}</dd>
        </div>
        <div>
          <dt>クリア回数</dt>
          <dd>{best.clears.toLocaleString("ja-JP")}<span>回</span></dd>
        </div>
      </dl>
      {others.length > 0 && (
        <ul className="records-screen__other-goals" aria-label="ほかの目標の自己記録">
          {others.map(({ label, bestKey, best: { bestTurns, clears } }) => (
            <li key={bestKey}>
              <span>{label}</span>
              <span>最短{bestTurns?.toLocaleString("ja-JP") ?? NO_VALUE}ターン・{clears.toLocaleString("ja-JP")}回</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** Title sub-screen: what the player has achieved over all cleared games. */
export function RecordsScreen({ controls, bestKey, goals = NO_GOALS, network, presentation, onBack }: RecordsScreenProps): React.JSX.Element {
  const { records, kept, erase } = controls;
  const headingRef = useRef<HTMLHeadingElement>(null);
  const [confirming, setConfirming] = useState(false);
  const [message, setMessage] = useState("");
  useLayoutEffect(() => { headingRef.current?.focus({ preventScroll: true }); }, []);
  const eraseConfirmed = (): void => {
    setConfirming(false);
    setMessage(erase() ? "記録を消しました。" : "記録を消せませんでした。");
  };
  return (
    <section className="records-screen" aria-labelledby={RECORDS_TITLE_ID}>
      <header className="title-screen__guide-header">
        <h1 ref={headingRef} id={RECORDS_TITLE_ID} tabIndex={-1}>記録</h1>
        <button type="button" onClick={onBack}>タイトルへ戻る</button>
      </header>
      <div className="records-screen__body" tabIndex={0}>
        <p className="records-screen__note"><PhraseText text="記録は、クリアしたときに残ります。途中でやめたゲームも、再開してクリアすれば数えます。" /></p>
        {!kept && (
          <p className="title-screen__notice" role="status">この環境では記録を保存できません。ページを閉じると消えます。</p>
        )}
        <Bests
          best={personalBest(records, bestKey)}
          goalLabel={goals.find((goal) => goal.bestKey === bestKey)?.label}
          others={goals.map((goal) => ({ ...goal, best: personalBest(records, goal.bestKey) }))
            .filter((goal) => goal.bestKey !== bestKey && goal.best.clears > 0)}
        />
        <AchievementsSection records={records} network={network} presentation={presentation} />
        <CoverageSection segmentIds={records.segmentIds} network={network} presentation={presentation} />
        <div className="records-screen__erase">
          <p role="status">{message}</p>
          <button type="button" onClick={() => setConfirming(true)}>記録をすべて消す</button>
        </div>
      </div>
      {confirming && (
        <ConfirmDialog
          title="記録の消去"
          message="これまでの記録をすべて消しますか？この操作は取り消せません。途中のゲームは消えません。"
          confirmLabel="消す"
          onConfirm={eraseConfirmed}
          onCancel={() => setConfirming(false)}
        />
      )}
    </section>
  );
}
