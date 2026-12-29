import { fileURLToPath } from "node:url";
import { createTestHarness } from "wrangler";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { CLOSE_LEFT, CLOSE_REFUSED, isRoomCode } from "../../src/features/multiplayer/protocol";
import { SERVER_VERSIONS } from "../src/versions";
import { Client, newAddress, ORIGIN } from "./client";

const configPath = fileURLToPath(new URL("../wrangler.jsonc", import.meta.url));
const ROOM_EMPTY_MS = 1000;
const ROOM_MAX_AGE_MS = 4000;
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Most tests keep the real time limits; `brief` deletes rooms within seconds. */
const lasting = createTestHarness({ workers: [{ configPath, vars: { ALLOWED_ORIGINS: `https://other.example,${ORIGIN}` } }] });
const brief = createTestHarness({ workers: [{ configPath, vars: { ALLOWED_ORIGINS: ORIGIN, ROOM_EMPTY_MS, ROOM_MAX_AGE_MS } }] });
let lastingUrl: URL;
let briefUrl: URL;

beforeAll(async () => {
  [{ url: lastingUrl }, { url: briefUrl }] = await Promise.all([lasting.listen(), brief.listen()]);
});
afterAll(async () => {
  // Exceptions in the object do not reach a client, so look for them here.
  const faults = [...lasting.getLogs(), ...brief.getLogs()].filter((log) => log.level === "error");
  expect(faults).toEqual([]);
  await Promise.all([lasting.close(), brief.close()]);
});

function postRoom(body: string, { address = newAddress(), origin = ORIGIN, base = lastingUrl } = {}): Promise<Response> {
  return fetch(new URL("/rooms", base), {
    method: "POST", body, headers: { origin, "content-type": "application/json", "cf-connecting-ip": address },
  });
}

async function newRoom(base = lastingUrl): Promise<string> {
  const response = await postRoom(JSON.stringify({ versions: SERVER_VERSIONS }), { base });
  expect(response.status).toBe(201);
  return ((await response.json()) as { code: string }).code;
}

/** A room with one connected client per name; every inbox is empty. */
async function roomWith(names: string[], base = lastingUrl) {
  const code = await newRoom(base);
  const clients: Client[] = [];
  const keys: string[] = [];
  for (const name of names) {
    const client = new Client(base, code);
    keys.push((await client.enter({ type: "join", name })).key);
    for (const other of clients) await other.nextRoom();
    clients.push(client);
  }
  return { code, clients, keys };
}

function hibernate(code: string): Promise<void> {
  return lasting.getWorker().evictDurableObject("Room", { name: code, webSockets: "hibernate" });
}

describe("POST /rooms", () => {
  it("creates a room and lets the app read the answer", async () => {
    const response = await postRoom(JSON.stringify({ versions: SERVER_VERSIONS }));
    expect(response.status).toBe(201);
    expect(response.headers.get("access-control-allow-origin")).toBe(ORIGIN);
    expect(isRoomCode(((await response.json()) as { code: string }).code)).toBe(true);
  });

  it("answers the browser's preflight", async () => {
    const response = await fetch(new URL("/rooms", lastingUrl), { method: "OPTIONS", headers: { origin: ORIGIN } });
    expect(response.status).toBe(204);
    expect(response.headers.get("access-control-allow-headers")).toBe("content-type");
  });

  it("refuses other origins", async () => {
    const response = await postRoom(JSON.stringify({ versions: SERVER_VERSIONS }), { origin: "https://app.example.evil" });
    expect(response.status).toBe(403);
    expect(response.headers.get("access-control-allow-origin")).toBeNull();
  });

  it("refuses another version and broken or oversized bodies", async () => {
    const old = await postRoom(JSON.stringify({ versions: { ...SERVER_VERSIONS, dataVersion: "old" } }));
    expect([old.status, await old.json()]).toEqual([409, { error: "version-mismatch" }]);
    for (const body of ["", "{", "null", "{}", JSON.stringify({ versions: SERVER_VERSIONS, padding: "x".repeat(3000) })]) {
      expect((await postRoom(body)).status).toBe(400);
    }
  });

  it("limits the rooms one address can create", async () => {
    const address = newAddress();
    const statuses = [];
    for (let i = 0; i < 5; i += 1) statuses.push((await postRoom(JSON.stringify({ versions: SERVER_VERSIONS }), { address })).status);
    expect(statuses).toEqual([201, 201, 201, 429, 429]);
  });
});

