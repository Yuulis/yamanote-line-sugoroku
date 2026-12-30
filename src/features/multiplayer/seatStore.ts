import type { StorageLike } from "../game/store/persistence";
import { isRoomCode } from "./protocol";

/** The seat this browser holds: enough to return to it after a reload. */
export interface Seat {
  readonly code: string;
  /** The secret from `joined`. Whoever has it can take the seat. */
  readonly key: string;
}

/** Apart from every single-player save. No "save" in the key: see notices.ts. */
export const SEAT_STORAGE_KEY = "yamanote-line-sugoroku:room:v1";

export function readSeat(storage: StorageLike | null): (Seat & { readonly owner: string | null }) | null {
  try {
    const value: unknown = JSON.parse(storage?.getItem(SEAT_STORAGE_KEY) ?? "null");
    if (typeof value !== "object" || value === null || !("code" in value) || !("key" in value)) return null;
    const { code, key } = value;
    if (typeof code !== "string" || !isRoomCode(code) || typeof key !== "string" || key === "") return null;
    return { code, key, owner: "owner" in value && typeof value.owner === "string" ? value.owner : null };
  } catch {
    return null;
  }
}

/**
 * A seat that cannot be stored lasts until the page closes. `owner` names the
 * connection that sits on it: another tab can take over the same seat.
 */
export function writeSeat(storage: StorageLike | null, { code, key }: Seat, owner: string): void {
  try {
    storage?.setItem(SEAT_STORAGE_KEY, JSON.stringify({ code, key, owner }));
  } catch {
    // Reconnecting within this page does not depend on it.
  }
}

/** Forget this seat. With an `owner`, only while that connection was the last to sit on it. */
export function forgetSeat(storage: StorageLike | null, seat: Seat, owner?: string): void {
  const stored = readSeat(storage);
  if (stored?.key !== seat.key || (owner !== undefined && stored.owner !== owner)) return;
  try {
    storage?.removeItem(SEAT_STORAGE_KEY);
  } catch {
    // The server refuses the key of a seat that is gone.
  }
}
