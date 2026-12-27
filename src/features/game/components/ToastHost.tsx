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

function Medal(): React.JSX.Element {
  return <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
    <circle cx="12" cy="15" r="6" /><path d="M8.5 9.5 5 3M15.5 9.5 19 3M10 15l1.5 1.5L14 13.5" />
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
          {toast.achievement ? <span className="toast-host__icon toast-host__icon--milestone"><Medal /></span> : null}
          <span className="toast-host__text">
            <span className="toast-host__title">{toast.kind === "notice" ? <PhraseText text={toast.text} /> : toast.text}</span>
            {toast.detail ? <span className="toast-host__detail"><PhraseText text={toast.detail} /></span> : null}
          </span>
        </div>
      ))}
    </div>
  );
}
