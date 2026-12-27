import { Fragment, useEffect, useId, useRef, useState, useSyncExternalStore, type CSSProperties } from "react";
import type { HistoryRow } from "../historyRows";
import {
  CLEAR_REPLAY_SPEED_LABELS,
  type ClearReplayStore,
  type ClearReplayUiSnapshot,
  type ClearReplaySpeed,
} from "../clearReplayStore";
import { ChevronIcon } from "./ChevronIcon";
import { DiceFaceIcon } from "./DiceFaceIcon";
import { LineBadge } from "./LineBadge";

const SPEEDS: readonly ClearReplaySpeed[] = ["slow", "normal", "fast"];

const ICON_PATHS = {
  play: "M7 4.5v15l12-7.5z",
  pause: "M6.5 5h4v14h-4zM13.5 5h4v14h-4z",
  previous: "M5 5h2.5v14H5zM19 5v14l-10-7z",
  next: "M16.5 5H19v14h-2.5zM5 5v14l10-7z",
} as const;

function ReplayIcon({ kind }: { kind: keyof typeof ICON_PATHS }): React.JSX.Element {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d={ICON_PATHS[kind]} fill="currentColor" />
    </svg>
  );
}

/** The dice of one saved turn, and what changed the distance, worded like the turn log. Deadhead and local turns have no dice. */
function ReplayRoll({ roll, otherEffectText }: Pick<HistoryRow, "roll" | "otherEffectText">): React.JSX.Element {
  return (
    <span className="clear-replay-caption__roll">
      {roll.faces.length > 0 ? <span className="clear-replay-caption__label">出目</span> : "サイコロなし"}
      {roll.faces.map((face, index) => <Fragment key={index}>
        {index > 0 && <span className="clear-replay-caption__changed">→</span>}<DiceFaceIcon face={face} size={24} />
      </Fragment>)}
      {roll.modifier && <strong className="clear-replay-caption__modifier">{roll.modifier}</strong>}
      {[roll.faces.length > 0 ? roll.note : "", otherEffectText].filter(Boolean).map((text) => <span key={text} className="clear-replay-caption__note">{text}</span>)}
    </span>
  );
}

function replaySentence({ turnText, lineName, rollText, roll, toStationName }: HistoryRow): string {
  const change = roll.modifier === null || rollText.includes(roll.modifier) ? "" : `（${roll.modifier}）`;
  return `${turnText}：${lineName === null ? "" : `${lineName}、`}${rollText}${change}、${toStationName}に到着`;
}

/** The turn on the map: line, turn count, roll and arrival. The drawing is visual; one sentence stays for assistive technology. */
function ReplayCaption({ row, turnCount }: { row: HistoryRow; turnCount: number }): React.JSX.Element {
  return (
    <div className="clear-replay-caption" data-record-index={row.recordIndex}>
      <p className="visually-hidden">{replaySentence(row)}</p>
      <div className="clear-replay-caption__visual" aria-hidden="true">
        <span className="clear-replay-caption__line">
          {row.lineBadge ? <LineBadge model={row.lineBadge} /> : "回送列車"}
        </span>
        <span className="clear-replay-caption__turn"><strong>{row.turn}</strong> / {turnCount}<span className="clear-replay-caption__turn-unit">ターン</span></span>
        <ReplayRoll roll={row.roll} otherEffectText={row.otherEffectText} />
        <span className="clear-replay-caption__arrival">
          <span className="clear-replay-caption__label">到着</span>
          <strong className="clear-replay-caption__station">{row.toStationName}</strong>
        </span>
      </div>
    </div>
  );
}

function useReplayUi(store: ClearReplayStore): ClearReplayUiSnapshot {
  return useSyncExternalStore(store.subscribeUi, store.getUiSnapshot, store.getUiSnapshot);
}

const NO_ROWS: readonly HistoryRow[] = [];

interface ClearReplayControlsProps {
  readonly store: ClearReplayStore;
  /** Saved turns, in the order of the replay. */
  readonly rows?: readonly HistoryRow[];
  readonly reducedMotion: boolean;
  readonly onAnnounce: (text: string) => void;
  readonly onShowHistory?: (opener: HTMLButtonElement) => void;
}

