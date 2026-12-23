import type { SaveWriteResult } from "../store/persistence";
import { SaveStatusPopover } from "./SaveStatusPopover";

/** Shown on the phone float, which has no room for the reason; the menu carries the full message there. */
const SHORT_WARNING = "保存できていません";

export function isSaveWarning(status: SaveWriteResult | null): boolean {
  return status === "failed" || status === "unavailable";
}

function SaveIcon({ warning = false }: { warning?: boolean }): React.JSX.Element {
  return (
    <svg className="game-panel__save-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d={warning ? "M12 3 1.8 21h20.4L12 3Zm0 5.3v6.2m0 3.1v.1" : "m4.5 12.5 5 5L20 7"}
        fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** Panel warning while the game cannot be saved. */
export function SaveWarning({ message, compact = false }: { message: string; compact?: boolean }): React.JSX.Element {
  return (
    <p className="game-panel__save game-panel__save--warning">
      <SaveIcon warning />
      {compact ? <><span aria-hidden="true">{SHORT_WARNING}</span><span className="visually-hidden">セーブ: {message}</span></>
        : <span>セーブ: {message}</span>}
    </p>
  );
}

/** Save state in the menu. A saved game explains itself in a popover; the warning states stay plain text. */
export function SaveStatusLine({ status, message }: { status: SaveWriteResult | null; message: string }): React.JSX.Element {
  if (status !== "saved") {
    return <p className={isSaveWarning(status) ? "game-menu__save-detail" : "game-panel__save"}>セーブ: {message}</p>;
  }
  return (
    <SaveStatusPopover status={status}
      wrapper={(trigger) => <p className="game-panel__save" title={`セーブ: ${message}`}>{trigger}</p>}>
      <SaveIcon /><span>セーブ: {message}</span>
    </SaveStatusPopover>
  );
}
