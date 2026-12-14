import { afterEach, describe, expect, it, vi } from "vitest";

let userId: number | null = 2503;
vi.mock("@/api/auth", () => ({ getSession: () => (userId === null ? null : { userId }) }));

const { forgetOwnShield, noteOwnShield, ownShieldLeft } = await import("./ownShield");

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
