import { describe, expect, it } from "vitest";
import type { BaseLoadResponse, BuildingData } from "@/api/types";
import { fillLimits, fundsFor, hatchMonsters, previewAdd, queueRefund, readHatchYard } from "./hatchPlan";
import { hccInfernoMonsters, infernoHatchOf, magmaPurse } from "./hccInferno";

/**
 * Inferno monsters in the main yard's HCC (owner, 13 Dec 2026; the server's
 * `hccInferno.ts`). Numbers: Spurtz (IC1) 2,000 Magma at Inferno Academy 3,
 * Zagnoid (IC2) 4,000 at 2; Pokey (C1) 250 goo at 1.
 */

const T0 = 2_000_000;

const building = (id: number, t: number, l: number): BuildingData => ({ id, t, l, X: id * 40, Y: 0 });

/** A main yard with an HCC and three idle-free hatcheries, 10M goo and 30,000 of 100,000 Magma. */
const saveOf = (extra: Partial<BaseLoadResponse> = {}): BaseLoadResponse =>
  ({
    error: 0,
    type: "main",
    currenttime: T0,
    savetime: T0,
    resources: { r1: 0, r2: 0, r3: 0, r4: 10_000_000 },
    iresources: { r1: 0, r2: 0, r3: 0, r4: 30_000, r1max: 100_000, r2max: 100_000, r3max: 100_000, r4max: 100_000 },
    credits: 0,
    buildingdata: Object.fromEntries(
      [building(1, 15, 6), building(20, 16, 1)].map((one) => [String(one.id), one]),
    ),
    buildinghealthdata: {},
    storedata: {},
    lockerdata: { C1: { t: 2 } },
    // Flash left `IC…` entries at 1 in the main Academy: the Inferno levels win.
    academy: { C1: { level: 1 }, IC1: { level: 1 } },
    infernohatch: { IC1: 3, IC2: 2 },
    monsters: { saved: T0, housed: {}, hcc: [] },
    ...extra,
  }) as unknown as BaseLoadResponse;

describe("which Inferno monsters the HCC offers", () => {
  it("the unlocked ones, at their Inferno Academy levels, on the main yard only", () => {
    expect(infernoHatchOf(saveOf())).toEqual({ IC1: 3, IC2: 2 });
    expect(hccInfernoMonsters(saveOf()).map((one) => one.id)).toEqual(["IC1", "IC2"]);
    expect(infernoHatchOf(saveOf({ type: "outpost" }))).toEqual({});
    expect(infernoHatchOf(saveOf({ type: "inferno" }))).toEqual({});
    const { infernohatch: _none, ...beforeDescent } = saveOf();
    expect(infernoHatchOf(beforeDescent)).toEqual({});
    // A surface id or junk is ignored; a bad level reads as 1.
    expect(infernoHatchOf(saveOf({ infernohatch: { C1: 6, IC3: Number.NaN } }))).toEqual({ IC3: 1 });
  });

  it("are listed after the surface monsters, only with the HCC, priced in Magma", () => {
    const rows = hatchMonsters(saveOf(), "surface", true);
    const inferno = rows.filter((row) => row.magma);
    expect(inferno.map((row) => [row.monster.id, row.level, row.price])).toEqual([
      ["IC1", 3, 2000],
      ["IC2", 2, 4000],
    ]);
    expect(rows.slice(-2)).toEqual(inferno);
    expect(rows.slice(0, -2).every((row) => !row.magma && !row.monster.id.startsWith("IC"))).toBe(true);
    expect(hatchMonsters(saveOf(), "surface", false).some((row) => row.magma)).toBe(false);
    expect(hatchMonsters(saveOf(), "inferno", true).some((row) => row.magma)).toBe(false);
  });
});

describe("paying in Magma", () => {
  it("reads the purse and the Inferno levels into the yard", () => {
    const yard = readHatchYard(saveOf(), T0);
    expect(yard.magma).toBe(30_000);
    expect(yard.levels["IC1"]).toBe(3);
    expect(fundsFor(yard, "IC1")).toBe(30_000);
    expect(fundsFor(yard, "C1")).toBe(10_000_000);
    expect(magmaPurse(saveOf())).toEqual({ held: 30_000, cap: 100_000 });
    expect(readHatchYard(saveOf({ type: "outpost" }), T0).magma).toBeNull();
  });

  it("an add stops where the Magma does, goo or not", () => {
    const yard = readHatchYard(saveOf(), T0);
    expect(previewAdd(yard, "hcc", "IC1", 20)).toMatchObject({ added: 15, stoppedBy: "goo", cost: 30_000 });
    expect(fillLimits(yard, "hcc", "IC2")).toMatchObject({ goo: 7, fill: 7, limitedBy: "goo" });
    expect(previewAdd(yard, "hcc", "C1", 2)).toMatchObject({ added: 2, cost: 500 });
  });

  it("Clear all says the goo and the Magma apart", () => {
    const yard = readHatchYard(saveOf(), T0);
    const queue: [string, number, number][] = [
      ["IC1", 4, 3],
      ["C1", 2, 1],
      ["IC2", 1, 2],
    ];
    expect(queueRefund(queue, yard)).toBe(500);
    expect(queueRefund(queue, yard, true)).toBe(4 * 2000 + 4000);
    // Without a purse (an outpost, the Inferno yard), everything is the yard's own.
    expect(queueRefund([["C1", 2, 1]])).toBe(500);
  });
});
