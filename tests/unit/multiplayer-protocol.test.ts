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
    expect(parse({ type: "join", versions: VERSIONS, tab: "t", name: "A", extra: 1 }))
      .toEqual({ type: "join", versions: VERSIONS, tab: "t", name: "A" });
    expect(parse({ type: "resume", versions: VERSIONS, tab: "t", key: "k" })).toEqual({ type: "resume", versions: VERSIONS, tab: "t", key: "k" });
    expect(parse({ type: "leave" })).toEqual({ type: "leave" });
    expect(parse({ type: "start" })).toEqual({ type: "start" });
    expect(parse({ type: "again" })).toEqual({ type: "again" });
    expect(parse({ type: "goal", goal: "osaka-loop", extra: 1 })).toEqual({ type: "goal", goal: "osaka-loop" });
  });

  it.each(["protocol", "ruleset", "dataVersion"] as const)("reports another %s", (field) => {
    expect(parse({ type: "join", versions: { ...VERSIONS, [field]: "other" }, tab: "t", name: "A" })).toBe("version-mismatch");
  });

  it("reports the version before a shape it does not know", () => {
    expect(parse({ type: "join", versions: { protocol: 2 }, player: { name: "A" } })).toBe("version-mismatch");
  });

  it.each([
    null, [], "join", {}, { type: "dance" }, { type: "goal" }, { type: "goal", goal: "both-loops" }, { type: "goal", goal: "tokyo-metro" }, { type: "join", name: "A" },
    { type: "join", versions: VERSIONS, tab: "t" }, { type: "join", versions: VERSIONS, name: "A" }, { type: "farewell", versions: VERSIONS, tab: "t" }, { type: "join", versions: VERSIONS, tab: "t", name: 1 },
    { type: "resume", versions: VERSIONS, tab: "t", key: "" }, { type: "resume", versions: VERSIONS, tab: "t", key: "k".repeat(65) },
  ])("refuses %j", (value) => {
    expect(parse(value)).toBe("bad-message");
  });

  it("reads decisions field by field", () => {
    const command = { items: [{ kind: "route-ticket", instanceId: "item-1", serviceId: "jr-chuo", note: "x" }] };
    expect(parse({ type: "choose", turn: 3, command, extra: 1 })).toEqual({
      type: "choose", turn: 3, command: { items: [{ kind: "route-ticket", instanceId: "item-1", serviceId: "jr-chuo" }] },
    });
    expect(parse({ type: "choose", turn: 1, command: { items: [] } })).toEqual({ type: "choose", turn: 1, command: { items: [] } });
    expect(parse({ type: "adjust", turn: 1, decision: null })).toEqual({ type: "adjust", turn: 1, decision: null });
    expect(parse({ type: "adjust", turn: 1, decision: { instanceId: "a", delta: -2 } })).toEqual({ type: "adjust", turn: 1, decision: { instanceId: "a", delta: -2 } });
    expect(parse({ type: "adjust", turn: 1, decision: { instanceId: "a", reroll: true } })).toEqual({ type: "adjust", turn: 1, decision: { instanceId: "a", reroll: true } });
    expect(parse({ type: "discard", turn: 1, instanceId: "a" })).toEqual({ type: "discard", turn: 1, instanceId: "a" });
  });

  it.each([
    { type: "choose", command: { items: [] } }, { type: "choose", turn: 1.5, command: { items: [] } }, { type: "choose", turn: 1 },
    { type: "choose", turn: 1, command: { items: [{ kind: "double", instanceId: "a" }, { kind: "double", instanceId: "b" }] } },
    { type: "choose", turn: 1, command: { items: [{ kind: "reroll", instanceId: "a" }] } },
    { type: "choose", turn: 1, command: { items: [{ kind: "route-ticket", instanceId: "a" }] } },
    { type: "choose", turn: 1, command: { items: [{ kind: "direction-ticket", instanceId: "a", direction: 0 }] } },
    { type: "choose", turn: 1, command: { items: [{ kind: "direction-ticket", instanceId: "a", direction: 1.5 }] } },
    { type: "choose", turn: 1, command: { items: [{ kind: "direction-ticket", instanceId: "a", direction: "1" }] } },
    { type: "adjust", turn: 1 }, { type: "adjust", turn: 1, decision: { instanceId: "a", delta: 4 } },
    { type: "adjust", turn: 1, decision: { instanceId: "a", delta: 1, reroll: true } },
    { type: "discard", turn: 1 }, { type: "discard", turn: 1, instanceId: "a".repeat(65) },
  ])("refuses the decision %j", (value) => {
    expect(parse(value)).toBe("bad-message");
  });

  it("refuses broken JSON and oversized text", () => {
    expect(parseClientMessage("{", VERSIONS)).toBe("bad-message");
    expect(parseClientMessage(`${JSON.stringify({ type: "leave" })}${" ".repeat(MAX_CLIENT_MESSAGE_LENGTH)}`, VERSIONS)).toBe("bad-message");
  });
});

describe("parseServerMessage", () => {
  const room = { code: "B2C3D4", phase: "lobby", hostId: 1, goal: "yamanote-loop", players: [{ id: 1, name: "A", connected: true, atResult: false }] };

  it("accepts each message", () => {
    for (const message of [
      { type: "joined", playerId: 1, key: "k", room }, { type: "room", room }, { type: "error", error: "room-full" },
    ]) expect(parseServerMessage(JSON.stringify(message))).toEqual(message);
  });

  it("accepts the messages of a game", () => {
    const game = { startedAt: 1, goal: "special-rapid", turn: 1, step: "choose", remainingMs: 20_000, waiting: [1], idle: [], gone: [2], players: [], ranking: null };
    for (const message of [
      { type: "game", game, completedSegmentIds: [], history: [] }, { type: "step", game, records: [], discarded: [] },
      { type: "waiting", turn: 1, step: "adjust", waiting: [], idle: [1], gone: [], remainingMs: null },
    ]) expect(parseServerMessage(JSON.stringify(message))).toEqual(message);
    expect(parseServerMessage(JSON.stringify({ type: "game", game: { ...game, step: "nap" }, completedSegmentIds: [], history: [] }))).toBeNull();
    expect(parseServerMessage(JSON.stringify({ type: "step", game: { ...game, goal: undefined }, records: [], discarded: [] }))).toBeNull();
    expect(parseServerMessage(JSON.stringify({ type: "step", game }))).toBeNull();
    expect(parseServerMessage(JSON.stringify({ type: "waiting", turn: 1, step: "adjust", waiting: [] }))).toBeNull();
  });

  it.each([
    { type: "error", error: "unknown" }, { type: "room" }, { type: "joined", room },
    { type: "room", room: { ...room, phase: "nap" } }, { type: "room", room: { ...room, goal: "moon" } }, { type: "room", room: { ...room, players: [{ id: 1 }] } },
  ])("refuses %j", (value) => {
    expect(parseServerMessage(JSON.stringify(value))).toBeNull();
  });
});
