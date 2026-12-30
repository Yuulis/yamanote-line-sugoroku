const PORT = 8788;
/** IPv6 loopback like the app; see playwright.config.ts for the reason and for E2E_HOST. */
const HOST = process.env.E2E_HOST ?? "::1";

export const ROOM_SERVER_URL = `http://${HOST.includes(":") ? `[${HOST}]` : HOST}:${PORT}`;
/** `origin` is the address of the app under test. */
export const roomServerCommand = (origin: string) =>
  `npx wrangler dev --ip ${HOST} --port ${PORT} --var ALLOWED_ORIGINS:${origin}`;
