import { describe, expect, it } from "vitest";
import type { Match } from "../src/match";
import {
  chooseGoal, createRoom, endGame, hostOf, joinRoom, leaveRoom, readRoom, resumeSeat, returnToLobby, startGame, viewRoom, type RoomRecord,
} from "../src/roomState";

const VERSIONS = { protocol: 1, ruleset: "rules-1", dataVersion: "data-1" };
const ids = (...values: number[]) => new Set(values);

function roomOf(...names: string[]): RoomRecord {
  return names.reduce((record, name, index) => {
    const joined = joinRoom(record, name, `key-${name}`, ids(...Array.from({ length: index }, (_, i) => i + 1)));
    if (!joined.ok) throw new Error(joined.error);
    return joined.record;
  }, createRoom("B2C3D4", 0, VERSIONS));
}

describe("joinRoom", () => {
  it("seats players in order and allows the same name twice", () => {
    expect(roomOf("A", "A").players).toEqual([
      { id: 1, name: "A", key: "key-A", atResult: false }, { id: 2, name: "A", key: "key-A", atResult: false },
    ]);
  });

  it("refuses a fifth player while everybody is connected", () => {
    expect(joinRoom(roomOf("A", "B", "C", "D"), "E", "k", ids(1, 2, 3, 4))).toEqual({ ok: false, error: "room-full" });
  });

  it("gives a full room's newest absent seat away", () => {
    const joined = joinRoom(roomOf("A", "B", "C", "D"), "E", "k", ids(2, 4));
    expect(joined.ok && joined.record.players.map((player) => player.name)).toEqual(["A", "B", "D", "E"]);
    expect(joined.ok && joined.player.id).toBe(5);
  });

  it("keeps absent players while there is room", () => {
    const joined = joinRoom(roomOf("A", "B"), "C", "k", ids());
    expect(joined.ok && joined.record.players).toHaveLength(3);
  });

  it("refuses a bad name and a running game", () => {
    expect(joinRoom(roomOf("A"), " ", "k", ids(1))).toEqual({ ok: false, error: "invalid-name" });
    expect(joinRoom({ ...roomOf("A"), phase: "playing" }, "B", "k", ids(1))).toEqual({ ok: false, error: "already-started" });
  });
});

describe("resumeSeat", () => {
  it("finds the seat of a key, also in a running game", () => {
    const record: RoomRecord = { ...roomOf("A", "B"), phase: "playing" };
    expect(resumeSeat(record, "key-B")).toMatchObject({ ok: true, player: { id: 2 } });
  });

  it("explains why an unknown key has no seat", () => {
    expect(resumeSeat(roomOf("A"), "x")).toEqual({ ok: false, error: "seat-lost" });
    expect(resumeSeat({ ...roomOf("A"), phase: "playing" }, "x")).toEqual({ ok: false, error: "already-started" });
  });
});

describe("host", () => {
  it("is the first connected player and returns to them", () => {
    const record = roomOf("A", "B", "C");
    expect(hostOf(record, ids(1, 2, 3))).toBe(1);
    expect(hostOf(record, ids(2, 3))).toBe(2);
    expect(hostOf(record, ids())).toBeNull();
  });

  it("passes on when the host leaves", () => {
    const left = leaveRoom(roomOf("A", "B"), 1);
    expect(hostOf(left, ids(1, 2))).toBe(2);
  });
});

describe("chooseGoal", () => {
  it("lets the host choose what the next game is played for", () => {
    const chosen = chooseGoal(roomOf("A", "B"), 1, "osaka-loop", ids(1, 2));
    expect(viewRoom(chosen, ids(1, 2)).goal).toBe("osaka-loop");
    const started = startGame(chosen, 1, ids(1, 2));
    expect(started.ok && started.record.goal).toBe("osaka-loop");
  });

  it("changes nothing for anybody else, during a game, or for the same goal", () => {
    const record = roomOf("A", "B");
    expect(record.goal).toBe("yamanote-loop");
    expect(chooseGoal(record, 2, "osaka-loop", ids(1, 2))).toBe(record);
    expect(chooseGoal(record, 1, "yamanote-loop", ids(1, 2))).toBe(record);
    const playing: RoomRecord = { ...record, phase: "playing" };
    expect(chooseGoal(playing, 1, "osaka-loop", ids(1, 2))).toBe(playing);
  });
});

