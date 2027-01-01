import { type FormEvent, type ReactNode, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import type { EditionDisplay } from "../../editions/types";
import { TicketGate, TicketJourney } from "../../game/components/TitleTicket";
import { GoalPicker } from "../../game/components/GoalPicker";
import { ConfirmDialog } from "../../game/components/ConfirmDialog";
import { PhraseText } from "../../game/components/PhraseText";
import { PRIVACY_POLICY_URL, RULES_TITLE_ID, TitleRules } from "../../game/components/TitleScreen";
import type { RulesGuideModel } from "../../game/rulesGuide";
import type { StorageLike } from "../../game/store/persistence";
import { MAX_NAME_LENGTH, MAX_PLAYERS, MIN_PLAYERS, normalizePlayerName, normalizeRoomCode, ROOM_CODE_LENGTH, type RoomView } from "../protocol";
import { RACE_GOALS, raceGoal } from "../raceGoals";
import { readPlayerName, writePlayerName } from "../playerName";
import type { RoomEntry } from "../roomEntry";
import { lobbyNews, problemText, type RoomProblem, spacedCode } from "../roomText";
import { readSeat } from "../seatStore";
import type { RoomControls } from "../useRoom";
import { InviteButton } from "./InviteButton";
import { PlayerMark } from "./PlayerMark";
import "./room.css";

const HEADING_ID = "room-title";
const NAME_ERROR = `プレイヤー名は1〜${MAX_NAME_LENGTH}文字で入力してください。`;
const CODE_ERROR = `ルームコードは${ROOM_CODE_LENGTH}文字の英数字です。もう一度確かめてください。`;

export interface RoomScreenProps {
  readonly room: RoomControls;
  readonly entry: RoomEntry;
  readonly storage: StorageLike | null;
  readonly display: EditionDisplay;
  /** `GoalCopy.feat` of the room's goal. */
  readonly goalFeat: string;
  readonly rulesModel: RulesGuideModel;
  /** The mounted ticket, as `TitleScreen` reports it. */
  readonly onTicketChange: (ticket: HTMLElement | null) => void;
  /** Forget the invitation and offer every way in. */
  readonly onMenu: () => void;
  /** Leave for the title. */
  readonly onClose: () => void;
}

/** From opening or entering a room to its start: the title's ticket with other things printed on it. */
export function RoomScreen(props: RoomScreenProps): React.JSX.Element {
  const { room, entry, storage, display } = props;
  const headingRef = useRef<HTMLHeadingElement>(null);
  const [name, setName] = useState(() => readPlayerName(storage));
  const [rulesOpen, setRulesOpen] = useState(false);
  /** The last way in, to try once more. */
  const lastAttempt = useRef<(() => void) | null>(null);
  const news = useLobbyNews(room.room, room.playerId);

  const invited = entry.kind === "invited" ? normalizeRoomCode(entry.code) : null;
  const seat = readSeat(storage);
  const ownSeat = seat !== null && seat.code === invited ? seat : null;
  const busy = room.status === "creating" || room.status === "connecting";
  const problem: RoomProblem | null = room.failure ?? (entry.kind === "invited" && invited === null ? "invalid-code" : null);
  const view = rulesOpen ? "rules" : room.room ? "lobby" : problem ? "problem"
    : entry.kind === "return" ? "returning" : invited ? "invited" : "menu";

  // Every change of view replaces what was in focus.
  useLayoutEffect(() => { headingRef.current?.focus({ preventScroll: true }); }, [view]);

  const attempt = (action: () => void): void => {
    lastAttempt.current = action;
    action();
  };
  const enterAs = (action: (validName: string) => void): boolean => {
    const valid = normalizePlayerName(name);
    if (valid === null) return false;
    writePlayerName(storage, valid);
    attempt(() => action(valid));
    return true;
  };
  const showMenu = (): void => {
    room.leave(); // Clears the problem; there is no connection any more.
    props.onMenu();
  };

  if (view === "rules") {
    return (
      <main className="title-screen title-screen--guide" aria-labelledby={RULES_TITLE_ID}>
        <div className="title-screen__card">
          <TitleRules model={props.rulesModel} onBack={() => setRulesOpen(false)} backLabel="戻る" />
        </div>
      </main>
    );
  }
  const shared = { room, display, headingRef, onClose: props.onClose, onOpenRules: () => setRulesOpen(true) };
  return (
    <main className="title-screen title-screen--ticket" aria-labelledby={HEADING_ID}>
      <p className="visually-hidden" role="status">{news}</p>
      <div ref={props.onTicketChange} className={`title-ticket room-ticket room-ticket--${view}`}>
        {view === "lobby" && room.room ? <Lobby {...shared} view={room.room} goalFeat={props.goalFeat} />
          : view === "problem" && problem ? (
            <Problem {...shared} problem={problem} code={invited} onMenu={showMenu}
              onRetry={(room.interrupted ? null : lastAttempt.current) ?? (seat ? () => room.resume(seat) : null)}
              onTakeOver={seat ? () => room.resume(seat) : null} />
          ) : view === "returning" ? <Returning {...shared} />
            : view === "invited" && invited ? (
              <Invited {...shared} code={invited} name={name} onNameChange={setName} busy={busy}
                onReturn={ownSeat ? () => attempt(() => room.resume(ownSeat)) : null}
                onJoin={() => enterAs((valid) => room.join(invited, valid, "link"))} />
            ) : (
              <Menu {...shared} name={name} onNameChange={setName} busy={busy}
                onCreate={() => enterAs(room.create)}
                onJoin={(code) => enterAs((valid) => room.join(code, valid, "code"))} />
            )}
      </div>
    </main>
  );
}

function useLobbyNews(room: RoomView | null, ownId: number | null): string {
  const before = useRef<RoomView | null>(null);
  const [news, setNews] = useState("");
  useEffect(() => {
    const text = room && before.current?.code === room.code ? lobbyNews(before.current, room, ownId) : "";
    before.current = room;
    if (text) setNews(text);
  }, [room, ownId]);
  return news;
}

interface ViewProps {
  readonly room: RoomControls;
  readonly display: EditionDisplay;
  readonly headingRef: React.RefObject<HTMLHeadingElement | null>;
  readonly onClose: () => void;
  readonly onOpenRules: () => void;
}

function Route({ display, children }: { display: EditionDisplay; children: ReactNode }): React.JSX.Element {
  return (
    <div className="title-ticket__route">
      {display.logoUrl && <img className="title-ticket__logo room-ticket__logo" src={display.logoUrl} alt={display.title} width={1200} height={300} />}
      {children}
    </div>
  );
}

function RoomCode({ code }: { code: string }): React.JSX.Element {
  return <><span className="room-code__label">ルームコード</span> <span className="room-code__value">{spacedCode(code)}</span></>;
}

interface FieldProps {
  readonly label: string;
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly error: string | null;
  /** What to know before filling it in. */
  readonly hint?: ReactNode;
  /** The form it belongs to, when it stands outside of it. */
  readonly form?: string;
  readonly input?: React.InputHTMLAttributes<HTMLInputElement>;
}

function Field({ label, value, onChange, error, hint, form, input }: FieldProps): React.JSX.Element {
  const errorId = useId();
  const hintId = useId();
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => { if (error) ref.current?.focus(); }, [error]);
  return (
    <div className="room-field">
      <label>{label}
        <input ref={ref} type="text" form={form} value={value} autoComplete="off" aria-invalid={error !== null}
          aria-describedby={[error && errorId, hint && hintId].filter(Boolean).join(" ") || undefined} onChange={(event) => onChange(event.currentTarget.value)} {...input} />
      </label>
      {error && <p id={errorId} role="alert">{error}</p>}
      {hint && <p id={hintId} className="room-field__hint">{hint}</p>}
    </div>
  );
}

