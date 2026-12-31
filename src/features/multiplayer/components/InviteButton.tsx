import { useEffect, useRef, useState } from "react";
import { invitationHash } from "../loadMultiplayer";
import { spacedCode } from "../roomText";

const COPIED_MS = 2500;
const SHARE_PATH = "M12 15V4M8 7.5 12 3.5l4 4M5 12v8h14v-8";
const COPY_PATH = "M9 9h11v11H9zM5 15H4V4h11v1";

function invitationUrl(code: string): string {
  return `${window.location.origin}${window.location.pathname}${invitationHash(code)}`;
}

/** Computers offer sharing too, but there the link is usually pasted into a chat. */
function sharesByTouch(): boolean {
  return typeof navigator.share === "function" && window.matchMedia("(pointer: coarse)").matches;
}

/** Hands the link over by the phone's share sheet or the clipboard; if neither works, shows it to copy by hand. */
export function InviteButton({ code, primary }: { code: string; primary: boolean }): React.JSX.Element {
  const [result, setResult] = useState<"copied" | "failed" | null>(null);
  const [byTouch] = useState(sharesByTouch);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const url = invitationUrl(code);

  const copy = async (): Promise<void> => {
    window.clearTimeout(timer.current);
    try {
      await navigator.clipboard.writeText(url);
      setResult("copied");
      timer.current = window.setTimeout(() => setResult(null), COPIED_MS);
    } catch {
      setResult("failed");
    }
  };
  const invite = async (): Promise<void> => {
    if (!byTouch) return copy();
    try {
      await navigator.share({ title: "山手線すごろく", text: `山手線すごろくで一緒に遊ぼう！ ルームコード ${spacedCode(code)}`, url });
    } catch (error) {
      if (!(error instanceof Error && error.name === "AbortError")) await copy();
    }
  };

  return (
    <div className="room-invite">
      <button type="button" className={primary ? "button-primary" : undefined} onClick={() => void invite()}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d={byTouch ? SHARE_PATH : COPY_PATH} /></svg>
        {result === "copied" ? "コピーしました" : byTouch ? "招待を送る" : <span><span className="room-invite__what">招待</span>リンクをコピー</span>}
      </button>
      <span className="visually-hidden" role="status">{result === "copied" ? "招待リンクをコピーしました" : ""}</span>
      {result === "failed" && (
        <label className="room-field">
          コピーできませんでした。このリンクを送ってください。
          <input type="text" readOnly value={url} onFocus={(event) => event.currentTarget.select()} />
        </label>
      )}
    </div>
  );
}
