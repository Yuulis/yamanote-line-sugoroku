/** The parts of the room screens that need no browser: texts, the invitation, and what is kept on the device. */
import { describe, expect, it } from "vitest";
import { EDITIONS } from "../../src/features/editions/registry";
import { invitationHash, invitedCode, mayHoldSeat, SEAT_STORAGE_KEY } from "../../src/features/multiplayer/loadMultiplayer";
import { readPlayerName, writePlayerName } from "../../src/features/multiplayer/playerName";
import { ROOM_ERRORS, type RoomView } from "../../src/features/multiplayer/protocol";
import { RACE_GOALS, RACE_RULESET } from "../../src/features/multiplayer/raceGoals";
import { roomVersions } from "../../src/features/multiplayer/useRoom";
import { lobbyNews, problemText, spacedCode } from "../../src/features/multiplayer/roomText";

const AOI = { id: 1, name: "あおい", connected: true, atResult: false };
const KENTA = { id: 2, name: "けんた", connected: true, atResult: false };

function lobby(players: RoomView["players"], hostId = 1): RoomView {
  return { code: "K7M4QX", phase: "lobby", hostId, goal: "yamanote-loop", players };
}

function memory(): Storage {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
    removeItem: (key: string) => void values.delete(key),
  } as Storage;
}

const BLOCKED = { getItem: () => { throw new Error("blocked"); }, setItem: () => { throw new Error("blocked"); } } as unknown as Storage;

describe("lobbyNews", () => {
  it.each([
    ["a new player", [AOI], [AOI, KENTA], "けんたさんが入りました。参加者は2人です。"],
    ["a player who left", [AOI, KENTA], [AOI], "けんたさんが抜けました。参加者は1人です。"],
    ["a lost connection", [AOI, KENTA], [AOI, { ...KENTA, connected: false }], "けんたさんの接続が切れました。参加者は2人です。"],
    ["a player who came back", [AOI, { ...KENTA, connected: false }], [AOI, KENTA], "けんたさんが戻りました。参加者は2人です。"],
    ["a player who is done with the result", [AOI, { ...KENTA, atResult: true }], [AOI, KENTA], "けんたさんが待合室に戻りました。参加者は2人です。"],
    ["nothing", [AOI, KENTA], [AOI, KENTA], ""],
  ])("tells of %s", (_what, before, now, text) => {
    expect(lobbyNews(lobby(before), lobby(now), 1)).toBe(text);
  });

  it("tells of another goal", () => {
    expect(lobbyNews(lobby([AOI, KENTA]), { ...lobby([AOI, KENTA]), goal: "osaka-loop" }, 1)).toBe("目標は大阪環状線一周になりました。");
  });

  it("tells the player who becomes the host", () => {
    const news = lobbyNews(lobby([AOI, KENTA]), lobby([KENTA], 2), 2);
    expect(news).toBe("あおいさんが抜けました。参加者は1人です。あなたがホストになりました。");
  });
});

describe("the goals of a room", () => {
  it("are goals of the edition under the same rules, which the versions name", () => {
    expect(RACE_GOALS.map(({ label }) => label)).toEqual(["山手線一周", "大阪環状線一周", "新快速"]);
    for (const goal of RACE_GOALS) {
      expect(EDITIONS[0].goals!.find(({ id }) => id === goal.id)).toMatchObject({ config: goal.config, ticket: goal.ticket });
      expect(RACE_RULESET.split("+")).toContain(goal.config.rulesetVersion);
    }
    expect(roomVersions("data-1")).toMatchObject({ ruleset: RACE_RULESET, dataVersion: "data-1" });
  });
});

describe("problemText", () => {
  it("has something to say about every refusal of the server", () => {
    for (const code of ROOM_ERRORS) {
      expect(problemText(code).title).not.toBe("");
      expect(problemText(code).detail).not.toBe("");
    }
  });

  it("offers a reload to an outdated app and another try to a full room", () => {
    expect(problemText("version-mismatch").remedy).toBe("reload");
    expect(problemText("room-full").remedy).toBe("retry");
    expect(problemText("room-not-found").remedy).toBeNull();
    // Whoever was in the room must not be told to check the code.
    expect(problemText("room-not-found", true)).toEqual(problemText("room-closed", true));
    expect(problemText("room-not-found", true).title).toBe("ルームが閉じました");
    expect(problemText("unreachable", true)).toEqual(problemText("unreachable"));
  });
});

describe("the invitation", () => {
  it("survives the way through the address", () => {
    expect(invitedCode(invitationHash("K7M4QX"))).toBe("K7M4QX");
    expect(spacedCode("K7M4QX")).toBe("K7M 4QX");
  });

  it("is not seen in other addresses", () => {
    expect(invitedCode("")).toBeNull();
    expect(invitedCode("#credits")).toBeNull();
  });
});

describe("what the device keeps", () => {
  it("fills in the last name", () => {
    const storage = memory();
    expect(readPlayerName(storage)).toBe("");
    writePlayerName(storage, "あおい");
    expect(readPlayerName(storage)).toBe("あおい");
  });

  it("knows of a seat without loading multiplayer", () => {
    const storage = memory();
    expect(mayHoldSeat(storage)).toBe(false);
    storage.setItem(SEAT_STORAGE_KEY, "{}");
    expect(mayHoldSeat(storage)).toBe(true);
  });

  it.each([["no storage", null], ["a blocked storage", BLOCKED]])("does without with %s", (_what, storage) => {
    expect(mayHoldSeat(storage)).toBe(false);
    expect(readPlayerName(storage)).toBe("");
    expect(() => writePlayerName(storage, "あおい")).not.toThrow();
  });
});
