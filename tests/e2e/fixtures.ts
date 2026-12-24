import { readFileSync } from "node:fs";
import { test as base, expect } from "@playwright/test";
import { loadBundle, type DatasetKind, type RailwayBundle } from "./fixtures/bundle";
import { FIXTURE_GAME_SEED } from "./fixtures/seeds";
import { installMapStub, type MapStub } from "./support/mapStub";

/** Hints seen in this version stay hidden (see `store/guide.ts`). */
export const APP_VERSION = (JSON.parse(readFileSync("package.json", "utf8")) as { version: string }).version;

interface E2EOptions {
  /** Each spec selects its data explicitly; real-data smoke opts out of interception. */
  dataset: DatasetKind;
  gameSeed: string;
  /** Defaults to a seen first-turn notice so unrelated scenarios stay independent. */
  firstTurnNoticeSeen: boolean;
  /** Defaults to a seen first-play guide so unrelated scenarios stay independent. */
  firstPlayGuideSeen: boolean;
}

interface E2EFixtures {
  mapStub: MapStub;
  railwayBundle: RailwayBundle;
}

/** Self-contained: Playwright serializes only this function and its argument. */
function installGameSeed(bytes: number[]): void {
  const original = crypto.getRandomValues.bind(crypto);
  type RandomTarget = Parameters<Crypto["getRandomValues"]>[0];
  let offset = 0;
  const deterministic = (array: RandomTarget): RandomTarget => {
    if (!(array instanceof Uint8Array)) return original(array);
    for (let index = 0; index < array.length; index += 1) {
      array[index] = bytes[offset % bytes.length]!;
      offset += 1;
    }
    return array;
  };
  crypto.getRandomValues = deterministic as Crypto["getRandomValues"];
}

/** Self-contained: Playwright serializes this function into each document. */
function seedFirstTurnNotice(): void {
  localStorage.setItem("yamanote-line-sugoroku:notice:auto-resume:v1", "1");
}

/** Self-contained: Playwright serializes this function into each document. */
function seedFirstPlayGuide(appVersion: string): void {
  for (const hintId of ["start", "lottery", "off-target", "item", "harmful-item", "terminus"]) {
    localStorage.setItem(`yamanote-line-sugoroku:guide:hint:${hintId}:v1`, appVersion);
  }
}

export const test = base.extend<E2EFixtures & E2EOptions>({
  dataset: ["real", { option: true }],
  gameSeed: [FIXTURE_GAME_SEED, { option: true }],
  firstTurnNoticeSeen: [true, { option: true }],
  firstPlayGuideSeen: [true, { option: true }],
  railwayBundle: [
    async ({ page, baseURL, dataset }, use) => {
      if (!baseURL) throw new Error("baseURL must be configured");
      const bundle = await loadBundle(dataset);
      if (dataset !== "real") {
        await page.route(`${baseURL}data/*`, async (route) => {
          const file = new URL(route.request().url()).pathname.split("/").at(-1)!;
          const body = bundle.payloads[file];
          if (body === undefined) throw new Error(`Unexpected fixture data request: ${file}`);
          await route.fulfill({ status: 200, contentType: "application/json", body });
        });
      }
      await use(bundle);
    },
    { auto: true },
  ],
  mapStub: [
    async ({ context, baseURL, gameSeed, firstTurnNoticeSeen, firstPlayGuideSeen }, use) => {
      if (!baseURL) throw new Error("baseURL must be configured");
      if (!/^[0-9a-f]{32}$/.test(gameSeed)) throw new Error("gameSeed must be 128-bit hex");
      const bytes = gameSeed.match(/../g)!.map((byte) => Number.parseInt(byte, 16));
      const stub = await installMapStub(context, baseURL);
      await context.addInitScript(installGameSeed, bytes);
      if (firstTurnNoticeSeen) await context.addInitScript(seedFirstTurnNotice);
      if (firstPlayGuideSeen) await context.addInitScript(seedFirstPlayGuide, APP_VERSION);
      await use(stub);
      expect(stub.counts.blocked, "unexpected external requests").toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };
