import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RoomConnection } from "../../src/features/multiplayer/roomConnection";
import { createRoom, roomSocketUrl } from "../../src/features/multiplayer/roomServer";
import { roomServerUrl } from "../../src/features/multiplayer/loadMultiplayer";
import { SEAT_STORAGE_KEY } from "../../src/features/multiplayer/loadMultiplayer";
import { forgetSeat, readSeat, writeSeat } from "../../src/features/multiplayer/seatStore";
import { FakeRoomServer, ROOM_CODE, SEAT_KEY } from "./helpers/fakeRoomServer";
import { loadShippedBundle } from "../simulation/inputs";

const { network } = loadShippedBundle("public/data", "jr-yamanote", "shimbashi");
const VERSIONS = { protocol: 1, ruleset: "rules-1", dataVersion: "data-1" };
const SERVER_URL = "https://rooms.example";

let server: FakeRoomServer;
let report: string[];

beforeEach(() => {
  vi.useFakeTimers();
  server = new FakeRoomServer(network);
  report = [];
  vi.stubGlobal("WebSocket", server.WebSocket);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function connect(entry: { name: string } | { key: string } = { name: "A" }): RoomConnection {
  return new RoomConnection({
    serverUrl: SERVER_URL, code: ROOM_CODE, versions: VERSIONS, entry,
    onStatus: (status) => report.push(status),
    onMessage: (message) => report.push(message.type === "error" ? `error ${message.error}` : message.type),
    onEnd: (reason) => report.push(`end ${reason}`),
  });
}
const later = (ms = 0) => vi.advanceTimersByTimeAsync(ms);
const entries = () => server.received.filter(({ type }) => type === "join" || type === "resume");

describe("a connection to a room", () => {
  it("joins by name and sends the versions", async () => {
    connect();
    await later();
    expect(report).toEqual(["connecting", "online", "joined"]);
    expect(server.socket.url).toBe(`wss://rooms.example/rooms/${ROOM_CODE}/ws`);
    expect(server.received).toEqual([{ type: "join", versions: VERSIONS, name: "A" }]);
  });

  it("returns to the same seat after losing the line", async () => {
    connect();
    await later();
    server.socket.drop(1006, "");
    expect(report.at(-1)).toBe("reconnecting");
    await later(500);
    expect(report.slice(-3)).toEqual(["reconnecting", "online", "joined"]);
    expect(entries().at(-1)).toEqual({ type: "resume", versions: VERSIONS, key: SEAT_KEY });
  });

  it("keeps trying, less and less often, for as long as the server is away", async () => {
    connect();
    await later();
    server.reachable = false;
    server.socket.drop(1006, "");
    await later(60_000);
    const attempts = server.sockets.length;
    expect(attempts).toBeGreaterThan(6);
    // The server refuses more than 20 connections a minute.
    expect(attempts).toBeLessThan(15);
    await later(10 * 60_000);
    expect(server.sockets.length - attempts).toBeLessThan(10 * 60 / 7);
    server.reachable = true;
    await later(15_000);
    expect(report.at(-1)).toBe("joined");
  });

  it("notices a line that died without a word", async () => {
    connect();
    await later();
    await later(60_000);
    expect(server.sockets).toHaveLength(1);
    server.answersPings = false;
    await later(20_000 + 8000 + 500);
    expect(server.sockets).toHaveLength(2);
    expect(report.at(-1)).toBe("joined");
  });

  it("looks at the line at once when the device wakes up", async () => {
    const connection = connect();
    await later();
    server.answersPings = false;
    connection.check();
    await later(8000 + 500);
    expect(server.sockets).toHaveLength(2);

    server.reachable = false;
    server.socket.drop(1006, "");
    await later(30_000);
    server.reachable = true;
    const before = server.sockets.length;
    // Between two attempts, up to 15 seconds apart: do not wait for the next one.
    connection.check();
    await later();
    expect(server.sockets.length).toBe(before + 1);
    expect(report.at(-1)).toBe("joined");
  });

  it.each(["room-closed", "replaced", "version-mismatch", "seat-lost"] as const)("does not come back after %s", async (error) => {
    connect({ key: SEAT_KEY });
    await later();
    server.refuse(error);
    await later(60_000);
    expect(report.at(-1)).toBe(`end ${error}`);
    expect(server.sockets).toHaveLength(1);
  });

  it("waits out the limit when too many people share an address", async () => {
    const connection = connect();
    await later();
    server.refuse("too-many-requests");
    await later(30_000);
    connection.check();
    await later(29_000);
    expect(server.sockets).toHaveLength(1);
    await later(31_000);
    expect(report.at(-1)).toBe("joined");
  });

  it("does not join twice when the first attempt fails", async () => {
    server.reachable = false;
    connect();
    await later(60_000);
    expect(report).toEqual(["connecting", "end unreachable"]);
    expect(server.sockets).toHaveLength(1);
  });

  it("leaves for good, also while offline", async () => {
    const connection = connect();
    await later();
    connection.leave();
    await later();
    expect(server.received.at(-1)).toEqual({ type: "leave" });
    expect(report.at(-1)).toBe("end left");

    const offline = connect({ key: SEAT_KEY });
    await later();
    server.reachable = false;
    server.socket.drop(1006, "");
    offline.leave();
    const sockets = server.sockets.length;
    await later(60_000);
    expect(report.at(-1)).toBe("end left");
    expect(server.sockets).toHaveLength(sockets);
  });

  it("leaves in time although a late pong arrives and the line then falls silent", async () => {
    const connection = connect();
    await later();
    server.handle = () => {};
    connection.leave();
    server.socket.onmessage!({ data: "pong" });
    await later(3000);
    expect(report.at(-1)).toBe("end left");
  });

  it("leaves a running game, which keeps the seat on the server", async () => {
    const connection = connect();
    await later();
    connection.send({ type: "start" });
    connection.leave();
    await later();
    expect(report.at(-1)).toBe("end left");
    expect(server.socket.readyState).toBe(WebSocket.CLOSED);
  });

  it("says nothing more once disposed", async () => {
    const connection = connect();
    await later();
    const said = [...report];
    connection.dispose();
    await later(60_000);
    expect(report).toEqual(said);
    expect(connection.send({ type: "start" })).toBe(false);
  });
});

describe("createRoom", () => {
  const answer = (status: number, body: unknown) => (async () => Response.json(body, { status })) as typeof fetch;

  it.each([
    [201, { code: ROOM_CODE }, { ok: true, code: ROOM_CODE }],
    [409, { error: "version-mismatch" }, { ok: false, error: "version-mismatch" }],
    [503, { error: "unavailable" }, { ok: false, error: "unavailable" }],
    [500, { error: "something new" }, { ok: false, error: "unavailable" }],
    [201, { code: "../../x" }, { ok: false, error: "unavailable" }],
  ])("reads the answer %i %j", async (status, body, result) => {
    expect(await createRoom(SERVER_URL, VERSIONS, answer(status, body))).toEqual(result);
  });

  it("reports a server that cannot be reached", async () => {
    expect(await createRoom(SERVER_URL, VERSIONS, async () => { throw new TypeError("offline"); })).toEqual({ ok: false, error: "unreachable" });
  });
});

describe("the server address", () => {
  it("offers no multiplayer without a usable address", () => {
    expect([undefined, "", "rooms.example", "javascript:alert(1)"].map((value) => roomServerUrl(value))).toEqual([null, null, null, null]);
    expect(roomServerUrl("https://rooms.example/")).toBe(SERVER_URL);
    expect(roomSocketUrl("http://localhost:8787", ROOM_CODE)).toBe(`ws://localhost:8787/rooms/${ROOM_CODE}/ws`);
  });
});

describe("the stored seat", () => {
  function memoryStorage(values = new Map<string, string>()) {
    return { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => void values.set(key, value),
      removeItem: (key: string) => void values.delete(key) };
  }

  it("comes back after a reload and is forgotten only by its owner", () => {
    const storage = memoryStorage();
    const seat = { code: ROOM_CODE, key: SEAT_KEY };
    writeSeat(storage, seat, "tab-1");
    expect(readSeat(storage)).toEqual({ ...seat, owner: "tab-1" });
    forgetSeat(storage, { ...seat, key: "another" });
    expect(readSeat(storage)).toMatchObject(seat);
    forgetSeat(storage, seat, "tab-1");
    expect(readSeat(storage)).toBeNull();
  });

  it("stays when a tab leaves that another one has replaced, unless the seat is gone", () => {
    const storage = memoryStorage();
    const seat = { code: ROOM_CODE, key: SEAT_KEY };
    writeSeat(storage, seat, "tab-1");
    writeSeat(storage, seat, "tab-2");
    forgetSeat(storage, seat, "tab-1");
    expect(readSeat(storage)).toMatchObject(seat);
    forgetSeat(storage, seat);
    expect(readSeat(storage)).toBeNull();
  });

  it.each(["", "{", "null", "[]", '{"code":"x","key":"k"}', '{"code":"B2C3D4","key":""}'])("ignores %j", (stored) => {
    expect(readSeat(memoryStorage(new Map([[SEAT_STORAGE_KEY, stored]])))).toBeNull();
  });
});
