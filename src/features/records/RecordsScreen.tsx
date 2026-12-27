import { useLayoutEffect, useRef, useState } from "react";
import { ConfirmDialog } from "../game/components/ConfirmDialog";
import { PhraseText } from "../game/components/PhraseText";
import { AchievementsSection } from "./AchievementsSection";
import { CoverageSection, type CoverageSectionProps } from "./CoverageSection";
import { type PersonalBest, personalBest } from "./playerRecords";
import type { PlayerRecordsControls } from "./usePlayerRecords";

export const RECORDS_TITLE_ID = "records-title";

export interface RecordsScreenProps extends Pick<CoverageSectionProps, "network" | "presentation"> {
  readonly controls: PlayerRecordsControls;
  /** Which edition and ruleset the bests are for. */
  readonly bestKey: string;
  readonly onBack: () => void;
}

const NO_VALUE = "—";

function Bests({ best }: { best: PersonalBest }): React.JSX.Element {
  return (
    <section className="records-screen__section" aria-labelledby="records-bests">
      <h2 id="records-bests">自己記録</h2>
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
    </section>
  );
}

/** Title sub-screen: what the player has achieved over all cleared games. */
export function RecordsScreen({ controls, bestKey, network, presentation, onBack }: RecordsScreenProps): React.JSX.Element {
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
        <Bests best={personalBest(records, bestKey)} />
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
