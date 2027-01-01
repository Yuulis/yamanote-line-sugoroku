import type { Manifest } from "../../../types/data";
import type { GameState, StationId } from "../../../types/network";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { CC_BY_LICENSE_NAME, CC_BY_URL, safeExternalUrl } from "../../map/attribution";
import { MAP_CREDITS } from "../../map/mapConfig";
import type { RailwayNetwork } from "../engine";
import { type SaveLookup, saveProblemMessage } from "../store/persistence";
import type { PresentationResolver } from "../presentationResolver";
import { buildResumePresentation } from "../resumePresentation";
import { ISSUES_URL, REPOSITORY_URL, X_ACCOUNT, X_ACCOUNT_URL } from "../contactLinks";
import type { RulesGuideModel } from "../rulesGuide";
import { RulesGuide } from "./RulesGuide";
import type { EditionDisplay } from "../../editions/types";
import type { EditionGoal, EditionId, EditionRegistry, GoalId, GoalStart } from "../../editions/types";
import type { GoalProgress } from "../goalModel";
import { EditionPicker } from "./EditionPicker";
import { GoalPicker } from "./GoalPicker";
import { DeleteSaveButton, ResumeButton, TicketGate, TicketRoute } from "./TitleTicket";
import { RECORDS_TITLE_ID, RecordsScreen, type RecordsScreenProps } from "../../records/RecordsScreen";
import { RELEASES_TITLE_ID, ReleasesScreen } from "../../releases/ReleasesScreen";
import { isAnalyticsOptedOut, setAnalyticsOptOut } from "../../analytics/analytics";

type TitleView = "title" | "credits" | "rules" | "records" | "releases";

/** The buttons that every form of the title has, from loading to failed. */
export type TitleTrigger = "rules-trigger" | "credits-trigger" | "releases-trigger" | "together-trigger";

/** The title button in focus, to hand over when the title is mounted anew. */
export function focusedTitleTrigger(): TitleTrigger | undefined {
  const focused = document.activeElement;
  return focused instanceof HTMLElement ? focused.dataset.titleTrigger as TitleTrigger | undefined : undefined;
}

interface TitleScreenProps {
  manifest: Manifest | null;
  /** Null when the game cannot start (see `unavailableReason`). */
  network: RailwayNetwork | null;
  goal?: GoalProgress;
  presentation?: PresentationResolver;
  display?: EditionDisplay;
  editions?: EditionRegistry;
  editionId?: EditionId;
  onEditionChange?: (id: EditionId) => void;
  goals?: readonly EditionGoal[];
  goalId?: GoalId;
  onGoalChange?: (id: GoalId) => void;
  /** The stations to start the goal from, printed as a choice on the ticket. */
  starts?: readonly GoalStart[];
  startId?: StationId;
  onStartChange?: (id: StationId) => void;
  focusPicker?: boolean;
  onPickerFocusRestored?: () => void;
  loading?: boolean;
  /** Show a longer loading message when the initial data request is slow. */
  slowLoading?: boolean;
  /** Reload the page after a load timeout or required-data failure. */
  onReload?: () => void;
  /** Shared rules body; the 遊び方 button is not rendered without it. */
  rulesModel?: RulesGuideModel;
  /** What the 記録 screen shows; its button is not rendered without it. */
  records?: Omit<RecordsScreenProps, "onBack">;
  /** Keep the loading host mounted while the title rules are open. */
  onRulesViewChange?: (open: boolean) => void;
  /** One-shot focus handoff from the title shown while loading. */
  initialTitleFocus?: TitleTrigger;
  onInitialTitleFocusApplied?: () => void;
  saveLookup: SaveLookup | null;
  /** Why the game cannot start (data failed to load); blocks starting. */
  unavailableReason: string | null;
  /** One-off message, e.g. a failed deletion. */
  notice: string | null;
  /** The mounted ticket, so the map can frame the loop beside it; null while rules or credits show. */
  onTicketChange?: (ticket: HTMLElement | null) => void;
  /** Focus the heading when returning from a game. */
  focusOnMount?: boolean;
  onNewGame: () => void;
  /** Playing with others; absent in a build without a room server. */
  together?: {
    /** This browser still has a seat in a room. */
    seated: boolean;
    /** Its code is being fetched. */
    opening: boolean;
    onOpen: () => void;
  };
  onResume: (game: GameState) => void;
  onDeleteSave: () => void;
}

