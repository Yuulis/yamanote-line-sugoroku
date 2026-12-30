import { defineConfig } from "vitest/config";

/** Against a deployed server, never part of `npm test`. */
export default defineConfig({
  test: { include: ["live/**/*.test.ts"], environment: "node", testTimeout: 300_000 },
});