/** Screen controls subscribe only to saved-turn changes, never to map animation frames. */
export function ClearReplayControls({ store, rows = NO_ROWS, reducedMotion, onAnnounce, onShowHistory }: ClearReplayControlsProps) {
  const snapshot = useReplayUi(store);
  const [speed, setSpeed] = useState(store.getSpeed());
  const seekInputId = useId();
  const seekInputRef = useRef<HTMLInputElement>(null);
  const previousPhase = useRef(snapshot.phase);

  useEffect(() => { store.setReducedMotion(reducedMotion); }, [store, reducedMotion]);
  useEffect(() => {
    const previous = previousPhase.current;
    if (previous !== snapshot.phase) {
      if (snapshot.phase === "playing") {
        onAnnounce(previous === "paused" ? "経路の再生を再開しました" : "経路の再生を開始しました");
      } else if (snapshot.phase === "paused") {
        onAnnounce("経路の再生を一時停止しました");
      } else if (snapshot.phase === "done") {
        onAnnounce("全経路を表示しました");
      }
      previousPhase.current = snapshot.phase;
    }
  }, [snapshot.phase, onAnnounce]);

  const chooseSpeed = (nextSpeed: ClearReplaySpeed): void => {
    store.setSpeed(nextSpeed);
    setSpeed(nextSpeed);
  };

  const stepTurn = (direction: -1 | 1, event: React.MouseEvent<HTMLButtonElement>): void => {
    const targetIndex = snapshot.phase === "done"
      ? 0
      : Math.max(0, Math.min(snapshot.turnCount - 1, snapshot.recordIndex + direction));
    const becomesDisabled = direction === -1
      ? targetIndex <= 0
      : targetIndex >= snapshot.turnCount - 1;
    const returnFocusToRange = document.activeElement === event.currentTarget && becomesDisabled;

    store.step(direction);
    if (returnFocusToRange) seekInputRef.current?.focus({ preventScroll: true });
  };

  const canReplay = snapshot.phase === "idle" || (snapshot.phase === "done" && snapshot.cardExpanded);
  const isActive = snapshot.phase === "playing" || snapshot.phase === "paused";
  const showPausedResults = snapshot.phase === "paused" && !snapshot.cardExpanded;
  const showDoneResults = snapshot.phase === "done" && !snapshot.cardExpanded;
  const isCompletedView = snapshot.phase === "done";
  const displayedTurn = Math.min(snapshot.turnCount, snapshot.recordIndex + 1);
  const row = isActive ? rows[snapshot.recordIndex] : undefined;
  const seekStyle = {
    "--seek-progress": snapshot.turnCount > 1 ? (displayedTurn - 1) / (snapshot.turnCount - 1) : 1,
    "--seek-color": row?.lineBadge?.color ?? undefined,
  } as CSSProperties;
  const seekBar = (
    <>
      <label className="clear-replay-controls__turn-label visually-hidden" htmlFor={seekInputId}>
        {isCompletedView ? "全経路" : "ターン"}
      </label>
      <input
        id={seekInputId}
        className="clear-replay-controls__seek"
        style={seekStyle}
        type="range"
        ref={seekInputRef}
        min={1}
        max={snapshot.turnCount}
        step={1}
        value={displayedTurn}
        aria-valuetext={isCompletedView
          ? `全経路（${snapshot.turnCount}ターン完了）`
          : `${snapshot.recordIndex + 1} / ${snapshot.turnCount} ターン`}
        onChange={(event) => store.seek(Number(event.currentTarget.value) - 1)}
      />
    </>
  );
  const resultsButton = (
    <button type="button" className="clear-replay-controls__results" aria-label="結果を表示" onClick={() => store.showResults()}>
      結果<ChevronIcon kind="link" />
    </button>
  );

  return (
    <div className="clear-replay-controls" aria-label="軌跡の再生">
      {canReplay && (
        <button type="button" className="clear-replay-controls__start" onClick={() => store.start()}>
          <ReplayIcon kind="play" />{reducedMotion ? "全経路を表示" : "軌跡を再生"}
        </button>
      )}
      {(isActive || showDoneResults) && (
        <div className={isCompletedView ? "clear-replay-controls__done" : "clear-replay-controls__active"}>
          <div className="clear-replay-controls__head">
            {row && <ReplayCaption row={row} turnCount={snapshot.turnCount} />}
            {isCompletedView && <p className="clear-replay-controls__complete">全経路<span>{snapshot.turnCount}ターン</span></p>}
            {(showPausedResults || showDoneResults) && resultsButton}
          </div>
          {!reducedMotion && snapshot.turnCount > 0 && (
            <div className="clear-replay-controls__turn" role="group" aria-label="ターン移動">
              {seekBar}
              <div className="clear-replay-controls__transport">
                <button
                  type="button"
                  className="clear-replay-controls__step"
                  aria-label="前のターン"
                  disabled={!isCompletedView && snapshot.recordIndex <= 0}
                  onClick={(event) => stepTurn(-1, event)}
                ><ReplayIcon kind="previous" /></button>
                {isActive && (
                  <button
                    type="button"
                    className="clear-replay-controls__toggle"
                    aria-label={snapshot.phase === "playing" ? "一時停止" : "再開"}
                    onClick={() => snapshot.phase === "playing" ? store.pause() : store.resume()}
                  ><ReplayIcon kind={snapshot.phase === "playing" ? "pause" : "play"} /></button>
                )}
                <button
                  type="button"
                  className="clear-replay-controls__step"
                  aria-label="次のターン"
                  disabled={!isCompletedView && snapshot.recordIndex >= snapshot.turnCount - 1}
                  onClick={(event) => stepTurn(+1, event)}
                ><ReplayIcon kind="next" /></button>
              </div>
            </div>
          )}
          {isActive && (
            <div className="clear-replay-controls__speeds" role="group" aria-label="再生速度">
              {SPEEDS.map((candidate) => (
                <button
                  key={candidate}
                  type="button"
                  className="clear-replay-controls__speed"
                  aria-pressed={speed === candidate}
                  aria-label={`速度: ${CLEAR_REPLAY_SPEED_LABELS[candidate]}`}
                  onClick={() => chooseSpeed(candidate)}
                >
                  {CLEAR_REPLAY_SPEED_LABELS[candidate]}
                </button>
              ))}
            </div>
          )}
          <div className="clear-replay-controls__links">
            {onShowHistory && (
              <button
                type="button"
                className="clear-replay-controls__history"
                aria-label="移動履歴を見る"
                onClick={(event) => onShowHistory(event.currentTarget)}
              >移動履歴</button>
            )}
            {isActive && (
              <button className="clear-replay-controls__finish" type="button" aria-label="全経路を表示" onClick={() => store.finish()}>全経路</button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
