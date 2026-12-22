import type { Manifest } from "../../../types/data";
import type { GameState } from "../../../types/network";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { CC_BY_LICENSE_NAME, CC_BY_URL, safeExternalUrl } from "../../map/attribution";
import { MAP_CREDITS } from "../../map/mapConfig";
import type { RailwayNetwork } from "../engine";
import { type SaveLookup, saveProblemMessage } from "../store/persistence";
import type { PresentationResolver } from "../presentationResolver";
import { buildResumePresentation } from "../resumePresentation";
import type { RulesGuideModel } from "../rulesGuide";
import { PhraseText } from "./PhraseText";
import { RulesGuide } from "./RulesGuide";
import { EDITIONS } from "../../editions/registry";
import type { EditionDisplay } from "../../editions/types";
import type { EditionId, EditionRegistry } from "../../editions/types";
import { EditionPicker } from "./EditionPicker";
import { isAnalyticsOptedOut, setAnalyticsOptOut } from "../../analytics/analytics";

type TitleView = "title" | "credits" | "rules";

interface TitleScreenProps {
  manifest: Manifest | null;
  /** Null when the game cannot start (see `unavailableReason`). */
  network: RailwayNetwork | null;
  requiredIds?: ReadonlySet<string>;
  presentation?: PresentationResolver;
  display?: EditionDisplay;
  editions?: EditionRegistry;
  editionId?: EditionId;
  onEditionChange?: (id: EditionId) => void;
  focusPicker?: boolean;
  onPickerFocusRestored?: () => void;
  loading?: boolean;
  /** Show a longer loading message when the initial data request is slow. */
  slowLoading?: boolean;
  /** Reload the page after a load timeout or required-data failure. */
  onReload?: () => void;
  /** Shared rules body; the 遊び方 button is not rendered without it. */
  rulesModel?: RulesGuideModel;
  /** Keep the loading host mounted while the title rules are open. */
  onRulesViewChange?: (open: boolean) => void;
  /** One-shot focus handoff after a loading rules visit. */
  initialTitleFocus?: "rules-trigger";
  onInitialTitleFocusApplied?: () => void;
  saveLookup: SaveLookup | null;
  /** Why the game cannot start (data failed to load); blocks starting. */
  unavailableReason: string | null;
  /** One-off message, e.g. a failed deletion. */
  notice: string | null;
  /** Focus the heading when returning from a game. */
  focusOnMount?: boolean;
  onNewGame: () => void;
  onResume: (game: GameState) => void;
  onDeleteSave: () => void;
}

/** Emitted by `build.license` in vite.config.ts; keep the file names in sync. */
const THIRD_PARTY_LICENSES_URL = `${import.meta.env.BASE_URL}third-party-licenses.txt`;
const PRIVACY_POLICY_URL = `${import.meta.env.BASE_URL}privacy.html`;
const REPOSITORY_URL = "https://github.com/Yuulis/yamanote-line-sugoroku";
const ISSUES_URL = `${REPOSITORY_URL}/issues`;
const X_ACCOUNT = "Yuulis04";
const X_ACCOUNT_URL = `https://x.com/${X_ACCOUNT}`;
const FONT_LICENSE_URL = "https://github.com/Yuulis/yamanote-line-sugoroku/blob/main/brand/OFL.txt";
const NO_REQUIRED_IDS: ReadonlySet<string> = new Set();
const RULES_ID_PREFIX = "title-rules";
const RULES_TITLE_ID = "rules-title";
const MAIN_LABEL_ID: Readonly<Record<TitleView, string>> = {
  title: "game-title",
  credits: "credits-title",
  rules: RULES_TITLE_ID,
};

function SaveSection({
  saveLookup,
  network,
  requiredIds,
  presentation,
  onResume,
  onDeleteSave,
}: Pick<TitleScreenProps, "saveLookup" | "onResume" | "onDeleteSave" | "presentation"> & {
  network: RailwayNetwork;
  requiredIds: ReadonlySet<string>;
}): React.JSX.Element | null {
  if (!saveLookup || saveLookup.kind === "none") return null;
  if (saveLookup.kind === "unavailable") {
    return (
      <p className="title-screen__notice" role="status">
        この環境ではセーブを利用できません。プレイはできますが、ページを閉じると進行は失われます。
      </p>
    );
  }
  if (saveLookup.kind === "invalid") {
    return (
      <div className="title-screen__notice title-screen__notice--error" role="alert">
        <p>{saveProblemMessage(saveLookup.problem)}</p>
        <button type="button" onClick={onDeleteSave}>
          セーブデータを破棄
        </button>
      </div>
    );
  }
  const { game } = saveLookup;
  const resume = buildResumePresentation(game, network, requiredIds, presentation);
  return (
    <div className="title-screen__resume">
      <button type="button" className="button-primary" onClick={() => onResume(game)}>
        <PhraseText text={resume.label} />
      </button>
      <button type="button" className="title-screen__resume-delete" onClick={onDeleteSave}>
        <PhraseText text="セーブを削除" />
      </button>
    </div>
  );
}

export function formatAppVersion(version: string, commit: string, dataVersion?: string): string[] {
  return [`アプリ v${version}（${commit}）`, ...(dataVersion ? [`路線データ ${dataVersion}`] : [])];
}

