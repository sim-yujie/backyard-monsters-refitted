import { describe, expect, it } from "vitest";
import { loadWallMode, saveWallMode } from "./wallMode";

const store = (): Storage => {
  const held = new Map<string, string>();
  return {
    getItem: (key: string) => held.get(key) ?? null,
    setItem: (key: string, value: string) => void held.set(key, value),
  } as unknown as Storage;
};

describe("the remembered way walls go down (owner, 31 Dec 2026)", () => {
  it("is Row until the player picks Single, and Row again after", () => {
    const storage = store();
    expect(loadWallMode(storage)).toBe("row");
    saveWallMode("single", storage);
    expect(loadWallMode(storage)).toBe("single");
    saveWallMode("row", storage);
    expect(loadWallMode(storage)).toBe("row");
  });

  it("is Row with no store or one that throws", () => {
    const broken = {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("full");
      },
    } as unknown as Storage;
    expect(loadWallMode(null)).toBe("row");
    expect(loadWallMode(broken)).toBe("row");
    expect(() => saveWallMode("single", broken)).not.toThrow();
  });
});
