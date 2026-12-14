import { afterEach, describe, expect, it, vi } from "vitest";

let userId: number | null = 2503;
vi.mock("@/api/auth", () => ({ getSession: () => (userId === null ? null : { userId }) }));

const { attackEndsShield, forgetOwnShield, noteOwnShield, ownShieldLeft } = await import("./ownShield");

const NOW_MS = 1_800_000_000_000;
const NOW = NOW_MS / 1000;

describe("the player's own shield, as the last own-yard answer had it", () => {
  afterEach(() => {
    userId = 2503;
    forgetOwnShield();
  });

  it("counts down from the answer's `protected`, on the server's clock", () => {
    // The server's clock is 60 s ahead of this page's.
    noteOwnShield({ protected: NOW + 60 + 7 * 86_400, currenttime: NOW + 60 }, NOW_MS);
    expect(ownShieldLeft(NOW_MS)).toBe(7 * 86_400);
    expect(ownShieldLeft(NOW_MS + 3_600_000)).toBe(7 * 86_400 - 3_600);
  });

  it("reads 0 once it ran out, with none, or before any answer", () => {
    expect(ownShieldLeft(NOW_MS)).toBe(0);
    noteOwnShield({ protected: NOW - 1, currenttime: NOW }, NOW_MS);
    expect(ownShieldLeft(NOW_MS)).toBe(0);
    noteOwnShield({ protected: 0, currenttime: NOW }, NOW_MS);
    expect(ownShieldLeft(NOW_MS)).toBe(0);
  });

  it("is forgotten when an attack ends it, and another account never reads it", () => {
    noteOwnShield({ protected: NOW + 3_600, currenttime: NOW }, NOW_MS);
    userId = 9;
    expect(ownShieldLeft(NOW_MS)).toBe(0);
    userId = 2503;
    expect(ownShieldLeft(NOW_MS)).toBe(3_600);
    forgetOwnShield();
    expect(ownShieldLeft(NOW_MS)).toBe(0);
  });
});

describe("which attacks end the shield (the server's `baseModeAttack`)", () => {
  it("a player's yard on either Map Room, a Map Room 2 outpost and a Map Room 2 wild camp", () => {
    expect(attackEndsShield({ kind: "main" })).toBe(true);
    expect(attackEndsShield({ kind: "main", mapversion: 1 })).toBe(true);
    expect(attackEndsShield({ kind: "outpost" })).toBe(true);
    expect(attackEndsShield({ kind: "wild" })).toBe(true);
  });

  it("not a Map Room 1 tribe, a Brukkarg event yard, the Frozen Wasteland or the Inferno map", () => {
    expect(attackEndsShield({ kind: "wild", mapversion: 1 })).toBe(false);
    expect(attackEndsShield({ kind: "wild", mapversion: 1, eventYard: {} as never })).toBe(false);
    expect(attackEndsShield({ kind: "wild", mapversion: 1, wasteland: {} as never, frostmaw: true })).toBe(false);
    expect(attackEndsShield({ kind: "wild", infernoTribe: true })).toBe(false);
    expect(attackEndsShield({ kind: "main", infernoPlayer: true })).toBe(false);
    expect(attackEndsShield({ kind: "wild", descentYard: 3 })).toBe(false);
    expect(attackEndsShield({ kind: "wild", pitFloor: 1 })).toBe(false);
  });
});
