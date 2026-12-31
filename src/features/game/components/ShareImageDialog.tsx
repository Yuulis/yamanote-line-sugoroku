import { type MouseEvent, useId, useLayoutEffect, useRef } from "react";
import { PhraseText } from "./PhraseText";

interface ShareImageDialogProps {
  readonly imageUrl: string;
  /** Copies the image and opens X, both within this click. */
  readonly onContinue: () => void;
  readonly onCancel: () => void;
}

function pasteText(): string {
  const byTouch = typeof window.matchMedia === "function" && window.matchMedia("(pointer: coarse)").matches;
  if (byTouch) return "投稿の入力欄を長押しして、画像を貼り付けます。";
  return `投稿の入力欄で ${/Mac/.test(navigator.platform) ? "⌘V" : "Ctrl+V"} を押して、画像を貼り付けます。`;
}

/** X takes no picture from a link, so the player has to paste it. Said before X covers this page. */
export function ShareImageDialog({ imageUrl, onContinue, onCancel }: ShareImageDialogProps): React.JSX.Element {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const continueRef = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  const stepsId = useId();

  // As in ConfirmDialog: open before paint, and hand the focus back while the node is still attached.
  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || dialog.open) return;
    const opener = document.activeElement;
    dialog.showModal();
    continueRef.current?.focus();
    return () => {
      dialog.close();
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus({ preventScroll: true });
    };
  }, []);

  return (
    <dialog
      ref={dialogRef}
      className="dialog share-image"
      aria-labelledby={titleId}
      aria-describedby={stepsId}
      onCancel={(event) => { event.preventDefault(); onCancel(); }}
      onClick={(event: MouseEvent<HTMLDialogElement>) => { if (event.target === event.currentTarget) onCancel(); }}
    >
      <div className="dialog__body">
        <h2 id={titleId} className="dialog__title">画像つきでXに投稿</h2>
        <img className="share-image__preview" src={imageUrl} alt="投稿する画像" width={1200} height={675} />
        <ol id={stepsId} className="share-image__steps">
          <li><PhraseText text="下のボタンで画像をコピーして、Xの投稿画面を開きます。" /></li>
          <li><PhraseText text={pasteText()} /></li>
        </ol>
        <div className="dialog__actions">
          <button type="button" onClick={onCancel}>キャンセル</button>
          <button ref={continueRef} type="button" className="button-primary" onClick={onContinue}>画像をコピーしてXを開く</button>
        </div>
      </div>
    </dialog>
  );
}
