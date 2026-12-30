/** Where the room server is, and the one plain HTTP request it takes. */
import { isRoomCode, ROOM_ERRORS, type RoomError, type Versions } from "./protocol";

/** Why a room cannot be used: the server's own reason, or no answer at all. */
export type RoomFailure = RoomError | "unreachable";

export type CreatedRoom = { ok: true; code: string } | { ok: false; error: RoomFailure };

const CREATE_TIMEOUT_MS = 10_000;

export function roomSocketUrl(serverUrl: string, code: string): string {
  const url = new URL(`/rooms/${code}/ws`, serverUrl);
  url.protocol = url.protocol === "http:" ? "ws:" : "wss:";
  return url.href;
}

/** Create a room. It holds nobody yet: the creator joins it like everybody else. */
export async function createRoom(serverUrl: string, versions: Versions, request: typeof fetch = fetch): Promise<CreatedRoom> {
  let body: unknown;
  try {
    const response = await request(new URL("/rooms", serverUrl), {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ versions }),
      signal: AbortSignal.timeout(CREATE_TIMEOUT_MS),
    });
    body = await response.json();
  } catch {
    return { ok: false, error: "unreachable" };
  }
  if (typeof body !== "object" || body === null) return { ok: false, error: "unavailable" };
  if ("code" in body && typeof body.code === "string" && isRoomCode(body.code)) return { ok: true, code: body.code };
  const reason = "error" in body ? body.error : null;
  return { ok: false, error: ROOM_ERRORS.find((known) => known === reason) ?? "unavailable" };
}
