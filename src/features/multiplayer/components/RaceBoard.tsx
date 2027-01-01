import { useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { COMPACT_HUD_MEDIA_QUERY } from "../../map/mapConfig";
import type { GoalModel } from "../../game/goalModel";
import type { StorageLike } from "../../game/store/persistence";
import type { GameView } from "../gameProtocol";
import type { Board } from "../pieces";
import type { PresenceNews, Racer } from "../presence";
import { readBoardFolded, writeBoardFolded } from "../raceBoardStore";
import { rivalNews, type Standing, standingsOf, timeoutText, waitingText } from "../standings";
import { AnswerClock, useLastCall } from "./AnswerClock";
import { PlayerMark } from "./PlayerMark";
import "./race.css";

const BOTTOM_PROPERTY = "--race-board-bottom";

interface RaceBoardProps {
  readonly game: GameView;
  readonly board: Board;
  readonly players: readonly Racer[];
  readonly ownId: number;
  /** The own answer to the current step is on its way or has arrived. */
  readonly answered: boolean;
  readonly answerBy: number | null;
  /** The latest turn has been shown to its end; until then the board keeps its secret. */
  readonly turnShown: boolean;
  readonly goal: Pick<GoalModel, "requiredCount" | "returnStationId">;
  readonly goalStationName: string;
  readonly stationName: (stationId: string) => string;
  readonly onLocate: (standing: Standing) => void;
  readonly storage: StorageLike | null;
  readonly presenceNews: readonly PresenceNews[];
  /** Take part again after some turns without an answer. */
  readonly onBack: () => void;
}

function subscribeToLayout(onChange: () => void): () => void {
  const query = window.matchMedia(COMPACT_HUD_MEDIA_QUERY);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}
const isCompactLayout = (): boolean => window.matchMedia(COMPACT_HUD_MEDIA_QUERY).matches;

const ABSENCE = { gone: "抜けました", away: "切断中", idle: "自動" } as const;
const spoken = (news: readonly { readonly text: string; readonly detail?: string }[]): string =>
  news.map(({ text, detail }) => detail ? `${text}${detail}。` : `${text}。`).join("");

function statusText({ presence, playerId }: Standing, { step, waiting }: GameView, ownId: number, answered: boolean): string {
  if (step === "over") return "";
  if (presence !== "here") return ABSENCE[presence];
  return waiting.includes(playerId) && !(playerId === ownId && answered) ? "選択中" : "選んだ";
}

/** An open dialog has the word: a modal one makes the board inert. */
const noDialogOpen = (): boolean => document.querySelector("dialog[open]") === null;

/** A departure board: who leads, where everybody is, whom the game waits for and how long. It folds to one line with the own rank: at the player's wish on large screens, from the start on small ones. */
export function RaceBoard({
  game, board, players, ownId, answered, answerBy, turnShown, goal, goalStationName, stationName, onLocate, storage, presenceNews, onBack,
}: RaceBoardProps): React.JSX.Element {
  const { requiredCount } = goal;
  const compact = useSyncExternalStore(subscribeToLayout, isCompactLayout);
  /** On small screens the list lies over the map, only for a look. */
  const [open, setOpen] = useState(false);
  const [keptFolded, setKeptFolded] = useState(() => readBoardFolded(storage));
  const listId = useId();
  const root = useRef<HTMLElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  // The result arrives before it is played out.
  const [shownBoard, setShownBoard] = useState(board);
  if (turnShown && shownBoard !== board) setShownBoard(board);
  const standings = standingsOf(shownBoard, players, turnShown ? game.ranking : null);
  const ownRank = standings.find(({ playerId }) => playerId === ownId)?.rank;
  // Nobody can choose yet. The board says the same whether the game goes on after this turn or not.
  const playing = !turnShown && (game.step === "choose" || game.step === "over");
  const mustAnswer = !playing && game.step !== "over" && game.waiting.includes(ownId) && !answered;
  const paused = game.step !== "over" && game.remainingMs === null;
  const note = playing ? "" : paused ? "操作に戻ると再開します" : mustAnswer ? timeoutText(game.step) : waitingText(game, players, ownId);
  const lastCall = useLastCall(answerBy, game.step, mustAnswer, noDialogOpen);
  const news = spoken(rivalNews(shownBoard, { players, ownId, goal, goalStationName }));
  const idle = game.step !== "over" && game.idle.includes(ownId);

  const listShown = compact ? open : !keptFolded;
  const oneLine = compact || keptFolded;
  const toggleList = (): void => {
    if (compact) return setOpen(!open);
    setKeptFolded(!keptFolded);
    writeBoardFolded(storage, !keptFolded);
  };
  useEffect(() => {
    if (!compact || !open) return;
    const close = (event: Event): void => {
      if (event instanceof KeyboardEvent) {
        if (event.key !== "Escape" || document.querySelector("dialog[open]")) return;
        toggle.current?.focus({ preventScroll: true });
      } else if (event.target instanceof Node && root.current?.contains(event.target)) return;
      setOpen(false);
    };
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("keydown", close);
    };
  }, [compact, open]);

  // Toasts and hints start below the board.
  useLayoutEffect(() => {
    const element = root.current;
    if (!element) return;
    const publish = (): void => document.documentElement.style.setProperty(BOTTOM_PROPERTY, `${Math.ceil(element.getBoundingClientRect().bottom)}px`);
    publish();
    const observer = new ResizeObserver(publish);
    observer.observe(element);
    window.addEventListener("resize", publish);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", publish);
      document.documentElement.style.removeProperty(BOTTOM_PROPERTY);
    };
  }, []);

  const clock = playing ? <span className="answer-clock">結果を表示中</span> : game.step === "over" ? null
    : answerBy === null ? <span className="answer-clock">停止中</span> : <AnswerClock answerBy={answerBy} />;
  const list = (
    <ol id={listId} className="race-board__list" hidden={!listShown}>
      {standings.map((standing) => {
        const { playerId, index, name, rank, coveredSections, transfers, stationId } = standing;
        const own = playerId === ownId;
        const status = playing && standing.presence === "here" ? "" : statusText(standing, game, ownId, answered);
        const station = stationName(stationId);
        return (
          <li key={playerId}>
            <button type="button" className={`race-row${own ? " race-row--own" : ""}`}
              aria-label={[`${rank}位`, own ? `${name}さん（あなた）` : `${name}さん`, station, `${requiredCount}区間のうち${coveredSections}区間`, `乗換${transfers}回`, status, "地図で見る"].filter(Boolean).join("、")}
              onClick={() => {
                onLocate(standing);
                if (!compact) return;
                toggle.current?.focus({ preventScroll: true });
                setOpen(false);
              }}>
              <span className="race-row__rank"><b>{rank}</b>位</span>
              <PlayerMark index={index} />
              <span className="race-row__who"><span className="race-row__name">{name}</span><span className="race-row__station">{station}</span></span>
              <span className="race-row__count"><span><b>{coveredSections}</b>/{requiredCount}</span><small>乗換{transfers}回</small></span>
              <span className={`race-row__status${status === "選んだ" ? " race-row__status--done" : ""}${standing.presence === "here" ? "" : " race-row__status--absent"}`}>{status}</span>
            </button>
          </li>
        );
      })}
    </ol>
  );
  return (
    <section ref={root} data-map-top-cover="" className={`race-board${compact ? " race-board--compact" : ""}${oneLine ? " race-board--line" : ""}`} aria-label="順位と残り時間">
      <div className="race-board__main">
        <button ref={toggle} type="button" className="race-board__toggle" aria-expanded={listShown} aria-controls={listId} onClick={toggleList}>
          <span className="race-board__line">
            {!oneLine && <span className="race-board__title" aria-hidden="true">順位</span>}
            {clock}
            {oneLine && ownRank !== undefined && <span className="race-board__own"><b>{ownRank}</b>位<small>/{standings.length}人</small></span>}
            <span className="race-board__chevron" aria-hidden="true" />
          </span>
          {oneLine && <span className="race-board__note">{note}</span>}
          <span className="visually-hidden">順位の一覧</span>
        </button>
        {!compact && list}
        {!oneLine && <p className="race-board__note">{note}</p>}
      </div>
      {idle && (
        <button type="button" className="race-board__idle" onClick={onBack}>
          <span>{paused ? "操作がないので、止まっています" : "操作がないので、自動で進行中"}</span> <b>操作に戻る</b>
        </button>
      )}
      {compact && list}
      <p className="visually-hidden" role="status">{lastCall}</p>
      <p className="visually-hidden" role="status">{news}</p>
      <p className="visually-hidden" role="status">{spoken(presenceNews)}</p>
      <p className="visually-hidden" role="status">{idle ? "操作がないので、待たずに進みます。「操作に戻る」で戻れます。" : ""}</p>
    </section>
  );
}
