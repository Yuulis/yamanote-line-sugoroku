import type { LastMove } from "../gameSession";
import type { RailwayNetwork } from "../engine";
import type { PresentationResolver } from "../presentationResolver";
import { itemEventTexts } from "../presentation";

interface ItemEventNoticeProps {
  lastMove: LastMove | null;
  turn: number;
  network: RailwayNetwork;
  presentation: PresentationResolver;
}

/** Visible transcript of the last turn's item outcomes, in the announcer's words; it is never a live region itself. */
export function ItemEventNotice({ lastMove, turn, network, presentation }: ItemEventNoticeProps) {
  const record = lastMove?.itemRecord;
  const outcomes = itemEventTexts(record?.itemEvents ?? [], record?.turn ?? turn, network, presentation);
  const suspensionIgnored = record?.landingSnapshot?.suspensionIgnored === true;
  if (outcomes.length === 0 && !suspensionIgnored) return null;
  return <section className="item-event-notice" aria-label="アイテムのお知らせ">
    {outcomes.length > 0 && <div aria-label="前のターンの結果">
      <h2>{record?.turn}ターン目のアイテム</h2>
      <ul>{outcomes.map((text, index) => <li key={index}>{text}</li>)}</ul>
    </div>}
    {suspensionIgnored && <p>この駅では候補がすべて運休のため、運休を無視して抽選しました。</p>}
  </section>;
}
