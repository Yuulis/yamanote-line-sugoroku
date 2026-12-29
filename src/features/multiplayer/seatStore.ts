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

export function readSeat(storage: StorageLike | null): Seat | null {
  try {
    const value: unknown = JSON.parse(storage?.getItem(SEAT_STORAGE_KEY) ?? "null");
    if (typeof value !== "object" || value === null || !("code" in value) || !("key" in value)) return null;
    const { code, key } = value;
    return typeof code === "string" && isRoomCode(code) && typeof key === "string" && key !== "" ? { code, key } : null;
  } catch {
    return null;
  }
}

/** A seat that cannot be stored lasts until the page closes. */
export function writeSeat(storage: StorageLike | null, { code, key }: Seat): void {
  try {
    storage?.setItem(SEAT_STORAGE_KEY, JSON.stringify({ code, key }));
  } catch {
    // Reconnecting within this page does not depend on it.
  }
}

/** Forget this seat, but not one that another tab has taken since. */
export function forgetSeat(storage: StorageLike | null, seat: Seat): void {
  if (readSeat(storage)?.key !== seat.key) return;
  try {
    storage?.removeItem(SEAT_STORAGE_KEY);
  } catch {
    // The server refuses the key of a seat that is gone.
  }
}
