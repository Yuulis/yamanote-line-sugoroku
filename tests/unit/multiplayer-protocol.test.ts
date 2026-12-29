import { describe, expect, it } from "vitest";
import {
  MAX_CLIENT_MESSAGE_LENGTH,
  normalizePlayerName,
  normalizeRoomCode,
  parseClientMessage,
  parseServerMessage,
  type Versions,
} from "../../src/features/multiplayer/protocol";

const VERSIONS: Versions = { protocol: 1, ruleset: "rules-1", dataVersion: "data-1" };
const parse = (value: unknown) => parseClientMessage(JSON.stringify(value), VERSIONS);

describe("normalizeRoomCode", () => {
  it.each([
    ["B2C3D4", "B2C3D4"],
    ["b2c3d4", "B2C3D4"],
    ["ｂ２ｃ３ｄ４", "B2C3D4"],
    [" B2C-3D4 ", "B2C3D4"],
  ])("accepts %s as a person may type it", (input, code) => {
    expect(normalizeRoomCode(input)).toBe(code);
  });

  it.each(["", "B2C3D", "B2C3D45", "B2C3D0", "B2C3DO", "B2C3DA", "B2C3D/"])("refuses %j", (input) => {
    expect(normalizeRoomCode(input)).toBeNull();
  });
});

describe("normalizePlayerName", () => {
  it.each([
    ["  山田  太郎 ", "山田 太郎"],
    ["か\u3099", "が"],
    ["あ".repeat(12), "あ".repeat(12)],
    ["👨‍👩‍👧".repeat(3), "👨‍👩‍👧".repeat(3)],
    ["<b>", "<b>"],
  ])("accepts %j", (input, name) => {
    expect(normalizePlayerName(input)).toBe(name);
  });

  it.each([
    ["nothing", ""],
    ["only spaces", " \u3000 "],
    ["only a joiner", "\u200D"],
    ["13 characters", "あ".repeat(13)],
    ["a control character", "a\u0000b"],
    ["a direction override", "a\u202Eb"],
    ["a zero-width space", "a\u200Bb"],
    ["stacked marks", `a${"\u0301".repeat(80)}`],
  ])("refuses %s", (_label, input) => {
    expect(normalizePlayerName(input)).toBeNull();
  });
});

describe("parseClientMessage", () => {
  it("accepts each message and drops unknown fields", () => {
    expect(parse({ type: "join", versions: VERSIONS, name: "A", extra: 1 }))
      .toEqual({ type: "join", versions: VERSIONS, name: "A" });
    expect(parse({ type: "resume", versions: VERSIONS, key: "k" })).toEqual({ type: "resume", versions: VERSIONS, key: "k" });
    expect(parse({ type: "leave" })).toEqual({ type: "leave" });
    expect(parse({ type: "start" })).toEqual({ type: "start" });
  });

  it.each(["protocol", "ruleset", "dataVersion"] as const)("reports another %s", (field) => {
    expect(parse({ type: "join", versions: { ...VERSIONS, [field]: "other" }, name: "A" })).toBe("version-mismatch");
  });

  it("reports the version before a shape it does not know", () => {
    expect(parse({ type: "join", versions: { protocol: 2 }, player: { name: "A" } })).toBe("version-mismatch");
  });

  it.each([
    null, [], "join", {}, { type: "dance" }, { type: "join", name: "A" },
    { type: "join", versions: VERSIONS }, { type: "join", versions: VERSIONS, name: 1 },
    { type: "resume", versions: VERSIONS, key: "" }, { type: "resume", versions: VERSIONS, key: "k".repeat(65) },
  ])("refuses %j", (value) => {
    expect(parse(value)).toBe("bad-message");
  });

  it("refuses broken JSON and oversized text", () => {
    expect(parseClientMessage("{", VERSIONS)).toBe("bad-message");
    expect(parseClientMessage(`${JSON.stringify({ type: "leave" })}${" ".repeat(MAX_CLIENT_MESSAGE_LENGTH)}`, VERSIONS)).toBe("bad-message");
  });
});

describe("parseServerMessage", () => {
  const room = { code: "B2C3D4", phase: "lobby", hostId: 1, players: [{ id: 1, name: "A", connected: true }] };

  it("accepts each message", () => {
    for (const message of [
      { type: "joined", playerId: 1, key: "k", room }, { type: "room", room }, { type: "error", error: "room-full" },
    ]) expect(parseServerMessage(JSON.stringify(message))).toEqual(message);
  });

  it.each([
    { type: "error", error: "unknown" }, { type: "room" }, { type: "joined", room },
    { type: "room", room: { ...room, phase: "over" } }, { type: "room", room: { ...room, players: [{ id: 1 }] } },
  ])("refuses %j", (value) => {
    expect(parseServerMessage(JSON.stringify(value))).toBeNull();
  });
});
