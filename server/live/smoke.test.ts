import { expect, it } from "vitest";
import { isRoomCode } from "../../src/features/multiplayer/protocol";
import { SERVER_VERSIONS } from "../src/versions";
import { Client } from "../test/client";

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set`);
  return value;
}

const server = new URL(required("ROOM_SERVER_URL"));
const origin = required("APP_ORIGIN");
const closed = process.env.NEW_ROOMS === "closed";

/** Throws with the answer in it: an address that is not ready yet says 404 with a page of Cloudflare. */
async function create(expected: number): Promise<unknown> {
  const response = await fetch(new URL("/rooms", server), {
    method: "POST", headers: { origin, "content-type": "application/json" }, body: JSON.stringify({ versions: SERVER_VERSIONS }),
  });
  const text = await response.text();
  if (response.status !== expected) throw new Error(`${response.status} instead of ${expected}: ${text.slice(0, 200)}`);
  return JSON.parse(text);
}

it.runIf(closed)("refuses new rooms", async () => {
  expect(await create(503)).toEqual({ error: "suspended" });
});

it.skipIf(closed)("lets two players meet, start a game and leave", async () => {
  const { code } = await create(201) as { code: string };
  expect(isRoomCode(code)).toBe(true);

  const [first, second] = [new Client(server, code, null, origin), new Client(server, code, null, origin)];
  await first.enter({ type: "join", name: "確認1" });
  await second.enter({ type: "join", name: "確認2" });
  first.send({ type: "start" });
  // Starting builds the whole railway network, the heaviest thing the server does.
  expect((await first.take("game")).type).toBe("game");
  expect((await second.take("game")).type).toBe("game");
  // The last one out deletes the room.
  for (const client of [first, second]) {
    client.send({ type: "leave" });
    await client.closed;
  }
});
