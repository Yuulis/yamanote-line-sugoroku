import { useCallback, useEffect, useRef, useState } from "react";
import { LOOP_GOAL_ID } from "../features/editions/goalIds";
import type { GoalId } from "../features/editions/types";
import type { StorageLike } from "../features/game/store/persistence";
import type { NetworkForGoal, RoomControls } from "../features/multiplayer";
import { invitedCode, loadMultiplayer, mayHoldSeat, roomServerUrl } from "../features/multiplayer/loadMultiplayer";
import type { RoomEntry } from "../features/multiplayer/roomEntry";

type MultiplayerModule = typeof import("../features/multiplayer");

const MENU: RoomEntry = { kind: "menu" };

interface MultiplayerOptions {
  readonly dataVersion: string;
  readonly networkFor: NetworkForGoal;
  readonly storage: StorageLike | null;
  /** The room screens are about to open, whether by a button or by an invitation. */
  readonly onOpen: () => void;
  /**
   * What the screens are to show in place of the goal the player chose alone; null once the room screens
   * are closed. Called together with the change of the room, so that both are drawn at once.
   */
  readonly onGoal: (goal: GoalId | null) => void;
  readonly onLoadFailed: () => void;
  /** A game begins or goes on; the ticket is still on screen. */
  readonly onEnterGame: () => void;
}

function dropInvitation(): void {
  if (invitedCode(window.location.hash) === null) return;
  window.history.replaceState(window.history.state, "", `${window.location.pathname}${window.location.search}`);
}

/**
 * Playing with others, as the app shell sees it. Until the player asks for it,
 * nothing is fetched and no server is contacted.
 */
export function useMultiplayer({ dataVersion, networkFor, storage, onOpen, onGoal, onLoadFailed, onEnterGame }: MultiplayerOptions) {
  const [serverUrl] = useState(() => roomServerUrl());
  const [module, setModule] = useState<MultiplayerModule | null>(null);
  const [room, setRoom] = useState<RoomControls | null>(null);
  /** Non-null from opening the room screens until the way back to the title, the game included. */
  const [entry, setEntry] = useState<RoomEntry | null>(null);
  const entryRef = useRef(entry);
  entryRef.current = entry;
  const roomRef = useRef<RoomControls | null>(null);
  const callbacks = useRef({ onOpen, onGoal, onLoadFailed, onEnterGame });
  callbacks.current = { onOpen, onGoal, onLoadFailed, onEnterGame };

  const open = useCallback((next: RoomEntry): void => {
    callbacks.current.onOpen();
    // Until the room says what it plays for. While the code is still on its way, the title stays as it is.
    if (roomRef.current) callbacks.current.onGoal(LOOP_GOAL_ID);
    roomRef.current?.leave(); // Whatever became of an earlier room is not about this one.
    setEntry(next);
    loadMultiplayer().then(setModule, () => {
      setEntry(null);
      callbacks.current.onGoal(null);
      callbacks.current.onLoadFailed();
    });
  }, []);
  const close = useCallback((): void => {
    dropInvitation();
    roomRef.current?.leave();
    setEntry(null);
    callbacks.current.onGoal(null);
  }, []);
  /** The player went on with something else while the code was on its way. */
  const cancelOpening = useCallback((): void => {
    setEntry(null);
    callbacks.current.onGoal(null);
  }, []);
  const showMenu = useCallback((): void => {
    dropInvitation();
    setEntry(MENU);
    callbacks.current.onGoal(LOOP_GOAL_ID);
  }, []);

  // An invitation can also be opened in a tab that already shows the app.
  useEffect(() => {
    if (serverUrl === null) return;
    const follow = (): void => {
      const code = invitedCode(window.location.hash);
      if (code === null) return;
      if (roomRef.current?.room) dropInvitation();
      else open({ kind: "invited", code });
    };
    follow();
    window.addEventListener("hashchange", follow);
    return () => window.removeEventListener("hashchange", follow);
  }, [serverUrl, open]);

  const handleRoom = useCallback((next: RoomControls): void => {
    const before = roomRef.current;
    roomRef.current = next;
    if (next.room) dropInvitation();
    const goal = next.goal ?? (before ? null : LOOP_GOAL_ID);
    if (goal !== null && entryRef.current) callbacks.current.onGoal(goal);
    if (next.play.session && !before?.play.session) callbacks.current.onEnterGame();
    setRoom(next);
  }, []);

  // Once for each wish to return: a room that ends later must not be entered again.
  const returned = useRef<RoomEntry | null>(null);
  useEffect(() => {
    if (entry?.kind !== "return" || !module || !room || returned.current === entry) return;
    returned.current = entry;
    const seat = module.readSeat(storage);
    if (seat) room.resume(seat);
    else setEntry(MENU);
  }, [entry, module, room, storage]);

  return {
    module,
    room,
    entry,
    ready: entry !== null && module !== null && room !== null,
    playing: entry !== null && room?.play.session != null,
    /** What the title offers; undefined without a room server. */
    together: serverUrl === null ? undefined : {
      seated: mayHoldSeat(storage),
      opening: entry !== null,
      onOpen: () => open(mayHoldSeat(storage) ? { kind: "return" } : MENU),
    },
    host: module && serverUrl !== null
      ? <module.RoomHost serverUrl={serverUrl} dataVersion={dataVersion} networkFor={networkFor} storage={storage} onChange={handleRoom} /> : null,
    cancelOpening,
    close,
    showMenu,
  };
}
