import type { ToastInput } from "../toastQueue";
import { ItemIcon } from "./ItemIcon";
import { PhraseText } from "./PhraseText";

const TOAST_ICON_SIZE = 32;

function MilestoneFlag(): React.JSX.Element {
  return <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
    <path d="M6 21V4h11l-2.5 4 2.5 4H6" />
  </svg>;
}

interface ToastHostProps {
  toasts: readonly ToastInput[];
  reducedMotion: boolean;
}

export function ToastHost({ toasts, reducedMotion }: ToastHostProps): React.JSX.Element {
  return (
    <div className="toast-host" aria-hidden="true">
      {toasts.map((toast) => (
        <div
          className={`toast-host__toast toast-host__toast--${toast.tone}${toast.kind === "notice" ? " toast-host__toast--notice" : ""}${toast.sticky ? " toast-host__toast--sticky" : ""}${reducedMotion ? "" : " toast-host__toast--motion"}`}
          key={toast.key}
        >
          {toast.itemKind ? <span className="toast-host__icon"><ItemIcon kind={toast.itemKind} size={TOAST_ICON_SIZE} /></span> : null}
          {toast.milestone ? <span className="toast-host__icon toast-host__icon--milestone"><MilestoneFlag /></span> : null}
          <span className="toast-host__text">
            <span className="toast-host__title">{toast.kind === "notice" ? <PhraseText text={toast.text} /> : toast.text}</span>
            {toast.detail ? <span className="toast-host__detail"><PhraseText text={toast.detail} /></span> : null}
          </span>
        </div>
      ))}
    </div>
  );
}
