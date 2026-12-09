import { afterEach, describe, expect, it, vi } from "vitest";

const posted: unknown[] = [];
vi.mock("@/api/http", () => ({
  postJson: vi.fn(async (_path: string, body: unknown) => {
    posted.push(body);
    return { error: 0, settings: {} };
  }),
}));

const { outpostBonusCollapsed, resetOutpostBonusSetting, setOutpostBonusCollapsed } = await import(
  "./outpostBonusSetting"
);

afterEach(() => {
  resetOutpostBonusSetting();
  posted.length = 0;
});

describe("the outpost bonus panel's fold, one choice for every outpost", () => {
  it("follows each outpost's load until the player chooses on this page", () => {
    expect(outpostBonusCollapsed(true)).toBe(true);
    expect(outpostBonusCollapsed(false)).toBe(false);
    expect(outpostBonusCollapsed(undefined)).toBe(false);
  });

  it("a choice here holds for every outpost after it, and is kept on the account", async () => {
    await setOutpostBonusCollapsed(true);
    expect(outpostBonusCollapsed(false)).toBe(true);
    expect(outpostBonusCollapsed(undefined)).toBe(true);
    expect(posted).toEqual([{ outpostBonusCollapsed: true }]);
  });

  it("keeps the choice for this page when the account cannot be reached", async () => {
    const { postJson } = await import("@/api/http");
    vi.mocked(postJson).mockRejectedValueOnce(new Error("offline"));
    await setOutpostBonusCollapsed(false);
    expect(outpostBonusCollapsed(true)).toBe(false);
  });
});
