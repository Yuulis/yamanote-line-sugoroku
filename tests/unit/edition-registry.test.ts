import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { DEFAULT_GAME_CONFIG, EXPECTED_STATION_COUNTS } from "../../src/features/game/gameConfig";
import { SAVE_STORAGE_KEY } from "../../src/features/game/store/persistence";
import {
  EDITIONS,
  getEdition,
  saveKeyForEdition,
  TOKYO_SUBURBAN_EDITION_ID,
} from "../../src/features/editions/registry";
import type { EditionRegistry } from "../../src/features/editions/types";

describe("edition registry", () => {
  it("has one valid production edition with stable identifiers and keys", () => {
    expect(EDITIONS).toHaveLength(1);
    expect(EDITIONS[0]?.id).toBe(TOKYO_SUBURBAN_EDITION_ID);
    expect(EDITIONS.every((edition) => edition.id.length > 0)).toBe(true);
    expect(new Set(EDITIONS.map((edition) => edition.id)).size).toBe(EDITIONS.length);
    expect(new Set(EDITIONS.map((edition) => edition.saveKey)).size).toBe(EDITIONS.length);
    for (const edition of EDITIONS) {
      expect(edition.dataBaseUrl.endsWith("/")).toBe(true);
      expect(edition.saveKey).toBe(saveKeyForEdition(edition.id));
    }
  });

  it("looks up known IDs and leaves unknown IDs unresolved", () => {
    expect(getEdition(TOKYO_SUBURBAN_EDITION_ID)).toBe(EDITIONS[0]);
    expect(getEdition("unknown-edition")).toBeUndefined();
  });

  it("keeps the legacy slot tied to the permanent Tokyo suburban ID", () => {
    expect(saveKeyForEdition(TOKYO_SUBURBAN_EDITION_ID)).toBe(SAVE_STORAGE_KEY);
    expect(saveKeyForEdition("edition one")).toBe(`${SAVE_STORAGE_KEY}:edition%20one`);
    expect(saveKeyForEdition("edition-two")).not.toBe(saveKeyForEdition("edition-three"));

    const reordered = [...EDITIONS].reverse() as unknown as EditionRegistry;
    expect(getEdition(TOKYO_SUBURBAN_EDITION_ID, reordered)?.saveKey).toBe(SAVE_STORAGE_KEY);
  });

  it("preserves the current config, data path, and title-screen copy", () => {
    const edition = EDITIONS[0]!;
    expect(edition.dataBaseUrl).toBe(`${import.meta.env.BASE_URL}data/`);
    expect(edition.config).toBe(DEFAULT_GAME_CONFIG);
    expect(edition.config.rulesetVersion).toBe("tokyo-suburban-items-5");
    expect(edition.expectedStationCounts).toEqual(EXPECTED_STATION_COUNTS);
    const indexHtml = readFileSync(fileURLToPath(new URL("../../index.html", import.meta.url)), "utf8");
    expect(indexHtml).toContain(`<title>${edition.display.documentTitle}</title>`);
    expect(edition.display).toEqual({
      title: "山手線すごろく",
      subtitle: "東京・関西版",
      documentTitle: "山手線すごろく — 東京・関西版",
      logoUrl: `${import.meta.env.BASE_URL}logo.svg`,
      logoImageUrl: "/logo.png",
      ticket: {
        start: "新橋",
        goal: "新橋",
        line: "山手線",
        direction: "外回り",
        distance: "全30区間",
        invitation: ["乗る路線はサイコロと抽選まかせ。", "より道だらけの一周きっぷ。"],
      },
    });
  });
});
