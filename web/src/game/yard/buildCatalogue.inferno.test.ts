import { describe, expect, it } from "vitest";
import type { BaseLoadResponse, BuildingData, ResourceCaps, Resources } from "@/api/types";
import { INFERNO_BUILDABLE_TYPES } from "./buildingCostData";
import {
  buildableTypesFor,
  BuildCategory,
  buildOffer,
  buildOffers,
  catalogueFor,
  categoryOf,
  INFERNO_BUILD_CATALOGUE,
  INFERNO_MENU_TYPES,
  type BuildContext,
} from "./buildCatalogue";
import { readYard } from "./yardModel";

/**
 * The Inferno yard's build menu (WP 1.19), read against the Inferno props
 * table: Bone Cruncher `costs[0]` = 750 Coal, 15 s, Under Hall 1; the Quake
 * Tower allowed from Under Hall 3.
 */

const T0 = 2_000_000;
const CAPS: ResourceCaps = { r1: 1_600, r2: 1_600, r3: 1_600, r4: 1_600 };

const building = (id: number, t: number, extra: Partial<BuildingData> = {}): BuildingData => ({
  id,
  t,
  X: id * 100,
  Y: 0,
  ...extra,
});

const inferno = (buildings: BuildingData[], resources: Resources, researchdata = {}): BuildContext => {
  const save = {
    error: 0,
    currenttime: T0,
    savetime: T0,
    resources,
    credits: 0,
    buildingdata: Object.fromEntries(buildings.map((one) => [String(one.id), one])),
    buildinghealthdata: {},
    storedata: {},
    researchdata,
  } as unknown as BaseLoadResponse;
  const yard = readYard(save);
  return {
    yard,
    kind: "inferno",
    save,
    resources,
    credits: 0,
    caps: CAPS,
    workers: yard.workers,
    now: () => T0,
  };
};

const UNDER_HALL = (level: number) => building(1, 14, { l: level });

describe("the Inferno build menu", () => {
  it("offers the twenty types the server builds, in Flash's tabs and order", () => {
    expect([...INFERNO_MENU_TYPES].sort((a, b) => a - b)).toEqual([...INFERNO_BUILDABLE_TYPES]);
    expect(INFERNO_BUILD_CATALOGUE.map((tab) => tab.types)).toEqual([
      [1, 2, 3, 4, 6],
      [12, 8, 26, 128, 13, 16, 116, 10, 9],
      [21, 129, 130, 132, 24, 17],
      [],
    ]);
  });

  it("is picked by the Inferno kind", () => {
    expect(catalogueFor("inferno")).toBe(INFERNO_BUILD_CATALOGUE);
    expect(buildableTypesFor("inferno")).toBe(INFERNO_MENU_TYPES);
    expect(categoryOf(129, "inferno")).toBe(BuildCategory.DEFENSIVE);
    expect(categoryOf(128, "inferno")).toBe(BuildCategory.BUILDINGS);
    // Surface-only buildings are not on the menu.
    expect(categoryOf(5, "inferno")).toBeNull();
    expect(categoryOf(20, "inferno")).toBeNull();
  });

  it("prices a tile in the Inferno's own table and resources", () => {
    const offer = buildOffer(1, inferno([UNDER_HALL(1)], { r1: 0, r2: 1_000, r3: 0, r4: 0 }));
    expect(offer?.cost).toEqual({ r1: 0, r2: 750, r3: 0, r4: 0 });
    expect(offer?.seconds).toBe(15);
    expect(offer?.gate).toBeNull();
    expect(offer?.needs[0]).toEqual({ kind: "townHall", level: 1, met: true });
  });

  it("locks what the Under Hall does not allow yet", () => {
    const offer = buildOffer(129, inferno([UNDER_HALL(2)], { r1: 1e6, r2: 1e6, r3: 1e6, r4: 1e6 }));
    expect(offer?.status).toBe("locked");
    expect(offer?.gate).toEqual({ reason: "townHall", have: 2, need: 3 });
  });

  it("measures a shortfall against the Inferno purse", () => {
    const offer = buildOffer(1, inferno([UNDER_HALL(1)], { r2: 500 }));
    expect(offer?.gate).toEqual({ reason: "shortfall", shortfall: { r1: 0, r2: 250, r3: 0, r4: 0 }, overCap: false });
  });

  it("lists no decorations: storage is the main yard's", () => {
    const context = inferno([UNDER_HALL(1)], {}, { b28: 3 });
    expect(buildOffers(BuildCategory.DECORATIONS, context)).toEqual([]);
  });
});

/**
 * The bigger Inferno yard (beta 12, owner 5 Dec 2026): what the menu offers at
 * Under Hall 6 to 10, written out by hand from the desk answers.
 */
describe("the Inferno build menu at Under Hall 6-10 (beta 12)", () => {
  const RICH = { r1: 1e9, r2: 1e9, r3: 1e9, r4: 1e9 };
  const BIG_CAPS: ResourceCaps = { r1: 1e9, r2: 1e9, r3: 1e9, r4: 1e9 };
  /** The offer for one more `type` with `have` of them standing at Under Hall `hall`. */
  const offerAt = (type: number, hall: number, have: number) => {
    const extra = Array.from({ length: have }, (_, i) => building(100 + i, type, { l: 1 }));
    return buildOffer(type, { ...inferno([UNDER_HALL(hall), ...extra], RICH), caps: BIG_CAPS });
  };

  it.each([
    // [type, Under Hall, have, gate]
    [128, 6, 2, { reason: "limit", have: 2, allowed: 2, next: 7 }],
    [128, 7, 1, null],
    [128, 3, 1, { reason: "limit", have: 1, allowed: 1, next: 4 }],
    [128, 8, 3, { reason: "limit", have: 3, allowed: 3, next: 9 }],
    [128, 9, 3, null],
    [128, 10, 4, { reason: "limit", have: 4, allowed: 4, next: null }],
    [6, 6, 5, { reason: "limit", have: 5, allowed: 5, next: 7 }],
    [6, 7, 5, null],
    [6, 8, 6, { reason: "limit", have: 6, allowed: 6, next: 9 }],
    [6, 9, 6, null],
    [6, 10, 7, { reason: "limit", have: 7, allowed: 7, next: null }],
  ] as const)("type %i at Under Hall %i with %i standing: %o", (type, hall, have, gate) => {
    const offer = offerAt(type, hall, have);
    if (gate === null) expect(offer?.gate).toBeNull();
    else expect(offer?.gate).toMatchObject(gate);
  });

  it.each([
    [6, 220],
    [7, 260],
    [8, 280],
    [9, 300],
    [10, 320],
  ] as const)("Blocks at Under Hall %i: %i", (hall, cap) => {
    expect(offerAt(17, hall, cap - 1)?.gate).toBeNull();
    expect(offerAt(17, hall, cap)?.gate).toMatchObject({ reason: "limit", have: cap, allowed: cap });
  });
});