describe("joining", () => {
  it("shows every player who is in the room", async () => {
    const { code, clients: [host] } = await roomWith(["花子"]);
    const guest = new Client(lastingUrl, code);
    const joined = await guest.enter({ type: "join", name: " 太郎 " });
    const room = {
      code, phase: "lobby", hostId: 1,
      players: [{ id: 1, name: "花子", connected: true }, { id: 2, name: "太郎", connected: true }],
    };
    expect(joined).toMatchObject({ playerId: 2, room });
    expect(await host!.nextRoom()).toEqual(room);
  });

  it("refuses a fifth player", async () => {
    const { code } = await roomWith(["A", "B", "C", "D"]);
    const fifth = await new Client(lastingUrl, code).opened();
    fifth.send({ type: "join", name: "E", versions: SERVER_VERSIONS });
    expect(await fifth.nextError()).toBe("room-full");
    expect((await fifth.closed).code).toBe(CLOSE_REFUSED);
  });

  it("gives an absent player's seat in a full room to a newcomer", async () => {
    const { code, clients, keys } = await roomWith(["A", "B", "C", "D"]);
    clients[2]!.close();
    await clients[0]!.nextRoom();
    const joined = await new Client(lastingUrl, code).enter({ type: "join", name: "E" });
    expect(joined.room.players.map((player) => player.name)).toEqual(["A", "B", "D", "E"]);
    const back = await new Client(lastingUrl, code).opened();
    back.send({ type: "resume", key: keys[2]!, versions: SERVER_VERSIONS });
    expect(await back.nextError()).toBe("seat-lost");
  });

  it.each(["B2C3D4", "not-a-code"])("refuses the unknown room %s", async (code) => {
    const client = new Client(lastingUrl, code);
    expect(await client.nextError()).toBe("room-not-found");
    expect((await client.closed).code).toBe(CLOSE_REFUSED);
  });

  it("refuses another version", async () => {
    const client = await new Client(lastingUrl, await newRoom()).opened();
    client.send({ type: "join", name: "A", versions: { ...SERVER_VERSIONS, protocol: 0 } });
    expect(await client.nextError()).toBe("version-mismatch");
    expect((await client.closed).code).toBe(CLOSE_REFUSED);
  });

  it("lets a player correct a bad name on the same connection", async () => {
    const client = await new Client(lastingUrl, await newRoom()).opened();
    client.send({ type: "join", name: "", versions: SERVER_VERSIONS });
    expect(await client.nextError()).toBe("invalid-name");
    expect((await client.enter({ type: "join", name: "A" })).playerId).toBe(1);
  });

  it("refuses other origins", async () => {
    await expect(new Client(lastingUrl, await newRoom(), newAddress(), "https://evil.example").opened()).rejects.toBeDefined();
  });

  it("limits the connections of one address", async () => {
    const code = await newRoom();
    const address = newAddress();
    const errors = [];
    for (let i = 0; i < 21; i += 1) {
      const client = new Client(lastingUrl, i === 20 ? code : "B2C3D4", address);
      errors.push(await client.nextError());
    }
    expect(errors.at(-2)).toBe("room-not-found");
    expect(errors.at(-1)).toBe("too-many-requests");
  });

  it("keeps a room open to others when somebody holds idle connections", async () => {
    const code = await newRoom();
    const idle: Client[] = [];
    for (let i = 0; i < 8; i += 1) idle.push(await new Client(lastingUrl, code).opened());
    const player = new Client(lastingUrl, code);
    expect((await player.enter({ type: "join", name: "A" })).playerId).toBe(1);
    expect(await idle[0]!.nextError()).toBe("too-many-requests");
  });
});

describe("reconnecting", () => {
  it("shows a disconnect, moves the host and gives the seat back", async () => {
    const { code, clients: [host, guest], keys } = await roomWith(["A", "B"]);
    host!.close();
    expect(await guest!.nextRoom()).toMatchObject({ hostId: 2, players: [{ id: 1, connected: false }, { id: 2 }] });
    const back = await new Client(lastingUrl, code).enter({ type: "resume", key: keys[0]! });
    expect(back).toMatchObject({ playerId: 1, key: keys[0], room: { hostId: 1, players: [{ connected: true }, { connected: true }] } });
    expect(await guest!.nextRoom()).toMatchObject({ hostId: 1 });
  });

  it("closes the older connection of the same seat without reporting a disconnect", async () => {
    const { code, clients: [host, guest], keys } = await roomWith(["A", "B"]);
    await new Client(lastingUrl, code).enter({ type: "resume", key: keys[0]! });
    expect(await host!.nextError()).toBe("replaced");
    expect((await host!.closed).code).toBe(CLOSE_REFUSED);
    expect(await guest!.nextRoom()).toMatchObject({ players: [{ id: 1, connected: true }, { id: 2 }] });
    await pause(200);
    expect(guest!.inbox).toEqual([]);
  });

  it("refuses an unknown key", async () => {
    const client = await new Client(lastingUrl, await newRoom()).opened();
    client.send({ type: "resume", key: "guess", versions: SERVER_VERSIONS });
    expect(await client.nextError()).toBe("seat-lost");
  });

  it("continues after hibernation with the connections it had", async () => {
    const { code, clients: [host, guest], keys } = await roomWith(["A", "B"]);
    await hibernate(code);
    host!.send({ type: "start" });
    expect(await guest!.nextRoom()).toMatchObject({ phase: "playing", players: [{ connected: true }, { connected: true }] });
    guest!.close();
    await host!.nextRoom();
    await hibernate(code);
    const back = await new Client(lastingUrl, code).enter({ type: "resume", key: keys[1]! });
    expect(back).toMatchObject({ playerId: 2, room: { phase: "playing" } });
  });
});

