import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { RailwayNetwork, SavedGameState } from "../game/engine";
import type { PresentationResolver } from "../game/presentationResolver";
import type { StorageLike } from "../game/store/persistence";
import { eraseRecords, type PlayerRecords, recordClear } from "./playerRecords";
import { readRecords, writeRecords } from "./recordsStore";

export interface PlayerRecordsControls {
  readonly records: PlayerRecords;
  /** False when this browser does not keep the records shown; they last until the page closes. */
  readonly kept: boolean;
  /** Erase everything; false when storage refused. */
  readonly erase: () => boolean;
}

interface Snapshot {
  readonly records: PlayerRecords;
  readonly kept: boolean;
  /** False when storage cannot be used, or holds records of a later app version. */
  readonly writable: boolean;
}

function load(storage: StorageLike | null): Snapshot {
  const { records, status } = readRecords(storage);
  const writable = status !== "unavailable" && status !== "newer";
  return { records, kept: writable, writable };
}

function localDate(now: Date): string {
  const [month, day] = [now.getMonth() + 1, now.getDate()].map((part) => String(part).padStart(2, "0"));
  return `${now.getFullYear()}-${month}-${day}`;
}

/**
 * Owns the records and adds `game` once it is cleared. Pass the game on screen
 * or the save offered on the title, so a clear saved by an earlier version counts too.
 */
export function usePlayerRecords(
  storage: StorageLike | null,
  bestKey: string,
  game: SavedGameState | null,
  network: RailwayNetwork,
  presentation: PresentationResolver,
): PlayerRecordsControls {
  const [snapshot, setSnapshot] = useState<Snapshot>(() => load(storage));
  const latest = useRef(snapshot);

  // Another tab may have written meanwhile, so a change starts from storage, unless storage missed the last one.
  const base = useCallback((): Snapshot => {
    if (!latest.current.kept) return latest.current;
    const stored = load(storage);
    return stored.writable ? stored : { ...latest.current, kept: false, writable: false };
  }, [storage]);
  const publish = useCallback((next: Snapshot): void => {
    latest.current = next;
    setSnapshot(next);
  }, []);

  useEffect(() => {
    if (game?.status !== "completed") return;
    const before = base();
    const records = recordClear(before.records, bestKey, game, { network, presentation, date: localDate(new Date()) });
    const kept = records === before.records ? before.kept
      : before.writable && writeRecords(storage, records) === "saved";
    publish({ ...before, records, kept });
  }, [game, bestKey, storage, network, presentation, base, publish]);

  const erase = useCallback((): boolean => {
    const before = base();
    const records = eraseRecords(before.records);
    if (before.writable && writeRecords(storage, records) !== "saved") return false;
    publish({ ...before, records, kept: before.writable });
    return true;
  }, [storage, base, publish]);
  return useMemo(() => ({ records: snapshot.records, kept: snapshot.kept, erase }), [snapshot, erase]);
}
