import type { StorageLike } from "../game/store/persistence";

/**
 * The only door from the app into multiplayer. Import nothing else from this
 * directory at run time: the rest is fetched when somebody plays together, so
 * that playing alone neither loads it nor depends on the server.
 */

/** The room server of this build, or null when it has none and multiplayer is not offered. */
export function roomServerUrl(value: string | undefined = import.meta.env.VITE_ROOM_SERVER_URL): string | null {
  if (!value) return null;
  try {
    const { protocol, origin } = new URL(value);
    return protocol === "https:" || protocol === "http:" ? origin : null;
  } catch {
    return null;
  }
}

/** Apart from every single-player save. No "save" in the key: see notices.ts. */
export const SEAT_STORAGE_KEY = "yamanote-line-sugoroku:room:v1";

/** Whether this browser may still have a seat in a room. Only the server knows whether the room is still there. */
export function mayHoldSeat(storage: StorageLike | null): boolean {
  try {
    return storage?.getItem(SEAT_STORAGE_KEY) != null;
  } catch {
    return false;
  }
}

/** In the fragment, which browsers send to no server. */
const INVITATION_PREFIX = "#room=";

export function invitationHash(code: string): string {
  return `${INVITATION_PREFIX}${code}`;
}

/** The code in the address as it was sent, still to be checked; null without an invitation. */
export function invitedCode(hash: string): string | null {
  return hash.startsWith(INVITATION_PREFIX) ? hash.slice(INVITATION_PREFIX.length) : null;
}

export function loadMultiplayer(): Promise<typeof import("./index")> {
  return import("./index");
}
