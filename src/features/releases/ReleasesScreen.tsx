import { useLayoutEffect, useRef } from "react";
import { PhraseText } from "../game/components/PhraseText";
import { RELEASE_NOTES, RELEASES_URL, type ReleaseNote, formatReleaseDate, releaseUrl } from "./releaseNotes";

export const RELEASES_TITLE_ID = "releases-title";

const SAVES_KEPT_TEXT = "途中のセーブデータは、そのまま続きから遊べます。";
const SAVES_LOST_TEXT = "ルールが変わったため、前の版で途中だったゲームは続きから遊べません。";

function Release({ note }: { note: ReleaseNote }): React.JSX.Element {
  const headingId = `release-${note.version}`;
  return (
    <section className="releases-screen__release" aria-labelledby={headingId}>
      <p className="releases-screen__meta">
        <span className="releases-screen__version">v{note.version}</span>
        {note.date !== null && <time dateTime={note.date}>{formatReleaseDate(note.date)}</time>}
      </p>
      <h2 id={headingId}><PhraseText text={note.title} /></h2>
      <ul>
        {note.items.map((item) => <li key={item}><PhraseText text={item} /></li>)}
      </ul>
      {note.savesKept !== undefined && (
        <p className={`releases-screen__saves${note.savesKept ? "" : " releases-screen__saves--lost"}`}>
          <PhraseText text={note.savesKept ? SAVES_KEPT_TEXT : SAVES_LOST_TEXT} />
        </p>
      )}
      <a href={releaseUrl(note.version)} target="_blank" rel="noopener noreferrer">v{note.version} の詳細（GitHub）</a>
    </section>
  );
}

/** Title sub-screen: what changed in each version, with links to the GitHub releases. */
export function ReleasesScreen({ onBack }: { onBack: () => void }): React.JSX.Element {
  const headingRef = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => { headingRef.current?.focus({ preventScroll: true }); }, []);
  return (
    <section className="releases-screen" aria-labelledby={RELEASES_TITLE_ID}>
      <header className="title-screen__guide-header">
        <h1 ref={headingRef} id={RELEASES_TITLE_ID} tabIndex={-1}>更新情報</h1>
        <button type="button" onClick={onBack}>タイトルへ戻る</button>
      </header>
      <div className="releases-screen__body" tabIndex={0}>
        {RELEASE_NOTES.map((note) => <Release key={note.version} note={note} />)}
        <p className="releases-screen__all">
          <a href={RELEASES_URL} target="_blank" rel="noopener noreferrer">これより前の更新も見る（GitHub Releases）</a>
        </p>
      </div>
    </section>
  );
}