const NAME_HINT = (
  <>
    <PhraseText text="プレイヤー名は他人に公開されます。" />{" "}
    <a href={PRIVACY_POLICY_URL} target="_blank" rel="noopener noreferrer">プライバシーポリシー</a>
  </>
);
const NAME_LABEL = `プレイヤー名（${MAX_NAME_LENGTH}文字まで）`;

interface NameProps {
  readonly name: string;
  readonly onNameChange: (name: string) => void;
  readonly busy: boolean;
}

function useNameField({ name, onNameChange }: NameProps, form: string) {
  const [wrong, setWrong] = useState(false);
  const field = <Field label={NAME_LABEL} value={name} form={form} error={wrong ? NAME_ERROR : null} hint={NAME_HINT}
    onChange={(value) => { setWrong(false); onNameChange(value); }} />;
  return { field, setWrong };
}

function Menu({ room, display, headingRef, onClose, onOpenRules, onCreate, onJoin, ...nameProps }: ViewProps & NameProps & {
  /** Both return whether the name can be used. */
  readonly onCreate: () => boolean;
  readonly onJoin: (code: string) => boolean;
}): React.JSX.Element {
  const createForm = useId();
  const { busy } = nameProps;
  const name = useNameField(nameProps, createForm);
  const [code, setCode] = useState("");
  const [codeWrong, setCodeWrong] = useState(false);
  const create = (event: FormEvent): void => {
    event.preventDefault();
    if (!busy) name.setWrong(!onCreate());
  };
  const join = (event: FormEvent): void => {
    event.preventDefault();
    if (busy) return;
    const valid = normalizeRoomCode(code);
    setCodeWrong(valid === null);
    if (valid !== null) name.setWrong(!onJoin(valid));
  };
  return (
    <>
      <Route display={display}>
        <div className="room-ticket__head">
          <h1 ref={headingRef} id={HEADING_ID} tabIndex={-1}>みんなで遊ぶ</h1>
          <button type="button" className="room-soft" onClick={onOpenRules}>遊び方</button>
          <button type="button" className="room-soft" onClick={onClose}>戻る</button>
        </div>
        {name.field}
        <p className="room-ticket__note">
          <PhraseText text={`${MIN_PLAYERS}〜${MAX_PLAYERS}人で競い、`} /><wbr /><PhraseText text="最初にクリアした人が勝ち。" />{" "}
          <PhraseText text="目標はルームで選べます。" />
        </p>
      </Route>
      <TicketGate>
        <form id={createForm} onSubmit={create}>
          <button type="submit" className="button-primary room-main" aria-disabled={busy}>
            {room.status === "creating" ? "ルームを作成しています…" : "ルームを作成"}
          </button>
        </form>
        <form className="room-join" onSubmit={join} aria-label="ルームに参加">
          <p className="room-join__lead">ルームに参加</p>
          <Field label={`ルームコード（${ROOM_CODE_LENGTH}文字）`} value={code} error={codeWrong ? CODE_ERROR : null}
            onChange={(value) => { setCodeWrong(false); setCode(value); }}
            input={{ placeholder: "例：K7M 4QX", autoCapitalize: "characters", spellCheck: false }} />
          <button type="submit" className="room-line" aria-disabled={busy}>参加</button>
        </form>
      </TicketGate>
    </>
  );
}

