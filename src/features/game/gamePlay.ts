import type { ItemRollDecision, ItemTurnCommand } from "../../types/network";
import type { GameSession, MoveAnimation } from "./gameSession";
import type { ItemSessionView } from "./itemSession";
import type { SaveAttempt } from "./saveNotice";
import type { SaveWriteResult } from "./store/persistence";

/**
 * A running game as the play screen sees it: the state to show and the actions
 * to offer, whoever decides the results.
 */
export interface GamePlay {
  /** Null while no game is on screen. */
  readonly session: GameSession | null;
  readonly itemView: ItemSessionView | null;
  /** Answer the turn with the chosen ticket, if any. */
  readonly roll: () => void;
  /**
   * The latest turn whose die became ready to be shown in this session, or
   * null before the first one, for a game whose results arrive some time after
   * `roll`, or without it. Undefined when `roll` itself decides the turn: its
   * presentation then starts with the press.
   */
  readonly startedTurn?: number | null;
  /** The others wait for this long while a turn is shown; a longer ride is sped up to fit. Absent without others. */
  readonly presentationLimitMs?: number;
  readonly editItemDraft: (command: ItemTurnCommand) => void;
  readonly adjustItemRoll: (decision: ItemRollDecision | null) => void;
  readonly discardItem: (instanceId: string) => void;
  readonly finishAnimation: (animation: MoveAnimation) => void;
  /** Result of saving the current committed state; null before the first save, or when the game is not saved here. */
  readonly saveStatus: SaveWriteResult | null;
  /** Latest distinct save write (it may belong to an earlier session); null as `saveStatus`. */
  readonly saveAttempt: SaveAttempt | null;
}