function Credits({ manifest, onBack }: { manifest: Manifest | null; onBack: () => void }) {
  const dataUrl = manifest ? safeExternalUrl(manifest.source.url) : null;
  const headingRef = useRef<HTMLHeadingElement>(null);
  const [analyticsAllowed, setAnalyticsAllowed] = useState(!isAnalyticsOptedOut());
  useLayoutEffect(() => { headingRef.current?.focus({ preventScroll: true }); }, []);
  return (
    <section className="title-screen__credits title-screen__credits-screen" aria-labelledby="credits-title">
      <h1 ref={headingRef} id="credits-title" tabIndex={-1}>クレジット</h1>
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
        <p><a href={X_ACCOUNT_URL} target="_blank" rel="noopener noreferrer">お問い合わせ（X @{X_ACCOUNT}）</a> / <a href={ISSUES_URL} target="_blank" rel="noopener noreferrer">不具合の報告（GitHub Issues）</a></p>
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
      <section aria-labelledby="credits-version"><h2 id="credits-version">バージョン</h2>
        <p>{formatAppVersion(__APP_VERSION__, __APP_COMMIT__, manifest?.dataVersion).map((line) => <span key={line}>{line}<br /></span>)}</p>
      </section>
      <button type="button" onClick={onBack}>タイトルへ戻る</button>
    </section>
  );
}

/** Rules sub-screen: the host owns the h1 and the scroll container; the body is shared with the in-game dialog. */
function TitleRules({ model, onBack }: { model: RulesGuideModel; onBack: () => void }): React.JSX.Element {
  const headingRef = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => { headingRef.current?.focus({ preventScroll: true }); }, []);
  return (
    <section className="title-screen__rules-screen" aria-labelledby={RULES_TITLE_ID}>
      <h1 ref={headingRef} id={RULES_TITLE_ID} tabIndex={-1}>遊び方</h1>
      <div className="title-screen__rules-body" tabIndex={0}>
        <RulesGuide model={model} idPrefix={RULES_ID_PREFIX} />
      </div>
      <button type="button" onClick={onBack}>タイトルへ戻る</button>
    </section>
  );
}

/** Start screen (spec 6.1): title, rules, start / resume, credits. */
export function TitleScreen(props: TitleScreenProps): React.JSX.Element {
  const { network, presentation, saveLookup, unavailableReason, notice } = props;
  const display = props.display ?? EDITIONS[0]!.display;
  const headingRef = useRef<HTMLHeadingElement>(null);
  const [view, setView] = useState<TitleView>("title");
  const creditsButtonRef = useRef<HTMLButtonElement>(null);
  const rulesButtonRef = useRef<HTMLButtonElement>(null);
  const initialTitleFocusApplied = useRef(false);
  const previousView = useRef<TitleView>("title");
  useEffect(() => {
    if (view === "title") return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (view === "rules") props.onRulesViewChange?.(false);
      setView("title");
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [view, props.onRulesViewChange]);
  useLayoutEffect(() => {
    const returned = view === "title" && previousView.current !== "title";
    if (returned) (previousView.current === "rules" ? rulesButtonRef : creditsButtonRef).current?.focus({ preventScroll: true });
    previousView.current = view;
  }, [view]);
  useLayoutEffect(() => {
    if (props.initialTitleFocus === "rules-trigger" && !initialTitleFocusApplied.current) {
      initialTitleFocusApplied.current = true;
      rulesButtonRef.current?.focus({ preventScroll: true });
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
  const activeView: TitleView = view === "rules" && !props.rulesModel ? "title" : view;
  return (
    <main className="title-screen" aria-labelledby={MAIN_LABEL_ID[activeView]}>
      <div className="title-screen__card">
        {activeView === "credits" ? <Credits manifest={props.manifest} onBack={() => setView("title")} />
          : activeView === "rules" && props.rulesModel ? <TitleRules model={props.rulesModel} onBack={closeRules} /> : <>
        <h1 ref={headingRef} id="game-title" className="title-screen__title" tabIndex={-1}>
          {display.logoUrl
            ? <img className="title-screen__logo" src={display.logoUrl} alt={display.title} width={1200} height={300} />
            : display.title}
        </h1>
        {/* A logo already shows the subtitle, so its text is kept for screen readers only. */}
        <p className={display.logoUrl ? "visually-hidden" : "title-screen__subtitle"}>{display.subtitle}</p>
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
        {!props.loading && display.ruleParagraphs.map((paragraph, paragraphIndex) => (
          <p key={paragraphIndex} className="title-screen__rule">
            {paragraph.map((part, partIndex) => typeof part === "string"
              ? <PhraseText key={partIndex} text={part} />
              : <strong key={partIndex}><PhraseText text={part.strong} /></strong>)}
          </p>
        ))}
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
        {!props.loading && <div className="title-screen__actions">
          {network && (
            <SaveSection
              saveLookup={saveLookup}
              network={network}
              requiredIds={props.requiredIds ?? NO_REQUIRED_IDS}
              presentation={presentation}
              onResume={props.onResume}
              onDeleteSave={props.onDeleteSave}
            />
          )}
          <button
            type="button"
            className={saveLookup?.kind === "valid" ? undefined : "button-primary"}
            onClick={props.onNewGame}
            disabled={!network}
          >
            はじめから
          </button>
        </div>}
        {props.rulesModel && (
          <button ref={rulesButtonRef} type="button" className="title-screen__rules-button title-screen__credits-button" onClick={openRules}>遊び方</button>
        )}
        <button ref={creditsButtonRef} type="button" className="title-screen__credits-button" onClick={() => setView("credits")}>クレジット</button>
        <p className="title-screen__version">v{__APP_VERSION__}</p>
        </>}
      </div>
    </main>
  );
}