/** Emitted by `build.license` in vite.config.ts; keep the file names in sync. */
const THIRD_PARTY_LICENSES_URL = `${import.meta.env.BASE_URL}third-party-licenses.txt`;
export const PRIVACY_POLICY_URL = `${import.meta.env.BASE_URL}privacy.html`;
const FONT_LICENSE_URL = `${REPOSITORY_URL}/blob/master/brand/OFL.txt`;
const NO_GOAL: GoalProgress = { requiredCount: 0, completedCount: () => 0 };
const RULES_ID_PREFIX = "title-rules";
export const RULES_TITLE_ID = "rules-title";
const MAIN_LABEL_ID: Readonly<Record<TitleView, string>> = {
  title: "game-title",
  credits: "credits-title",
  rules: RULES_TITLE_ID,
  records: RECORDS_TITLE_ID,
  releases: RELEASES_TITLE_ID,
};

/** A save that cannot be resumed: say why, and offer to discard a broken one. */
function SaveProblem({ saveLookup, onDeleteSave }: Pick<TitleScreenProps, "saveLookup" | "onDeleteSave">): React.JSX.Element | null {
  if (saveLookup?.kind === "unavailable") {
    return (
      <p className="title-screen__notice" role="status">
        この環境ではセーブを利用できません。プレイはできますが、ページを閉じると進行は失われます。
      </p>
    );
  }
  if (saveLookup?.kind === "invalid") {
    return (
      <div className="title-screen__notice title-screen__notice--error" role="alert">
        <p>{saveProblemMessage(saveLookup.problem)}</p>
        <button type="button" onClick={onDeleteSave}>
          セーブデータを破棄
        </button>
      </div>
    );
  }
  return null;
}

export function formatAppVersion(version: string, commit: string, dataVersion?: string): string[] {
  return [`アプリ v${version}（${commit}）`, ...(dataVersion ? [`路線データ ${dataVersion}`] : [])];
}

function Credits({ manifest, onBack, onOpenReleases }: { manifest: Manifest | null; onBack: () => void; onOpenReleases: () => void }) {
  const dataUrl = manifest ? safeExternalUrl(manifest.source.url) : null;
  const headingRef = useRef<HTMLHeadingElement>(null);
  const [analyticsAllowed, setAnalyticsAllowed] = useState(!isAnalyticsOptedOut());
  useLayoutEffect(() => { headingRef.current?.focus({ preventScroll: true }); }, []);
  return (
    <section className="title-screen__credits title-screen__credits-screen" aria-labelledby="credits-title">
      <header className="title-screen__guide-header">
        <h1 ref={headingRef} id="credits-title" tabIndex={-1}>クレジット</h1>
        <button type="button" onClick={onBack}>タイトルへ戻る</button>
      </header>
      <div className="title-screen__credits-body">
        <section aria-labelledby="credits-about"><h2 id="credits-about">このゲームについて</h2>
          <p>本作は非公式の個人制作ゲームで、各鉄道事業者・国土交通省とは関係ありません。</p>
          <p>無料で遊べ、すべての処理はお使いのブラウザー内で行われます。</p>
        </section>
        <section aria-labelledby="credits-sources"><h2 id="credits-sources">出典・ライセンス</h2>
        <ul>
          {manifest && (
            <li>
              鉄道データ:{" "}
              {dataUrl ? (
                <a href={dataUrl} target="_blank" rel="noopener noreferrer">
                  {manifest.source.attribution}
                </a>
              ) : (
                manifest.source.attribution
              )}
              （
              {manifest.source.license === CC_BY_LICENSE_NAME ? (
                <a href={CC_BY_URL} target="_blank" rel="noopener noreferrer">
                  {manifest.source.license}
                </a>
              ) : (
                manifest.source.license
              )}
              、基準日 {manifest.source.baseDate}）
            </li>
          )}
          <li>
            背景地図:{" "}
            {MAP_CREDITS.map((credit, index) => (
              <span key={credit.url}>
                {index > 0 && " / "}
                <a href={credit.url} target="_blank" rel="noopener noreferrer">
                  {credit.label}
                </a>
              </span>
            ))}
          </li>
          <li>
            <a href={THIRD_PARTY_LICENSES_URL} target="_blank" rel="noopener noreferrer">
              使用ライブラリのライセンス
            </a>
          </li>
          <li><a href={FONT_LICENSE_URL} target="_blank" rel="noopener noreferrer">ロゴ書体: Zen Maru Gothic（SIL Open Font License 1.1）</a></li>
        </ul>
        </section>
        <section aria-labelledby="credits-contact"><h2 id="credits-contact">ソースコード・お問い合わせ</h2>
          <p><a href={X_ACCOUNT_URL} target="_blank" rel="noopener noreferrer">お問い合わせ（X @{X_ACCOUNT}）</a><span className="title-screen__credits-separator"> / </span><a href={ISSUES_URL} target="_blank" rel="noopener noreferrer">不具合の報告（GitHub Issues）</a></p>
          <p><a href={REPOSITORY_URL} target="_blank" rel="noopener noreferrer">ソースコード（GitHub）</a></p>
        </section>
        <section aria-labelledby="credits-privacy"><h2 id="credits-privacy">プライバシー</h2>
          <p><a href={PRIVACY_POLICY_URL}>プライバシーポリシー</a></p>
          <label><input type="checkbox" checked={analyticsAllowed} onChange={(event) => {
            const allowed = event.currentTarget.checked;
            setAnalyticsAllowed(allowed);
            setAnalyticsOptOut(!allowed);
          }} /> アクセス解析を許可する</label>
        </section>
        <section className="title-screen__credits-version" aria-labelledby="credits-version"><h2 id="credits-version">バージョン</h2>
          <p>{formatAppVersion(__APP_VERSION__, __APP_COMMIT__, manifest?.dataVersion).map((line) => <span key={line}>{line}<br /></span>)}</p>
          <button type="button" className="title-screen__credits-releases" onClick={onOpenReleases}>更新情報</button>
        </section>
      </div>
    </section>
  );
}

