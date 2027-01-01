import {
  isRoomCode, MAX_CLIENT_MESSAGE_LENGTH, sameVersions, type RoomError,
} from "../../src/features/multiplayer/protocol";
import { clientKey } from "./clientKey";
import type { Env } from "./env";
import { refuseSocket } from "./refuse";
import { generateRoomCode } from "./roomCode";
import { SERVER_VERSIONS } from "./versions";

export { Room } from "./room";

/** A collision is a one in millions event; several in a row mean a fault. */
const MAX_CODE_ATTEMPTS = 5;
const PREFLIGHT_MAX_AGE_SECONDS = "86400";

async function isWithinLimit(limit: RateLimit, request: Request): Promise<boolean> {
  return (await limit.limit({ key: clientKey(request.headers.get("cf-connecting-ip")) })).success;
}

/** The parsed body, or undefined when it is missing, too long or broken. */
async function readBody(request: Request): Promise<unknown> {
  const length = Number(request.headers.get("content-length") ?? Number.NaN);
  if (!(length > 0 && length <= MAX_CLIENT_MESSAGE_LENGTH)) return undefined;
  try {
    return await request.json();
  } catch {
    return undefined;
  }
}

async function createRoom(request: Request, env: Env, headers: HeadersInit): Promise<Response> {
  const fail = (error: RoomError, status: number) => Response.json({ error }, { status, headers });
  if (env.NEW_ROOMS === "closed") return fail("suspended", 503);
  if (!(await isWithinLimit(env.CREATE_LIMIT, request))) return fail("too-many-requests", 429);
  const body = await readBody(request);
  if (typeof body !== "object" || body === null || !("versions" in body)) return fail("bad-message", 400);
  if (!sameVersions(body.versions, SERVER_VERSIONS)) return fail("version-mismatch", 409);
  try {
    for (let attempt = 0; attempt < MAX_CODE_ATTEMPTS; attempt += 1) {
      const code = generateRoomCode();
      if (await env.ROOMS.getByName(code).create(code)) return Response.json({ code }, { status: 201, headers });
    }
  } catch (error) {
    // Reached when the free quota of the day is used up, among other faults.
    console.error("creating a room failed", error);
  }
  return fail("unavailable", 503);
}

async function connect(code: string, request: Request, env: Env): Promise<Response> {
  if (!(await isWithinLimit(env.CONNECT_LIMIT, request))) return refuseSocket("too-many-requests");
  if (!isRoomCode(code)) return refuseSocket("room-not-found");
  try {
    return await env.ROOMS.getByName(code).fetch(request);
  } catch (error) {
    console.error("connecting to a room failed", error);
    return refuseSocket("unavailable");
  }
}

export default {
  async fetch(request, env): Promise<Response> {
    const origin = request.headers.get("origin");
    if (origin === null || !env.ALLOWED_ORIGINS.split(",").includes(origin)) return new Response("Forbidden", { status: 403 });
    const cors = { "access-control-allow-origin": origin, vary: "origin" };
    const { pathname } = new URL(request.url);

    if (pathname === "/rooms") {
      if (request.method === "OPTIONS") {
        return new Response(null, {
          status: 204,
          headers: {
            ...cors, "access-control-allow-methods": "POST", "access-control-allow-headers": "content-type",
            "access-control-max-age": PREFLIGHT_MAX_AGE_SECONDS,
          },
        });
      }
      if (request.method === "POST") return createRoom(request, env, cors);
      return new Response("Method not allowed", { status: 405, headers: { ...cors, allow: "POST, OPTIONS" } });
    }

    const code = /^\/rooms\/([^/]+)\/ws$/.exec(pathname)?.[1];
    if (code === undefined) return new Response("Not found", { status: 404, headers: cors });
    if (request.headers.get("upgrade")?.toLowerCase() !== "websocket") {
      return new Response("Expected a WebSocket", { status: 426, headers: { ...cors, upgrade: "websocket" } });
    }
    return connect(code, request, env);
  },
} satisfies ExportedHandler<Env>;
