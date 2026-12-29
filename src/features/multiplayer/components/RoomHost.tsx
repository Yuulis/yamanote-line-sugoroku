import { memo, useLayoutEffect } from "react";
import type { RailwayNetwork } from "../../game/engine";
import type { StorageLike } from "../../game/store/persistence";
import { type RoomControls, useRoom } from "../useRoom";

interface RoomHostProps {
  readonly serverUrl: string;
  readonly network: RailwayNetwork;
  readonly storage: StorageLike | null;
  /** Called before paint with every state of the room, in order. Keep its identity. */
  readonly onChange: (room: RoomControls) => void;
}

/**
 * Runs the room's hook for the app shell, which cannot call a hook that is
 * still to be loaded. Memoised: the shell renders for every report, and that
 * must not lead to another one.
 */
export const RoomHost = memo(function RoomHost({ serverUrl, network, storage, onChange }: RoomHostProps): null {
  const room = useRoom(serverUrl, network, storage);
  useLayoutEffect(() => onChange(room), [room, onChange]);
  return null;
});