function Invited({ room: _room, display, headingRef, onClose, code, onJoin, onReturn, onOpenRules, ...nameProps }: ViewProps & NameProps & {
  readonly code: string;
  readonly onJoin: () => boolean;
  /** Set when this browser already sits in the room: joining would take a second seat. */
  readonly onReturn: (() => void) | null;
}): React.JSX.Element {
  const form = useId();
  const { busy } = nameProps;
  const name = useNameField(nameProps, form);
  const submit = (event: FormEvent): void => {
    event.preventDefault();
    if (busy) return;
    if (onReturn) onReturn();
    else name.setWrong(!onJoin());
  };
  return (
    <>
      <Route display={display}>
        <h1 ref={headingRef} id={HEADING_ID} className="room-code" tabIndex={-1}><RoomCode code={code} /></h1>
        <p className="room-ticket__note">
          <PhraseText text="最初にクリアした人が" /><wbr /><PhraseText text="勝ち。" />{" "}
          目標は参加後に<wbr />表示されます。
        </p>
      </Route>
      <TicketGate>
        {!onReturn && name.field}
        <form id={form} onSubmit={submit}>
          <button type="submit" className="button-primary room-main" aria-disabled={busy}>
            {busy ? "ルームに参加しています…" : onReturn ? "ルームに戻る" : "このルームに参加"}
          </button>
        </form>
        <div className="title-ticket__guides">
          <button type="button" onClick={onOpenRules}>遊び方</button>
          <button type="button" onClick={onClose}>1人で遊ぶ</button>
        </div>
      </TicketGate>
    </>
  );
}

function Returning({ display, headingRef, onClose }: ViewProps): React.JSX.Element {
  return (
    <>
      <Route display={display}>{null}</Route>
      <TicketGate>
        <h1 ref={headingRef} id={HEADING_ID} className="room-wait" tabIndex={-1}>ルームに戻っています…</h1>
        <button type="button" className="room-link" onClick={onClose}>やめる</button>
      </TicketGate>
    </>
  );
}

function Problem({ room, display, headingRef, onClose, problem, code, onRetry, onTakeOver, onMenu }: ViewProps & {
  readonly problem: RoomProblem;
  readonly code: string | null;
  readonly onRetry: (() => void) | null;
  readonly onTakeOver: (() => void) | null;
  readonly onMenu: () => void;
}): React.JSX.Element {
  const { title, detail, remedy } = problemText(problem, room.interrupted);
  const remedies = {
    retry: { label: "もう一度試す", act: onRetry },
    reload: { label: "再読み込み", act: () => window.location.reload() },
    "take-over": { label: "この画面で続ける", act: onTakeOver },
  };
  const offered = remedy && remedies[remedy];
  return (
    <>
      <Route display={display}>
        {code && <p className="room-code"><RoomCode code={code} /></p>}
      </Route>
      <TicketGate>
        <div className="room-problem">
          <h1 ref={headingRef} id={HEADING_ID} aria-describedby="room-problem-detail" tabIndex={-1}>{title}</h1>
          <p id="room-problem-detail"><PhraseText text={detail} /></p>
        </div>
        {offered?.act && <button type="button" className="button-primary room-main" onClick={offered.act}>{offered.label}</button>}
        <button type="button" className="room-line" onClick={onMenu}>戻る</button>
        <button type="button" className="room-soft" onClick={onClose}>1人で遊ぶ</button>
      </TicketGate>
    </>
  );
}

