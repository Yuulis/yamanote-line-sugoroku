import { useId, useLayoutEffect, useRef } from "react";
import type { GameView } from "../gameProtocol";
import type { RoomView } from "../protocol";

interface RaceOverDialogProps {
  readonly game: GameView;
  readonly room: RoomView;
  readonly ownId: number | null;
  readonly onClose: () => void;
}

/** Who went round first, and the own place. The full result screen is Issue #227. */
export function RaceOverDialog({ game, room, ownId, onClose }: RaceOverDialogProps): React.JSX.Element {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const detailId = useId();
  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || dialog.open) return;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  const ranking = game.ranking ?? [];
  const winners = ranking.filter(({ cleared }) => cleared)
    .map(({ playerId }) => playerId === ownId ? "あなた" : `${room.players.find(({ id }) => id === playerId)?.name ?? "ほかの人"}さん`);
  const own = ranking.find(({ playerId }) => playerId === ownId);
  return (
    <dialog ref={dialogRef} className="dialog" aria-labelledby={titleId} aria-describedby={detailId}
      onCancel={(event) => { event.preventDefault(); onClose(); }}>
      <div className="dialog__body">
        <h2 id={titleId} className="dialog__title">{winners.join("と")}が一周しました</h2>
        <p id={detailId}>{own && `あなたは${own.rank}位です。`}</p>
        <div className="dialog__actions">
          <button type="button" className="button-primary" onClick={onClose} autoFocus>タイトルへ</button>
        </div>
      </div>
    </dialog>
  );
}