describe("startGame", () => {
  it("starts with the connected players only", () => {
    const started = startGame(roomOf("A", "B", "C"), 1, ids(1, 3));
    expect(started.ok && started.record).toMatchObject({ phase: "playing", players: [{ id: 1 }, { id: 3 }] });
  });

  it("refuses others, a lone host and a second start", () => {
    expect(startGame(roomOf("A", "B"), 2, ids(1, 2))).toEqual({ ok: false, error: "not-host" });
    expect(startGame(roomOf("A", "B"), 1, ids(1))).toEqual({ ok: false, error: "not-enough-players" });
    expect(startGame({ ...roomOf("A", "B"), phase: "playing" }, 1, ids(1, 2))).toEqual({ ok: false, error: "already-started" });
  });
});

describe("another game", () => {
  const over = endGame({ ...roomOf("A", "B", "C"), phase: "playing" }, {} as Match);
  const back = (record: RoomRecord, id: number, now = 500): RoomRecord => {
    const returned = returnToLobby(record, id, now);
    if (!returned.ok) throw new Error(returned.error);
    return returned.record;
  };
  const start = (record: RoomRecord, id: number, connected = ids(1, 2, 3)) => startGame(record, id, connected);

  it("opens the lobby with the first return, for that player only, and starts the room's time anew", () => {
    const lobby = back(over, 2);
    expect(lobby).toMatchObject({ phase: "lobby", createdAt: 500, match: over.match });
    expect(viewRoom(lobby, ids(1, 2, 3)).players.map(({ atResult }) => atResult)).toEqual([true, false, true]);
    expect(back(lobby, 1, 900).createdAt).toBe(500);
    expect(back(lobby, 2, 900)).toBe(lobby);
    expect(returnToLobby({ ...over, phase: "playing" }, 1, 0)).toEqual({ ok: false, error: "already-started" });
  });

  it("is started by the first of those in the lobby, and without the others", () => {
    const one = back(over, 3);
    expect(hostOf(one, ids(1, 2, 3))).toBe(3);
    expect(start(one, 3)).toEqual({ ok: false, error: "not-enough-players" });
    const two = back(one, 2);
    expect(hostOf(two, ids(1, 2, 3))).toBe(2);
    const started = start(two, 2);
    expect(started.ok && started.record).toMatchObject({ phase: "playing", players: [{ id: 2 }, { id: 3 }] });
  });

  it("keeps strangers out until somebody is back, and lets everybody leave the result", () => {
    expect(joinRoom(over, "D", "k", ids(1, 2, 3))).toEqual({ ok: false, error: "already-started" });
    const left = leaveRoom(over, 1);
    expect(left.players.map(({ id }) => id)).toEqual([2, 3]);
    const joined = joinRoom(back(over, 1), "D", "k", ids(1, 2, 3));
    expect(joined.ok && joined.player).toMatchObject({ id: 4, atResult: false });
  });
});

it("never shows a key to other players", () => {
  expect(JSON.stringify(viewRoom(roomOf("A", "B"), ids(1)))).not.toContain("key-");
});

it("ignores rooms of another shape, ruleset or data", () => {
  const record = roomOf("A");
  expect(readRoom(record, VERSIONS)).toBe(record);
  expect(readRoom(undefined, VERSIONS)).toBeNull();
  expect(readRoom({ ...record, schema: 0 }, VERSIONS)).toBeNull();
  expect(readRoom(record, { ...VERSIONS, dataVersion: "data-2" })).toBeNull();
});
