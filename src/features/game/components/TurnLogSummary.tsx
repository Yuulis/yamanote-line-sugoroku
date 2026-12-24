import { Fragment } from "react";
import type { TurnMomentDisplay } from "../turnMomentPresentation";
import { DiceFaceIcon } from "./DiceFaceIcon";
import { LineBadge } from "./LineBadge";
import { PhraseText } from "./PhraseText";

/** Stands in for the ride while the turn is still running. */
function pendingRideText(phase: TurnMomentDisplay["phase"]): string {
  if (phase === "moving") return "移動中…";
  return phase === "pre-move" || phase === "published" || phase === "pickup" ? "—" : "抽選中…";
}

/** One turn in the log: 出目, 到着 and 抽選. The drawing is visual; assistive technology reads the full sentences. */
export function TurnLogSummary({ display }: { display: TurnMomentDisplay }): React.JSX.Element {
  const { logRoll, logArrival, logRide, turn } = display;
  return (
    <div className="turn-log">
      <h2 className="turn-log__turn">{turn > 0 ? <><span className="turn-log__turn-number">{turn}</span>ターン目</> : "まだ始まっていません"}</h2>
      <dl className="turn-log__rows">
        <div className="turn-log__row">
          <dt>出目</dt>
          <dd>
            <span className="visually-hidden" data-stat="roll">{display.rollText}</span>
            <span className="turn-log__roll" aria-hidden="true">
              {logRoll.faces.map((face, index) => <Fragment key={index}>
                {index > 0 && <span className="turn-log__arrow">→</span>}<DiceFaceIcon face={face} />
              </Fragment>)}
              {logRoll.modifier && <strong className="turn-log__modifier">{logRoll.modifier}</strong>}
              {logRoll.note && <span className="turn-log__note"><PhraseText text={logRoll.note} /></span>}
            </span>
          </dd>
        </div>
        {logArrival && <div className="turn-log__row">
          <dt>到着</dt>
          <dd>
            <span className="item-arrival visually-hidden">{display.arrivalText}</span>
            <span className="turn-log__arrival" aria-hidden="true">
              <strong className="turn-log__station"><PhraseText text={logArrival.stationName} /></strong>
              <span className="turn-log__note">踏破 {logArrival.completed} / {logArrival.required}{logArrival.goal ? "・ゴール" : ""}</span>
            </span>
          </dd>
        </div>}
        <div className="turn-log__row">
          <dt>{logRide?.prefix ?? "抽選"}</dt>
          <dd>
            <span className="game-panel__lottery visually-hidden">{display.lotteryDisplayText}</span>
            <span className="turn-log__ride" aria-hidden="true">
              {logRide ? <LineBadge model={logRide.lineBadge} /> : pendingRideText(display.phase)}
            </span>
          </dd>
        </div>
      </dl>
    </div>
  );
}
