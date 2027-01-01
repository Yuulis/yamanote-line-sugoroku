import { memo, useLayoutEffect } from "react";
import type { StorageLike } from "../../game/store/persistence";
import { type NetworkForGoal, type RoomControls, useRoom } from "../useRoom";

interface RoomHostProps {
  readonly serverUrl: string;
  readonly dataVersion: string;
  /** Keep its identity. */
  readonly networkFor: NetworkForGoal;
  readonly storage: StorageLike | null;
  /** Called before paint with every state of the room, in order. Keep its identity. */
  readonly onChange: (room: RoomControls) => void;
}

/**
 * Runs the room's hook for the app shell, which cannot call a hook that is
 * still to be loaded. Memoised: the shell renders for every report, and that
 * must not lead to another one.
 */
export const RoomHost = memo(function RoomHost({ serverUrl, dataVersion, networkFor, storage, onChange }: RoomHostProps): null {
  const room = useRoom(serverUrl, dataVersion, networkFor, storage);
  useLayoutEffect(() => onChange(room), [room, onChange]);
  return null;
});
