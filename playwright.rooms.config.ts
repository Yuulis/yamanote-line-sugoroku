import { defineConfig } from "@playwright/test";
import app from "./playwright.config";
import { ROOM_SERVER_URL, roomServerCommand } from "./tests/e2e-rooms/roomServer";

// Two browsers against the real room server on this computer
// (tests/e2e-rooms). Needs `npm ci` in server/. Everything else about the app
// under test is as in playwright.config.ts; both use the same port, so run
// them one after the other.

const APP_URL = app.use!.baseURL!;
const appServer = [app.webServer!].flat()[0]!;

export default defineConfig({
  ...app,
  testDir: "./tests/e2e-rooms",
  // The browsers do not matter here: desktop Chromium is enough.
  projects: app.projects!.filter(({ name }) => name === "desktop-chromium"),
  webServer: [
    { ...appServer, env: { ...appServer.env, VITE_ROOM_SERVER_URL: ROOM_SERVER_URL } },
    {
      command: roomServerCommand(new URL(APP_URL).origin),
      cwd: "./server",
      url: ROOM_SERVER_URL,
      reuseExistingServer: false,
      timeout: 60_000,
      env: { WRANGLER_SEND_METRICS: "false", WRANGLER_HIDE_BANNER: "true", CI: "1" },
      stdout: "ignore",
      stderr: "pipe",
    },
  ],
});
