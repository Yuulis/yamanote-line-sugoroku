import { defineConfig } from "vitest/config";

/**
 * Against a deployed server, never part of `npm test`.
 *
 * A new address answers at some places before others for a few minutes, so the
 * whole game is tried again. The delay stays below three rooms a minute.
 */
export default defineConfig({
  test: { include: ["live/**/*.test.ts"], environment: "node", testTimeout: 30_000, retry: { count: 9, delay: 25_000 } },
});