function Lobby({ room, view, display, headingRef, onClose, onOpenRules, goalFeat }: ViewProps & { readonly view: RoomView; readonly goalFeat: string }): React.JSX.Element {
  const { players, hostId } = view;
  // The server starts with whoever is connected, and only then do the others lose their seats.
  const present = players.filter(({ connected, atResult }) => connected && !atResult).length;
  // Whoever lost the connection at the result has not come back either.
  const notBack = players.filter(({ atResult }) => atResult);
  const [asking, setAsking] = useState(false);
  const absentees = notBack.length === 1 ? `${notBack[0]!.name}さん` : `${notBack.length}人`;
  const host = players.find(({ id }) => id === hostId);
  const isHost = hostId === room.playerId;
  const online = room.status === "online";
  const free = MAX_PLAYERS - players.length;
  const canStart = isHost && online && present >= MIN_PLAYERS && view.phase === "lobby";
  // Do not ask again by itself once the reason for the question is back.
  if (asking && !(canStart && notBack.length > 0)) setAsking(false);
  // The start button may have gone with the focus on it.
  useLayoutEffect(() => {
    if (document.activeElement === document.body) headingRef.current?.focus({ preventScroll: true });
  }, [online, isHost, canStart, headingRef]);
  return (
    <>
      <Route display={display}>
        <div className="room-lobby__invite">
          <h1 ref={headingRef} id={HEADING_ID} className="room-code" tabIndex={-1}><RoomCode code={view.code} /></h1>
          <InviteButton code={view.code} primary={players.length < MIN_PLAYERS} />
        </div>
        {isHost ? <GoalPicker goals={RACE_GOALS} value={view.goal} onChange={room.chooseGoal} disabled={!online} />
          : <p className="room-goal"><span>目標</span> <strong>{raceGoal(view.goal).label}</strong> <span>約{raceGoal(view.goal).typicalTurns}ターン</span></p>}
        <TicketJourney ticket={display.ticket} />
        <p className="room-ticket__note">
          <PhraseText text={`${display.ticket.start}から出発。`} /> <PhraseText text={`最初に${goalFeat}した`} /><wbr />人が勝ち。
        </p>
      </Route>
      <TicketGate>
        <h2 className="room-lobby__count">参加者 {players.length} / {MAX_PLAYERS}人</h2>
        <ul className="room-players">
          {players.map((player, index) => (
            <li key={player.id} className="room-player">
              <PlayerMark index={index} />
              <span className="room-player__name">{player.name}</span>
              <span className="room-player__state">
                {!player.connected && <span>再接続中…</span>}
                {player.connected && player.atResult && <span>結果を見ています</span>}
                {player.connected && player.id === room.playerId && player.id !== hostId && <span>あなた</span>}
                {player.connected && player.id === hostId && <span>ホスト</span>}
              </span>
            </li>
          ))}
          {free > 0 && <li className="room-player room-player--free">あと{free}人入れます</li>}
        </ul>
        {!online ? <p className="room-wait" role="status">つなぎ直しています…</p>
          : isHost ? (
            <button type="button" className="button-primary room-main" disabled={!canStart}
              onClick={notBack.length > 0 ? () => setAsking(true) : room.start}>
              {present < MIN_PLAYERS ? `あと${MIN_PLAYERS - present}人で出発できます` : `${present}人で出発`}
            </button>
          ) : <p className="room-wait"><span><span className="room-wait__name">{host?.name ?? "ホスト"}</span>さんの<wbr />出発を待っています</span></p>}
        {online && room.refusal && <p className="room-refusal" role="alert">出発できませんでした。参加者を確かめて、もう一度押してください。</p>}
        <div className="room-links">
          <button type="button" className="room-link" onClick={onOpenRules}>遊び方</button>
          <button type="button" className="room-link" onClick={onClose}>ルームを抜ける</button>
        </div>
        {asking && (
          <ConfirmDialog
            title="このまま出発しますか？"
            message={`${absentees}がまだ戻っていません。出発すると、次のゲームには参加できません。`}
            confirmLabel={`${present}人で出発`}
            onConfirm={() => { setAsking(false); room.start(); }}
            onCancel={() => setAsking(false)}
          />
        )}
      </TicketGate>
    </>
  );
}