describe("leaving and starting", () => {
  it("frees the seat and passes the host on", async () => {
    const { code, clients: [host, guest], keys } = await roomWith(["A", "B"]);
    host!.send({ type: "leave" });
    expect((await host!.closed).code).toBe(CLOSE_LEFT);
    expect(await guest!.nextRoom()).toMatchObject({ hostId: 2, players: [{ id: 2 }] });
    const client = await new Client(lastingUrl, code).opened();
    client.send({ type: "resume", key: keys[0]!, versions: SERVER_VERSIONS });
    expect(await client.nextError()).toBe("seat-lost");
  });

  it("deletes the room when the last player leaves", async () => {
    const { code, clients: [host] } = await roomWith(["A"]);
    host!.send({ type: "leave" });
    await host!.closed;
    expect(await new Client(lastingUrl, code).nextError()).toBe("room-not-found");
  });

  it("starts for everybody when the host says so, and then admits nobody", async () => {
    const { code, clients } = await roomWith(["A", "B"]);
    clients[1]!.send({ type: "start" });
    expect(await clients[1]!.nextError()).toBe("not-host");
    clients[0]!.send({ type: "start" });
    for (const client of clients) expect(await client.nextRoom()).toMatchObject({ phase: "playing" });
    const late = await new Client(lastingUrl, code).opened();
    late.send({ type: "join", name: "C", versions: SERVER_VERSIONS });
    expect(await late.nextError()).toBe("already-started");
  });

  it("does not start for one player", async () => {
    const { clients: [host] } = await roomWith(["A"]);
    host!.send({ type: "start" });
    expect(await host!.nextError()).toBe("not-enough-players");
  });
});

describe("bad input", () => {
  it.each([["broken JSON", "{"], ["binary data", new Uint8Array([1, 2])], ["a huge message", "x".repeat(5000)]])(
    "drops a player who sends %s and tells the others", async (_label, data) => {
      const { clients: [host, guest] } = await roomWith(["A", "B"]);
      host!.sendRaw(data);
      expect(await host!.nextError()).toBe("bad-message");
      expect((await host!.closed).code).toBe(CLOSE_REFUSED);
      expect(await guest!.nextRoom()).toMatchObject({ players: [{ connected: false }, { connected: true }] });
    });

  it("refuses actions before joining", async () => {
    const client = await new Client(lastingUrl, await newRoom()).opened();
    client.send({ type: "start" });
    expect(await client.nextError()).toBe("bad-message");
  });

  it("drops a player who floods the room", async () => {
    const { clients: [host] } = await roomWith(["A"]);
    for (let i = 0; i < 21; i += 1) host!.send({ type: "start" });
    await host!.closed;
    expect(host!.inbox.at(-1)).toEqual({ type: "error", error: "too-many-messages" });
  });
});

describe.concurrent("deleting rooms", () => {
  it("deletes a room nobody joined", async ({ expect: check }) => {
    const code = await newRoom(briefUrl);
    await pause(ROOM_EMPTY_MS + 500);
    check(await new Client(briefUrl, code).nextError()).toBe("room-not-found");
  });

  it("deletes a room everybody lost, but keeps the seat for a while", async ({ expect: check }) => {
    const { code, clients: [host], keys } = await roomWith(["A"], briefUrl);
    host!.close();
    await host!.closed;
    const back = new Client(briefUrl, code);
    check((await back.enter({ type: "resume", key: keys[0]! })).playerId).toBe(1);
    back.close();
    await back.closed;
    await pause(ROOM_EMPTY_MS + 500);
    check(await new Client(briefUrl, code).nextError()).toBe("room-not-found");
  });

  it("deletes an emptied room early although it was in use at the first check", async ({ expect: check }) => {
    const { code, clients: [host] } = await roomWith(["A"], briefUrl);
    await pause(ROOM_EMPTY_MS + 300);
    host!.close();
    await pause(ROOM_EMPTY_MS + 300);
    // Before ROOM_MAX_AGE_MS, which the alarm was moved to while A was there.
    check(await new Client(briefUrl, code).nextError()).toBe("room-not-found");
  });

  it("keeps a room in use until its maximum age", async ({ expect: check }) => {
    const { code, clients: [host] } = await roomWith(["A"], briefUrl);
    await pause(ROOM_EMPTY_MS + 1000);
    check(host!.inbox).toEqual([]);
    check(await host!.nextError()).toBe("room-closed");
    check((await host!.closed).code).toBe(CLOSE_REFUSED);
    check(await new Client(briefUrl, code).nextError()).toBe("room-not-found");
  });
});
