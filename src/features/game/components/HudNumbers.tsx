import type { CollectionProgress } from "../collectionProgress";

function Count({ value, total }: { value: number; total: number }): React.JSX.Element {
  return <>{value.toLocaleString("ja-JP")}<span className="hud-numbers__total">/{total.toLocaleString("ja-JP")}</span></>;
}

/** Turn number and collection counts: in the desktop panel, and in the menu of the compact panel. */
export function HudNumbers({ turn, collection }: { turn: number; collection: CollectionProgress }): React.JSX.Element {
  return (
    <dl className="hud-numbers">
      <div><dt>ターン</dt><dd data-stat="turn">{turn}</dd></div>
      <div><dt>訪れた駅</dt><dd data-stat="stations"><Count value={collection.visitedStations} total={collection.totalStations} /></dd></div>
      <div><dt>乗った路線</dt><dd data-stat="lines"><Count value={collection.riddenLines} total={collection.totalLines} /></dd></div>
    </dl>
  );
}
