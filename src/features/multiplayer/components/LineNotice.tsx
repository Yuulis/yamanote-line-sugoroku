import { useEffect, useState } from "react";
import { PhraseText } from "../../game/components/PhraseText";
import "./room.css";

/** After this long it is no short hiccup. */
const LONG_OUTAGE_MS = 20_000;

function OutageText(): React.JSX.Element {
  const [long, setLong] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setLong(true), LONG_OUTAGE_MS);
    return () => clearTimeout(timer);
  }, []);
  return (
    <p>
      <PhraseText text="つなぎ直しています。つながるまで操作できません。" />
      {long && <><br /><PhraseText text="ずっと続くときは、メニューからルームを抜けると、1人で遊べます。" /></>}
    </p>
  );
}

/** Says over a running game that answers do not reach the server at the moment. */
export function LineNotice({ reconnecting }: { reconnecting: boolean }): React.JSX.Element {
  return <div className="line-notice" role="status">{reconnecting && <OutageText />}</div>;
}
