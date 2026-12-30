import type { Room } from "./room";

/** Bindings and variables from `wrangler.jsonc`. */
export interface Env {
  ROOMS: DurableObjectNamespace<Room>;
  CREATE_LIMIT: RateLimit;
  CONNECT_LIMIT: RateLimit;
  NEW_ROOMS: string;
  ALLOWED_ORIGINS: string;
  ROOM_EMPTY_MS: number;
  ROOM_MAX_AGE_MS: number;
  CHOOSE_MS: number;
  ADJUST_MS: number;
  DISCARD_MS: number;
  DISPLAY_MS: number;
  IDLE_TURNS: number;
}
