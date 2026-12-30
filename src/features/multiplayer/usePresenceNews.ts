import { useEffect, useRef, useState } from "react";
import { type PresenceNews, presenceNews, type Racer } from "./presence";

const NO_NEWS: readonly PresenceNews[] = [];
/** A page that is only reloaded is back before anybody needs to hear of it. */
const SETTLE_MS = 2000;

/**
 * The latest change among the others, once it has lasted a moment. `gameId`
 * tells one game from the next; null outside of a game. A new `sessionId`, as
 * after a broken line, does not repeat what has been told.
 */
export function usePresenceNews(racers: readonly Racer[], ownId: number | null, gameId: number | null, sessionId: number): readonly PresenceNews[] {
  const [news, setNews] = useState({ sessionId, entries: NO_NEWS });
  const latest = useRef({ racers, sessionId });
  const told = useRef<{ gameId: number; racers: readonly Racer[] } | null>(null);
  const count = useRef(0);
  useEffect(() => { latest.current = { racers, sessionId }; });
  const state = racers.map(({ id, presence }) => `${id}:${presence}`).join();
  useEffect(() => {
    if (gameId === null || ownId === null) {
      told.current = null;
      return;
    }
    const before = told.current;
    if (before?.gameId !== gameId) {
      told.current = { gameId, racers: latest.current.racers };
      return;
    }
    const timer = setTimeout(() => {
      const now = latest.current;
      const fresh = presenceNews(before.racers, now.racers, ownId);
      told.current = { gameId, racers: now.racers };
      if (fresh.length > 0) setNews({ sessionId: now.sessionId, entries: fresh.map((entry) => ({ ...entry, key: String(count.current += 1) })) });
    }, SETTLE_MS);
    return () => clearTimeout(timer);
  }, [state, ownId, gameId]);
  return news.sessionId === sessionId ? news.entries : NO_NEWS;
}
