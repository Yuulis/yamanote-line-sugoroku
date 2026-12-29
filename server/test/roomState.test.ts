import { describe, expect, it } from "vitest";
import {
  createRoom, hostOf, joinRoom, leaveRoom, readRoom, resumeSeat, startGame, viewRoom, type RoomRecord,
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
      { id: 1, name: "A", key: "key-A" }, { id: 2, name: "A", key: "key-A" },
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
    expect(left.ok && hostOf(left.record, ids(1, 2))).toBe(2);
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
