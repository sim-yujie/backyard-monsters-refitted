import { memoryRedis } from "../../../testing/memoryRedis.js";
import { describe, expect, mock, test } from "bun:test";
import type { Save } from "../../../database/models/save.model.js";

const store = new Map<string, string>();
const kept = () => JSON.parse(store.get("takeover-grant:900") ?? "null")?.offered;
let cell: { x: number; y: number } | null = { x: 240, y: 208 };

mock.module("../../../server.js", () => ({
  postgres: { em: { findOne: async () => cell } },
  redis: memoryRedis(store),
}));

const { takeoverOffer } = await import("./takeoverOffer.js");
const { STARTER_KITS } = await import("../../../game-data/starterKits.js");
const { kitBuildings } = await import("../../yard/starterKit.js");

const grant = { attackerid: 2505, basesaveid: 900, baseid: "2000240208", expiresAt: 1_800_000_600 };
// A Regular Starter Kit outpost: 10,000,000 of each (outpostValue.test.ts). The
// stored empirevalue would price at 28,000,000; it is never read.
const outpost = {
  baseid: "2000240208",
  buildingdata: kitBuildings(STARTER_KITS[0]!, "shiny", {}).buildingdata,
  empirevalue: 10_000_000,
} as unknown as Save;
const takerAt = (homebase: string[]) => ({ homebase }) as unknown as Save;

describe("takeoverOffer", () => {
  test("the grant's end and the price takeoverCell will charge", async () => {
    expect(await takeoverOffer(grant, takerAt(["100", "100"]), outpost)).toEqual({
      baseid: "2000240208",
      expiresAt: 1_800_000_600,
      resources: 10_000_000,
      shiny: expect.any(Number),
      adjacent: false,
    });
  });

  test("never dearer than what they were shown before; cheaper is shown, and kept", async () => {
    // The key lives as long as the chance does.
    const live = { ...grant, expiresAt: Math.floor(Date.now() / 1000) + 600 };
    const start = (grant: object) => store.set("takeover-grant:900", JSON.stringify(grant));
    const lower = { ...live, offered: { resources: 9_000_000, shiny: 5 } };
    start(lower);
    expect(await takeoverOffer(lower, takerAt(["100", "100"]), outpost)).toMatchObject({ resources: 9_000_000, shiny: 5 });
    expect(kept()).toEqual({ resources: 9_000_000, shiny: 5 });
    const higher = { ...live, offered: { resources: 90_000_000, shiny: 90_000_000 } };
    start(higher);
    const { resources, shiny } = await takeoverOffer(higher, takerAt(["100", "100"]), outpost);
    expect(resources).toBe(10_000_000);
    expect(kept()).toEqual({ resources: 10_000_000, shiny: shiny! });
  });

  test("next to the taker's main yard it is half", async () => {
    const offer = await takeoverOffer(grant, takerAt(["240", "207"]), outpost);
    expect(offer).toMatchObject({ resources: 5_000_000, adjacent: true });
  });

  test("with no map cell the place comes from the base id", async () => {
    cell = null;
    const offer = await takeoverOffer(grant, takerAt(["240", "207"]), outpost);
    expect(offer).toMatchObject({ resources: 5_000_000, adjacent: true });
    cell = { x: 240, y: 208 };
  });
});
