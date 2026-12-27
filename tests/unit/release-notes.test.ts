import { describe, expect, it } from "vitest";
import packageJson from "../../package.json";
import { RELEASE_NOTES, formatReleaseDate, releaseUrl } from "../../src/features/releases/releaseNotes";

function compareVersions(a: string, b: string): number {
  const [left, right] = [a, b].map((version) => version.split(".").map(Number));
  const index = left!.findIndex((part, position) => part !== right![position]);
  return index < 0 ? 0 : left![index]! - right![index]!;
}

describe("release notes", () => {
  it("lead with the version being built", () => {
    expect(RELEASE_NOTES[0]?.version, "add an entry to releaseNotes.ts when the version goes up").toBe(packageJson.version);
  });

  it("run from the newest version to the oldest", () => {
    const versions = RELEASE_NOTES.map((note) => note.version);
    expect(versions).toEqual([...new Set(versions)].sort((a, b) => compareVersions(b, a)));
  });

  it("date every version except an unreleased newest one", () => {
    for (const note of RELEASE_NOTES.slice(1)) expect(note.date, note.version).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it("say that a major version ends saved games", () => {
    for (const note of RELEASE_NOTES.filter(({ version }) => /^[2-9]\d*\.0\.0$/.test(version))) expect(note.savesKept, note.version).toBe(false);
  });

  it("link to the GitHub release and write the date in Japanese", () => {
    expect(releaseUrl("1.1.0")).toBe("https://github.com/Yuulis/yamanote-line-sugoroku/releases/tag/v1.1.0");
    expect(formatReleaseDate("2027-01-03")).toBe("2027年1月3日");
  });
});
