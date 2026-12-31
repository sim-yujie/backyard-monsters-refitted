import { describe, expect, it } from "vitest";
import { housingBuildings, housingCapacity } from "@/game/monsters/housing";

const NOW = 1_800_000_000;
const yard = (compounds: readonly object[], storedata: object = {}) =>
  ({
    type: "inferno",
    buildingdata: Object.fromEntries(compounds.map((one, i) => [String(i + 1), { id: i + 1, t: 128, X: 0, Y: 0, ...one }])),
    buildinghealthdata: {},
    storedata,
  }) as never;

/** The same figures as the server's (`biggerYard.test.ts`). */
describe("Compound room", () => {
  it("is one size a level, a quarter more with Housing Expansion", () => {
    expect([1, 2, 3, 4, 5, 6].map((l) => housingCapacity(yard([{ l }]), NOW))).toEqual([200, 300, 520, 640, 900, 1200]);
    expect(housingCapacity(yard([{ l: 6 }], { EXHI: { e: NOW + 60 } }), NOW)).toBe(1500);
  });

  it("an old Compound keeps its room until all of them hold more, and the blocks add up", () => {
    const totals = [1, 2, 3, 4, 5, 6].map((l) => housingCapacity(yard([{ l: 6, kl: 6 }, { l }]), NOW));
    expect(totals).toEqual([1820, 1820, 1820, 1840, 2100, 2400]);
    expect(housingBuildings(yard([{ l: 6, kl: 6 }, { l: 1 }]), NOW).map((row) => [row.capacity, row.kept])).toEqual([[1620, 420], [200, undefined]]);
    expect(housingCapacity(yard([{ l: 6, kl: 6 }], { EXHI: { e: NOW + 60 } }), NOW)).toBe(2275);
  });

  it("a running upgrade counts once done, and an old Compound too damaged to house keeps nothing", () => {
    expect(housingCapacity(yard([{ l: 5, kl: 6, cU: 60 }]), NOW)).toBe(1140);
    expect(housingCapacity(yard([{ l: 6, kl: 6, hp: 0 }, { l: 4 }]), NOW)).toBe(640);
  });
});
