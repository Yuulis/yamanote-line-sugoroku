import { useEffect, useState } from "react";
import type { GameStepName } from "../gameProtocol";
import { timeoutText } from "../standings";
import "./race.css";

export const LAST_SECONDS = 5;

/** Whole seconds left on the `performance.now()` clock; null without a limit. */
export function useSecondsLeft(answerBy: number | null): number | null {
  const [now, setNow] = useState(() => performance.now());
  const left = answerBy === null ? null : Math.max(0, Math.ceil((answerBy - now) / 1000));
  useEffect(() => {
    if (answerBy === null) return;
    let timer = 0;
    const tick = (): void => {
      const time = performance.now();
      setNow(time);
      const rest = answerBy - time;
      // Just after the second has changed, however late this one ran.
      if (rest > 0) timer = window.setTimeout(tick, (rest % 1000) + 10);
    };
    tick();
    return () => window.clearTimeout(timer);
  }, [answerBy]);
  return left;
}

/** The limit whose last seconds have been read out, by whichever clock could be heard. */
let calledFor: number | null = null;

/** What to read out in the last seconds: once for a limit, however many clocks show it. `audible` is asked every second. */
export function useLastCall(answerBy: number | null, step: GameStepName, active: boolean, audible: () => boolean): string {
  const left = useSecondsLeft(answerBy);
  const [call, setCall] = useState<{ answerBy: number; text: string } | null>(null);
  const due = active && left !== null && left > 0 && left <= LAST_SECONDS;
  useEffect(() => {
    if (!due || answerBy === null || calledFor === answerBy || !audible()) return;
    calledFor = answerBy;
    setCall({ answerBy, text: `残り${left}秒です。${timeoutText(step)}` });
  });
  return due && call?.answerBy === answerBy ? call.text : "";
}

const always = (): boolean => true;

/** The time left. Not a live region: it would talk every second. */
export function AnswerClock({ answerBy }: { answerBy: number | null }): React.JSX.Element | null {
  const left = useSecondsLeft(answerBy);
  if (left === null) return null;
  return <span className={`answer-clock${left <= LAST_SECONDS ? " answer-clock--last" : ""}`}>残り<b>{left}</b>秒</span>;
}

interface DecisionClockProps {
  readonly answerBy: number | null;
  readonly step: GameStepName;
  /** Set while no answer reaches the server: some dialogs end only with an answer, and they cover the menu. */
  readonly onLeave: (() => void) | null;
}

/** The time left inside a decision dialog. A modal one covers the board and silences it, so this one speaks. */
export function DecisionClock({ answerBy, step, onLeave }: DecisionClockProps): React.JSX.Element {
  const lastCall = useLastCall(answerBy, step, onLeave === null, always);
  if (onLeave) {
    return (
      <div className="decision-clock">
        <span role="status">つなぎ直しています</span><button type="button" onClick={onLeave}>ルームを抜ける</button>
      </div>
    );
  }
  return (
    <div className="decision-clock">
      <AnswerClock answerBy={answerBy} /><span>{timeoutText(step)}</span>
      <p className="visually-hidden" role="status">{lastCall}</p>
    </div>
  );
}
