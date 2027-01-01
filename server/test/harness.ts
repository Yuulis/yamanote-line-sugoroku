import { fileURLToPath } from "node:url";
import { createTestHarness } from "wrangler";
import { SERVER_VERSIONS } from "../src/versions";
import { Client, newAddress, ORIGIN } from "./client";

/** A server of its own, with other variables where a test needs them. */
export function createServer(vars: Record<string, string | number> = {}) {
  return createTestHarness({
    workers: [{ configPath: fileURLToPath(new URL("../wrangler.jsonc", import.meta.url)), vars: { ALLOWED_ORIGINS: ORIGIN, ...vars } }],
  });
}

export type Server = ReturnType<typeof createServer>;

export const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Exceptions in the object do not reach a client, so look for them here. */
export function faultsOf(...servers: Server[]) {
  return servers.flatMap((server) => server.getLogs()).filter((log) => log.level === "error");
}

/** Drop the room's memory but keep its connections, as hibernation does. */
export function hibernate(server: Server, code: string): Promise<void> {
  return server.getWorker().evictDurableObject("Room", { name: code, webSockets: "hibernate" });
}

export function postRoom(base: URL, body: string, { address = newAddress(), origin = ORIGIN } = {}): Promise<Response> {
  return fetch(new URL("/rooms", base), {
    method: "POST", body, headers: { origin, "content-type": "application/json", "cf-connecting-ip": address },
  });
}

export async function newRoom(base: URL): Promise<string> {
  const response = await postRoom(base, JSON.stringify({ versions: SERVER_VERSIONS }));
  if (response.status !== 201) throw new Error(`no room: ${response.status}`);
  return ((await response.json()) as { code: string }).code;
}

/** A room with one connected client per name; every inbox is empty. */
export async function roomWith(base: URL, names: string[]) {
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
