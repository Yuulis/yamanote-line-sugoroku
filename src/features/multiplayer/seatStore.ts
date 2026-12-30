import type { StorageLike } from "../game/store/persistence";
import { SEAT_STORAGE_KEY } from "./loadMultiplayer";
import { isRoomCode } from "./protocol";

/** The seat this browser holds: enough to return to it after a reload. */
export interface Seat {
  readonly code: string;
  /** The secret from `joined`. Whoever has it can take the seat. */
  readonly key: string;
}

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

/** Whether another connection, in another tab, has sat down on this seat since. */
export function isSeatTaken(storage: StorageLike | null, seat: Seat, owner: string): boolean {
  const stored = readSeat(storage);
  return stored?.key === seat.key && stored.owner !== owner;
}

/** Forget this seat. With an `owner`, only while that connection was the last to sit on it. */
export function forgetSeat(storage: StorageLike | null, seat: Seat, owner?: string): void {
  if (readSeat(storage)?.key !== seat.key || (owner !== undefined && isSeatTaken(storage, seat, owner))) return;
  try {
    storage?.removeItem(SEAT_STORAGE_KEY);
  } catch {
    // The server refuses the key of a seat that is gone.
  }
}