/** Rules sub-screen: the host owns the h1 and the scroll container; the body is shared with the in-game dialog. */
export function TitleRules({ model, onBack, backLabel = "タイトルへ戻る" }: { model: RulesGuideModel; onBack: () => void; backLabel?: string }): React.JSX.Element {
  const headingRef = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => { headingRef.current?.focus({ preventScroll: true }); }, []);
  return (
    <section className="title-screen__rules-screen" aria-labelledby={RULES_TITLE_ID}>
      <header className="title-screen__guide-header">
        <h1 ref={headingRef} id={RULES_TITLE_ID} tabIndex={-1}>遊び方</h1>
        <button type="button" onClick={onBack}>{backLabel}</button>
      </header>
      <div className="title-screen__rules-body" tabIndex={0}>
        <RulesGuide model={model} idPrefix={RULES_ID_PREFIX} />
      </div>
    </section>
  );
}

/** Start screen (spec 6.1): a ticket over the live map with start / resume, rules, credits. */
export function TitleScreen(props: TitleScreenProps): React.JSX.Element {
  const { network, presentation, saveLookup, unavailableReason, notice, together } = props;
  const headingRef = useRef<HTMLHeadingElement>(null);
  const [view, setView] = useState<TitleView>("title");
  const creditsButtonRef = useRef<HTMLButtonElement>(null);
  const rulesButtonRef = useRef<HTMLButtonElement>(null);
  const recordsButtonRef = useRef<HTMLButtonElement>(null);
  const releasesButtonRef = useRef<HTMLButtonElement>(null);
  const togetherButtonRef = useRef<HTMLButtonElement>(null);
  /** The title button that led to 更新情報: the credits open it too, and short landscape hides its own button. */
  const releasesOpenerRef = useRef(releasesButtonRef);
  const initialTitleFocusApplied = useRef(false);
  const previousView = useRef<TitleView>("title");
  useEffect(() => {
    if (view === "title") return;
    const onKeyDown = (event: KeyboardEvent) => {
      // Escape on an open confirmation closes that alone.
      if (event.key !== "Escape" || document.querySelector("dialog[open]")) return;
      if (view === "rules") props.onRulesViewChange?.(false);
      setView("title");
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [view, props.onRulesViewChange]);
  useLayoutEffect(() => {
    const returned = view === "title" && previousView.current !== "title";
    if (returned) {
      const opener = { rules: rulesButtonRef, records: recordsButtonRef, credits: creditsButtonRef, releases: releasesOpenerRef.current }[previousView.current as Exclude<TitleView, "title">];
      opener.current?.focus({ preventScroll: true });
    }
    previousView.current = view;
  }, [view]);
  useLayoutEffect(() => {
    if (props.initialTitleFocus && !initialTitleFocusApplied.current) {
      initialTitleFocusApplied.current = true;
      const trigger = { "rules-trigger": rulesButtonRef, "credits-trigger": creditsButtonRef, "releases-trigger": releasesButtonRef, "together-trigger": togetherButtonRef }[props.initialTitleFocus];
      trigger.current?.focus({ preventScroll: true });
      props.onInitialTitleFocusApplied?.();
      return;
    }
    if (initialTitleFocusApplied.current) return;
    if (props.focusOnMount) headingRef.current?.focus({ preventScroll: true });
  }, [props.focusOnMount, props.initialTitleFocus, props.onInitialTitleFocusApplied]);
  const openRules = (): void => {
    props.onRulesViewChange?.(true);
    setView("rules");
  };
  const closeRules = (): void => {
    props.onRulesViewChange?.(false);
    setView("title");
  };
  const openReleases = (opener: typeof releasesButtonRef): void => {
    releasesOpenerRef.current = opener;
    setView("releases");
  };
  const savedGame = network && saveLookup?.kind === "valid" ? saveLookup.game : null;
  const resume = network && savedGame
    ? buildResumePresentation(savedGame, network, props.goal ?? NO_GOAL, presentation)
    : null;
  const activeView: TitleView = (view === "rules" && !props.rulesModel) || (view === "records" && !props.records) ? "title" : view;
  return (
    <main className={`title-screen title-screen--${activeView === "title" ? "ticket" : "guide"}`} aria-labelledby={MAIN_LABEL_ID[activeView]}>
      {activeView === "credits" ? (
        <div className="title-screen__card"><Credits manifest={props.manifest} onBack={() => setView("title")} onOpenReleases={() => openReleases(creditsButtonRef)} /></div>
      ) : activeView === "rules" && props.rulesModel ? (
        <div className="title-screen__card"><TitleRules model={props.rulesModel} onBack={closeRules} /></div>
      ) : activeView === "records" && props.records ? (
        <div className="title-screen__card"><RecordsScreen {...props.records} onBack={() => setView("title")} /></div>
      ) : activeView === "releases" ? (
        <div className="title-screen__card"><ReleasesScreen onBack={() => setView("title")} /></div>
      ) : (
        <div ref={props.onTicketChange} className="title-ticket">
          <TicketRoute display={props.display} headingRef={headingRef}
            start={props.starts && props.startId && props.onStartChange
              ? { starts: props.starts, value: props.startId, onChange: props.onStartChange, disabled: props.loading } : undefined}>
            {props.goals && props.goalId && props.onGoalChange && (
              // The screen is mounted anew once the data is in, which would close an open list.
              <GoalPicker goals={props.goals} value={props.goalId} onChange={props.onGoalChange} disabled={props.loading} />
            )}
          </TicketRoute>
          <TicketGate>
            {props.editions && props.editionId && props.onEditionChange && (
              <EditionPicker
                editions={props.editions}
                value={props.editionId}
                onChange={props.onEditionChange}
                focusOnMount={!props.loading && props.focusPicker}
                onFocusRestored={props.onPickerFocusRestored}
              />
            )}
            {props.loading && (
              <p className="title-screen__loading" role="status">
                {props.slowLoading ? "大きなデータを読み込んでいます…" : "読み込み中…"}
              </p>
            )}
            {unavailableReason && (
              <div className="title-screen__notice title-screen__notice--error">
                <p role="alert">ゲームを開始できません: {unavailableReason}</p>
                {props.onReload && (
                  <button type="button" onClick={props.onReload}>
                    再読み込み
                  </button>
                )}
              </div>
            )}
            {notice && (
              <p className="title-screen__notice" role="status">
                {notice}
              </p>
            )}
            {!props.loading && <>
              {network && <SaveProblem saveLookup={saveLookup} onDeleteSave={props.onDeleteSave} />}
              {savedGame && resume && <ResumeButton resume={resume} onClick={() => props.onResume(savedGame)} />}
              <div className={`title-ticket__starts${resume ? " title-ticket__starts--resumable" : ""}`}>
                <button
                  type="button"
                  className={`title-ticket__new-game${resume ? "" : " button-primary"}`}
                  onClick={props.onNewGame}
                  disabled={!network}
                >
                  はじめから
                </button>
                {together && (
                  <button ref={togetherButtonRef} data-title-trigger="together-trigger" type="button"
                    className="title-ticket__together" aria-disabled={together.opening}
                    onClick={together.opening ? undefined : together.onOpen}>
                    {together.opening ? "準備中…" : together.seated ? "ルームに戻る" : "みんなで遊ぶ"}
                    {!together.opening && !together.seated && <span> 2〜4人</span>}
                  </button>
                )}
              </div>
            </>}
            <div className="title-ticket__guides">
              {props.rulesModel && <button ref={rulesButtonRef} data-title-trigger="rules-trigger" type="button" onClick={openRules}>遊び方</button>}
              {props.records && <button ref={recordsButtonRef} type="button" onClick={() => setView("records")}>記録</button>}
              <button ref={creditsButtonRef} data-title-trigger="credits-trigger" type="button" onClick={() => setView("credits")}>クレジット</button>
            </div>
            {!props.loading && resume && <DeleteSaveButton onClick={props.onDeleteSave} />}
            <button ref={releasesButtonRef} data-title-trigger="releases-trigger" type="button" className="title-ticket__version" onClick={() => openReleases(releasesButtonRef)}>
              v{__APP_VERSION__} <span>更新情報</span>
            </button>
          </TicketGate>
        </div>
      )}
    </main>
  );
}
