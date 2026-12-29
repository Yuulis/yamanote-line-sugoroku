import { describe, expect, it } from "vitest";
import { isRoomCode } from "../../src/features/multiplayer/protocol";
import { clientKey } from "../src/clientKey";
import { generateRoomCode } from "../src/roomCode";

it("generates valid codes that vary", () => {
  const codes = Array.from({ length: 1000 }, generateRoomCode);
  expect(codes.every(isRoomCode)).toBe(true);
  // A repeat is possible by chance, many are not.
  expect(new Set(codes).size).toBeGreaterThan(990);
});

describe("clientKey", () => {
  it.each([
    ["203.0.113.7", "203.0.113.7"],
    ["2001:db8:1:2:3:4:5:6", "2001:db8:1:2"],
    ["2001:DB8:0001:2::9", "2001:db8:1:2"],
    ["2001:db8::1", "2001:db8:0:0"],
    ["::1", "0:0:0:0"],
    [null, "unknown"],
  ])("maps %s to %s", (ip, key) => {
    expect(clientKey(ip)).toBe(key);
  });
});
