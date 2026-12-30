import { expect, it } from "vitest";
import { isRoomCode } from "../../src/features/multiplayer/protocol";
import { SERVER_VERSIONS } from "../src/versions";
import { Client } from "../test/client";
import { pause } from "../test/harness";

/** A new version reaches every location within seconds, a first address within minutes. */
const ATTEMPTS = 8;
/** Three rooms a minute are allowed per address. */
const RETRY_MS = 25_000;

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set`);
  return value;
}

/** The answer of the version just deployed: earlier ones say something else, or nothing yet. */
async function create(server: URL, origin: string, expected: number): Promise<unknown> {
  let last = "";
  for (let attempt = 0; attempt < ATTEMPTS; attempt += 1) {
    if (attempt > 0) await pause(RETRY_MS);
    try {
      const response = await fetch(new URL("/rooms", server), {
        method: "POST", headers: { origin, "content-type": "application/json" }, body: JSON.stringify({ versions: SERVER_VERSIONS }),
      });
      const text = await response.text();
      if (response.status === expected) return JSON.parse(text);
      last = `${response.status} ${text.slice(0, 200)}`;
    } catch (error) {
      last = String(error);
    }
    console.log(`not ready: ${last}`);
  }
  throw new Error(`no room after ${ATTEMPTS} attempts: ${last}`);
}

it("lets two players meet, start a game and leave", async () => {
  const server = new URL(required("ROOM_SERVER_URL"));
  const origin = required("APP_ORIGIN");
  if (process.env.NEW_ROOMS === "closed") {
    expect(await create(server, origin, 503)).toEqual({ error: "suspended" });
    return;
  }
  const { code } = await create(server, origin, 201) as { code: string };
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
