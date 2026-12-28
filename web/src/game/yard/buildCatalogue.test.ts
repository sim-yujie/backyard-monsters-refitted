import { setRadioTowerOn } from "@/game/radio/radioTower";
import { existsSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { BaseLoadResponse, BuildingData, ResourceCaps, Resources } from "@/api/types";
import { outpostTraitsOf, quantityOf, rowOf } from "./buildingCosts";
import { OUTPOST_COST_ROWS } from "./buildingCostData";
import {
  allowedAt,
  BUILD_CATALOGUE,
  BUILDABLE_TYPES,
  buildableTypesFor,
  BuildCategory,
  buildOffer,
  buildOffers,
  buildsAtOnce,
  catalogueFor,
  categoryOf,
  decorationOffers,
  nextHallAllowing,
  OUTPOST_BUILD_CATALOGUE,
  OUTPOST_BUILDABLE_TYPES,
  pageCount,
  pageOf,
  sortOffers,
  type BuildContext,
} from "./buildCatalogue";
import { buttonFile } from "./buildButtonArt";
import { hasArt } from "./buildingArt";
import { DECORATIONS_FOR_SALE, DecorKind } from "./decorShop";
import { readYard } from "./yardModel";

/**
 * The build menu's tiles and their one reason, in the server's order
 * (`server/src/services/yard/build.ts`): the hall's allowance, the limit, the
 * prerequisites, the resources, a free worker (not for walls and traps).
 *
 * Costs from the generated table: Cannon Tower `costs[0]` = 2,000 / 1,500 /
 * 500, 30 s, four at Town Hall 3; Block 1,000 twigs, 5 s; the Monster Academy
 * needs a level 2 Monster Locker; the Monster Lab needs Town Hall 5.
 */

const T0 = 2_000_000;
const RICH: Resources = { r1: 1e8, r2: 1e8, r3: 1e8, r4: 1e8 };
const CAPS: ResourceCaps = { r1: 5e8, r2: 5e8, r3: 5e8, r4: 5e8 };

const building = (id: number, t: number, extra: Partial<BuildingData> = {}): BuildingData => ({
  id,
  t,
  X: id * 100,
  Y: 0,
  ...extra,
});

interface Fixture {
  readonly buildings: BuildingData[];
  readonly resources?: Resources;
  readonly caps?: ResourceCaps | null;
  readonly credits?: number;
  readonly storedata?: BaseLoadResponse["storedata"];
  readonly researchdata?: BaseLoadResponse["researchdata"];
  readonly outpost?: boolean;
  /** Event coins, the decorations shop's purse (beta 7). */
  readonly eventCoins?: number;
  readonly infernostate?: BaseLoadResponse["infernostate"];
  readonly iresources?: BaseLoadResponse["iresources"];
}

const contextOf = (fixture: Fixture): BuildContext => {
  const save = {
    error: 0,
    currenttime: T0,
    savetime: T0,
    resources: fixture.resources ?? RICH,
    credits: fixture.credits ?? 1_000,
    buildingdata: Object.fromEntries(fixture.buildings.map((one) => [String(one.id), one])),
    buildinghealthdata: {},
    storedata: fixture.storedata ?? {},
    researchdata: fixture.researchdata ?? {},
    ...(fixture.infernostate && { infernostate: fixture.infernostate }),
    ...(fixture.iresources && { iresources: fixture.iresources }),
  } as unknown as BaseLoadResponse;
  const yard = readYard(save);
  return {
    yard,
    ...(fixture.outpost ? { kind: "outpost" as const } : {}),
    save,
    resources: save.resources ?? {},
    credits: save.credits ?? 0,
    eventCoins: fixture.eventCoins ?? 1_000,
    caps: fixture.caps === undefined ? CAPS : fixture.caps,
    workers: yard.workers,
    now: () => T0,
  };
};

const HALL = (level: number) => building(1, 14, { l: level });
const CANNON = 20;
const BLOCK = 17;

describe("the catalogue", () => {
  it("lists the server's buildable set exactly, each type once", () => {
    // `BUILDABLE_TYPES` in server/src/services/yard/build.ts.
    expect([...BUILDABLE_TYPES].sort((a, b) => a - b)).toEqual([
      1, 2, 3, 4, 5, 6, 8, 9, 10, 11, 12, 13, 15, 16, 17, 19, 20, 21, 22, 23, 24, 25, 26, 51, 113, 114,
      115, 116, 117, 118, 119, 129, 132, 133, 134, 150,
    ]);
    const all = BUILD_CATALOGUE.flatMap((category) => category.types);
    expect(new Set(all).size).toBe(all.length);
  });

  it("leaves out the Spurtz Cannons, Map Room 3 structures and the Town Hall", () => {
    for (const type of [14, 18, 136, 137, 138, 139, 140]) {
      expect(BUILDABLE_TYPES.has(type)).toBe(false);
    }
  });

  it("has the original's four tabs, filed by the props table's group (#157)", () => {
    // `YARD_PROPS.as` `group` 1 to 4, in `order` within each.
    expect(BUILD_CATALOGUE.map((category) => category.label)).toEqual([
      "Resources",
      "Buildings",
      "Defensive",
      "Decorations",
    ]);
    const buildings = BUILD_CATALOGUE.find((category) => category.id === BuildCategory.BUILDINGS);
    // The monster buildings sit under Buildings…
    for (const type of [8, 13, 15, 26]) expect(buildings?.types).toContain(type);
    // …and so do the Champion Cage and Chamber, beside them, not under
    // Defensive where the props table's `group` files them (#159).
    expect(buildings?.types.slice(5, 8)).toEqual([16, 114, 119]);
    const defensive = BUILD_CATALOGUE.find((category) => category.id === BuildCategory.DEFENSIVE);
    for (const type of [114, 119]) expect(defensive?.types).not.toContain(type);
  });

  it("every listed type has a build step", () => {
    for (const type of BUILDABLE_TYPES) expect(rowOf(type)?.[4][0]).toBeDefined();
  });

  it("walls and traps build at once; towers do not", () => {
    expect(buildsAtOnce(17)).toBe(true);
    expect(buildsAtOnce(24)).toBe(true);
    expect(buildsAtOnce(117)).toBe(true);
    expect(buildsAtOnce(20)).toBe(false);
  });

  it("reads quantity[hall], the last entry past the end", () => {
    expect(allowedAt([0, 2, 3], 1)).toBe(2);
    expect(allowedAt([0, 2, 3], 9)).toBe(3);
    expect(allowedAt([], 3)).toBe(0);
    expect(nextHallAllowing([0, 2, 3, 3, 4], 2, 3)).toBe(4);
    expect(nextHallAllowing([0, 2, 3], 2, 3)).toBeNull();
  });
});

describe("buildOffer", () => {
  it("a tower: cost, time, owned / allowed, the instant price, no gate", () => {
    const context = contextOf({ buildings: [HALL(3), building(2, CANNON)] });
    expect(buildOffer(CANNON, context)).toMatchObject({
      type: CANNON,
      category: BuildCategory.DEFENSIVE,
      cost: { r1: 2000, r2: 1500, r3: 500, r4: 0 },
      seconds: 30,
      atOnce: false,
      owned: 1,
      allowed: 4,
      instantPrice: 17,
      gate: null,
      instantGate: null,
    });
  });

  it("Sharper Tools shortens the time shown", () => {
    const context = contextOf({
      buildings: [HALL(3)],
      storedata: { BST: { q: 1, e: T0 + 60 } },
    });
    expect(buildOffer(CANNON, context)?.seconds).toBe(24);
  });

  it("a wall shows no time and needs no worker", () => {
    // The one worker is busy upgrading the hall.
    const context = contextOf({ buildings: [HALL(3), building(2, CANNON, { l: 1, cU: 500 })] });
    expect(buildOffer(BLOCK, context)).toMatchObject({ seconds: 0, atOnce: true, gate: null });
    expect(buildOffer(CANNON, context)?.gate).toEqual({ reason: "workers", total: 1, busy: 1 });
  });

  it("no hall: Build a Town Hall first", () => {
    expect(buildOffer(CANNON, contextOf({ buildings: [] }))?.gate).toEqual({
      reason: "townHall",
      have: 0,
      need: 1,
    });
  });

  it("the hall allows none yet: the Lab needs Town Hall 5", () => {
    const offer = buildOffer(116, contextOf({ buildings: [HALL(3)] }));
    expect(offer?.gate).toEqual({ reason: "townHall", have: 3, need: 5 });
    expect(offer?.instantGate).toEqual(offer?.gate);
    expect(offer?.allowed).toBe(0);
  });

  it("at the limit, before the prerequisites and the resources, naming the next hall", () => {
    const cannons = [2, 3, 4, 5].map((id) => building(id, CANNON));
    const offer = buildOffer(
      CANNON,
      contextOf({ buildings: [HALL(3), ...cannons], resources: { r1: 0, r2: 0, r3: 0, r4: 0 } }),
    );
    expect(offer?.gate).toEqual({ reason: "limit", have: 4, allowed: 4, next: 4 });
    expect(offer?.instantGate).toEqual(offer?.gate);
  });

  it("one still being built counts towards the limit", () => {
    const cannons = [2, 3, 4].map((id) => building(id, CANNON));
    const offer = buildOffer(
      CANNON,
      contextOf({ buildings: [HALL(3), ...cannons, building(5, CANNON, { cB: 20 })] }),
    );
    expect(offer?.gate?.reason).toBe("limit");
  });

  it("prerequisites before resources: the Academy needs a level 2 Locker", () => {
    const offer = buildOffer(
      26,
      contextOf({
        buildings: [HALL(3), building(2, 8, { l: 1 })],
        resources: { r1: 0, r2: 0, r3: 0, r4: 0 },
      }),
    );
    expect(offer?.gate).toEqual({ reason: "requirements", requirements: [[8, 1, 2]] });
  });

  it("short of resources: the shortfall, and whether it is over the cap", () => {
    const poor = contextOf({ buildings: [HALL(3)], resources: { r1: 500, r2: 1500, r3: 0, r4: 0 } });
    expect(buildOffer(CANNON, poor)?.gate).toEqual({
      reason: "shortfall",
      shortfall: { r1: 1500, r2: 0, r3: 500, r4: 0 },
      overCap: false,
    });

    const capped = contextOf({
      buildings: [HALL(3)],
      resources: { r1: 0, r2: 0, r3: 0, r4: 0 },
      caps: { r1: 1000, r2: 1e6, r3: 1e6, r4: 1e6 },
    });
    expect(buildOffer(CANNON, capped)?.gate).toMatchObject({ reason: "shortfall", overCap: true });
    // Instant charges no resources.
    expect(buildOffer(CANNON, capped)?.instantGate).toBeNull();
  });

  it("counts the Map Room the server adds to a Map Room 2 yard: 1 of 1, no second (owner 2026-09-28)", () => {
    // As `migrateYard` writes it: level 2, finished, placed by the server.
    const mapRoom = building(601, 11, { l: 2, X: -90, Y: -50 });
    const offer = buildOffer(11, contextOf({ buildings: [HALL(8), mapRoom] }));
    expect(offer).toMatchObject({ owned: 1, allowed: 1 });
    expect(offer?.gate).toEqual({ reason: "limit", have: 1, allowed: 1, next: null });
    expect(buildOffer(11, contextOf({ buildings: [HALL(8)] }))).toMatchObject({ owned: 0, allowed: 1 });
  });

  it("instant needs the Shiny", () => {
    const offer = buildOffer(CANNON, contextOf({ buildings: [HALL(3)], credits: 5 }));
    expect(offer?.gate).toBeNull();
    expect(offer?.instantGate).toEqual({ reason: "credits", need: 12 });
  });

  it("types the menu does not offer have no tile", () => {
    const context = contextOf({ buildings: [HALL(3)] });
    expect(buildOffer(14, context)).toBeNull();
    expect(buildOffer(999, context)).toBeNull();
  });

  it("the Radio Tower has a tile only while it is on, one a yard from Town Hall 2", () => {
    expect(buildOffer(113, contextOf({ buildings: [HALL(3)] }))).toBeNull();
    setRadioTowerOn(true);
    try {
      expect(buildOffer(113, contextOf({ buildings: [HALL(3)] }))).toMatchObject({ allowed: 1, seconds: 300, cost: { r1: 2000, r2: 2000, r3: 2000, r4: 0 } });
      expect(buildOffer(113, contextOf({ buildings: [HALL(1)] }))?.gate).toMatchObject({ reason: "townHall", need: 2 });
      expect(buildOffer(113, contextOf({ buildings: [HALL(9), building(2, 113, { l: 1 })] }))?.status).toBe("maxed");
    } finally {
      setRadioTowerOn(false);
    }
  });
});

describe("buildOffers", () => {
  it("a tab's tiles in the tab's order; decorations are Flash's sold ones with nothing stored", () => {
    const context = contextOf({ buildings: [HALL(3)] });
    expect(buildOffers(BuildCategory.RESOURCES, context).map((offer) => offer.type)).toEqual([
      1, 2, 3, 4, 6,
    ]);
    expect(buildOffers(BuildCategory.DECORATIONS, context).map((offer) => offer.type)).toEqual(
      DECORATIONS_FOR_SALE.map(([type]) => type),
    );
  });

  it("the Decorations tab lists every stored decoration first, free and at once (#128)", () => {
    const context = contextOf({
      buildings: [HALL(3)],
      researchdata: { b121: 1, bl121: 4, b28: 3, b20: 5, b30: 0, other: 1 },
    });
    const offers = buildOffers(BuildCategory.DECORATIONS, context);

    expect(offers.slice(0, 2).map((offer) => [offer.type, offer.stored, offer.price])).toEqual([
      [28, 3, undefined],
      [121, 1, undefined],
    ]);
    expect(offers[0]).toMatchObject({
      category: BuildCategory.DECORATIONS,
      cost: { r1: 0, r2: 0, r3: 0, r4: 0 },
      atOnce: true,
      status: "ready",
      gate: null,
    });
    expect(buildOffer(28, context)?.stored).toBe(3);
    // Nothing stored: bought for Shiny instead.
    expect(buildOffer(30, context)).toMatchObject({ stored: 0, price: 150 });
    // Not a decoration: a stored count means nothing, and it is built as ever.
    expect(buildOffer(20, context)?.stored).toBeNull();
  });

  it("an outpost has no decoration storage and sells none", () => {
    const context = contextOf({ buildings: [], researchdata: { b28: 3 }, outpost: true });
    expect(buildOffers(BuildCategory.DECORATIONS, context)).toEqual([]);
    expect(buildOffer(28, context)).toBeNull();
    expect(buildOffer(29, context)).toBeNull();
  });
});

describe("decorations sold for event coins (owner 2026-11-04, decision 29)", () => {
  it("lists stored ones, then the 73 Flash sold and this project's 40 in its tab's order, each type once", () => {
    const context = contextOf({ buildings: [HALL(3)], researchdata: { b29: 2, b70: 1 } });
    const offers = buildOffers(BuildCategory.DECORATIONS, context);

    expect(DECORATIONS_FOR_SALE).toHaveLength(73 + 40);
    // The Sun Dial (70) is not sold, but shows while one is stored.
    expect(offers.slice(0, 2).map((offer) => [offer.type, offer.stored])).toEqual([
      [29, 2],
      [70, 1],
    ]);
    const sold = offers.slice(2);
    expect(sold.map((offer) => offer.type)).toEqual(
      DECORATIONS_FOR_SALE.map(([type]) => type).filter((type) => type !== 29),
    );
    expect(new Set(offers.map((offer) => offer.type)).size).toBe(offers.length);
    // Flash's first sub-tab is Evil (the Monster Skull first), its last Premium.
    expect(sold[0]?.type).toBe(107);
    expect(sold.at(-1)?.type).toBe(101);
  });

  it("a sold tile carries Flash's price, finished at once, no worker, no limit", () => {
    const context = contextOf({ buildings: [HALL(3), building(5, 55)], eventCoins: 1_000 });
    expect(buildOffer(55, context)).toMatchObject({
      type: 55,
      category: BuildCategory.DECORATIONS,
      price: 5,
      stored: 0,
      cost: { r1: 0, r2: 0, r3: 0, r4: 0 },
      atOnce: true,
      status: "ready",
      gate: null,
    });
    expect(buildOffer(99, context)?.price).toBe(500);
    expect(buildOffer(49, context)?.price).toBe(125);
  });

  it("short of event coins: still listed and ready, gated on coins with what is missing", () => {
    const context = contextOf({ buildings: [HALL(3)], eventCoins: 100, credits: 10_000 });
    expect(buildOffer(28, context)).toMatchObject({
      price: 150,
      status: "ready",
      gate: { reason: "coins", need: 50 },
    });
    expect(buildOffer(55, context)?.gate).toBeNull();
  });

  it("what Flash hid (block) or priced 0 is not sold", () => {
    const context = contextOf({ buildings: [HALL(3)] });
    for (const type of [58, 59, 67, 69, 70, 110, 120, 121, 131, 135]) {
      expect(buildOffer(type, context)).toBeNull();
    }
  });

  it("every sold type has a build-menu picture on disk and art in the yard", () => {
    const buttons = new URL("../../../../server/public/assets/buildingbuttons/", import.meta.url);
    for (const [type] of DECORATIONS_FOR_SALE) {
      expect(existsSync(new URL(buttonFile(type), buttons)), `button for ${type}`).toBe(true);
      expect(hasArt(type), `yard art for ${type}`).toBe(true);
    }
  });
});

describe("the Decorations sub-tabs (Flash's Evil, Plants, Good, Flags, Premium)", () => {
  it("each lists its stored ones first, by Flash's order, then its ones for sale", () => {
    const context = contextOf({ buildings: [HALL(3)], researchdata: { b67: 1, b88: 2, b55: 1, b28: 4 } });
    const plants = decorationOffers(DecorKind.PLANTS, context);
    expect(plants.slice(0, 3).map((offer) => [offer.type, offer.stored])).toEqual([
      [55, 1],
      [67, 1],
      [88, 2],
    ]);
    // The autumn Leaf Pile and Rake, Turkey Topiary and Autumn Maple Tree (owner, 10 Nov 2026) lead the ones for sale,
    // then the new plants (24 Nov 2026).
    expect(plants.slice(3).map((offer) => offer.type)).toEqual([
      201, 205, 206, 228, 232, 229, 231, 230, 225, 226, 223, 224, 227, 66, 72, 91, 92, 94, 95, 93, 56, 90, 86, 89, 87,
    ]);
    expect(decorationOffers(DecorKind.FLAGS, context)[0]).toMatchObject({ type: 28, stored: 4 });
  });

  it("together hold the whole tab, 14, 27, 25, 24 and 23 with nothing stored", () => {
    const context = contextOf({ buildings: [HALL(3)] });
    const kinds = [DecorKind.EVIL, DecorKind.PLANTS, DecorKind.GOOD, DecorKind.FLAGS, DecorKind.PREMIUM];
    expect(kinds.map((kind) => decorationOffers(kind, context).length)).toEqual([14, 27, 25, 24, 23]);
    expect(kinds.flatMap((kind) => decorationOffers(kind, context).map((offer) => offer.type))).toEqual(
      buildOffers(BuildCategory.DECORATIONS, context).map((offer) => offer.type),
    );
  });

  it("an outpost has none", () => {
    const context = contextOf({ buildings: [], researchdata: { b28: 3 }, outpost: true });
    expect(decorationOffers(DecorKind.FLAGS, context)).toEqual([]);
  });
});

describe("status and needs (#157)", () => {
  it("ready: the count, and the hall and prerequisites ticked", () => {
    const context = contextOf({ buildings: [HALL(3), building(2, 15)] });
    const hatchery = buildOffer(13, context);
    expect(hatchery).toMatchObject({ status: "ready", owned: 0, allowed: 3, most: 5 });
    expect(hatchery?.needs).toEqual([
      { kind: "townHall", level: 1, met: true },
      { kind: "building", type: 15, count: 1, level: 1, met: true },
    ]);
  });

  it("locked by the hall: the hall the first one needs, unticked", () => {
    const lab = buildOffer(116, contextOf({ buildings: [HALL(3)] }));
    expect(lab?.status).toBe("locked");
    expect(lab?.needs[0]).toEqual({ kind: "townHall", level: 5, met: false });
  });

  it("locked by a prerequisite: the Control Centre wants three level 2 Hatcheries", () => {
    const hatcheries = [2, 3].map((id) => building(id, 13, { l: 2 }));
    const hcc = buildOffer(16, contextOf({ buildings: [HALL(3), ...hatcheries] }));
    expect(hcc?.status).toBe("locked");
    expect(hcc?.needs).toContainEqual({ kind: "building", type: 13, count: 3, level: 2, met: false });
  });

  it("at the limit for now: the next one needs the next hall", () => {
    const cannons = [2, 3, 4, 5].map((id) => building(id, CANNON));
    const offer = buildOffer(CANNON, contextOf({ buildings: [HALL(3), ...cannons] }));
    expect(offer?.status).toBe("limit");
    expect(offer?.needs[0]).toEqual({ kind: "townHall", level: 4, met: false });
  });

  it("all any hall allows: maxed, which earns the tick", () => {
    const locker = buildOffer(8, contextOf({ buildings: [HALL(3), building(2, 8)] }));
    expect(locker).toMatchObject({ status: "maxed", owned: 1, most: 1 });
  });

  it("sorts ready, locked, at the limit, all built; the tab's order within each", () => {
    const context = contextOf({
      buildings: [HALL(3), building(2, 8), building(3, 15), ...[4, 5, 6].map((id) => building(id, 13))],
    });
    const sorted = sortOffers(buildOffers(BuildCategory.BUILDINGS, context));
    const statuses = sorted.map((offer) => offer.status);
    expect(statuses).toEqual([...statuses].sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b)));
    expect(sorted.at(-1)?.type).toBe(8);
    expect(sorted.find((offer) => offer.type === 13)?.status).toBe("limit");
    // The General Store leads the tab and is ready, so it leads the sort too.
    expect(sorted[0]?.type).toBe(12);
  });
});

const ORDER = ["ready", "locked", "limit", "maxed"];

describe("pages", () => {
  it("ten to a page; an empty tab is one page; the page is clamped", () => {
    const items = Array.from({ length: 13 }, (_, index) => index);
    expect(pageCount(0)).toBe(1);
    expect(pageCount(10)).toBe(1);
    expect(pageCount(13)).toBe(2);
    expect(pageOf(items, 0)).toHaveLength(10);
    expect(pageOf(items, 1)).toEqual([10, 11, 12]);
    expect(pageOf(items, 7)).toEqual([10, 11, 12]);
    expect(pageOf([], 0)).toEqual([]);
  });
});

describe("the outpost catalogue", () => {
  const CORE = building(1, 112, { l: 1 });
  const outpost = (fixture: Fixture): BuildContext => ({ ...contextOf(fixture), kind: "outpost" });

  it("lists every type the outpost table lets a menu offer, less the Yard Planner", () => {
    // In a menu tab, not `block`ed, and allowed at core level 1
    // (`client/scripts/OUTPOST_YARD_PROPS.as`, research §1.2); the Yard
    // Planner (10) left out by the owner's decision of 2026-09-30.
    const offered = OUTPOST_COST_ROWS.filter(([type, , , group]) => {
      const blocked = outpostTraitsOf(type)?.[1] ?? true;
      return group >= 1 && group <= 4 && !blocked && quantityOf(type, 1, "outpost") > 0;
    }).map(([type]) => type);
    expect(offered).toContain(10);
    expect([...OUTPOST_BUILDABLE_TYPES].sort((a, b) => a - b)).toEqual(offered.filter((type) => type !== 10));
    expect([...OUTPOST_BUILDABLE_TYPES].sort((a, b) => a - b)).toEqual([
      1, 2, 3, 4, 5, 9, 13, 15, 16, 17, 20, 21, 22, 23, 24, 25, 115, 117, 118,
    ]);
  });

  it("keeps the main menu's tabs and order", () => {
    for (const [index, tab] of OUTPOST_BUILD_CATALOGUE.entries()) {
      const main = BUILD_CATALOGUE[index];
      expect(tab.id).toBe(main?.id);
      expect(tab.types).toEqual(main?.types.filter((type) => OUTPOST_BUILDABLE_TYPES.has(type)));
    }
  });

  it("is picked by yard kind, the main yard by default", () => {
    expect(catalogueFor()).toBe(BUILD_CATALOGUE);
    expect(catalogueFor("outpost")).toBe(OUTPOST_BUILD_CATALOGUE);
    expect(buildableTypesFor("main")).toBe(BUILDABLE_TYPES);
    expect(buildableTypesFor("outpost")).toBe(OUTPOST_BUILDABLE_TYPES);
    expect(categoryOf(6)).toBe(BuildCategory.RESOURCES);
    expect(categoryOf(6, "outpost")).toBeNull();
    expect(categoryOf(51, "outpost")).toBeNull();
  });

  it("prices from the outpost table and caps at quantity[1] with the core as hall", () => {
    const offer = buildOffer(5, outpost({ buildings: [CORE] }));
    // Flinger, `OUTPOST_YARD_PROPS.as:605-611`.
    expect(offer?.cost).toEqual({ r1: 10000, r2: 10000, r3: 5000, r4: 0 });
    expect(offer?.allowed).toBe(1);
    expect(offer?.gate).toBeNull();
    const cannons = [2, 3, 4, 5].map((id) => building(id, CANNON, { l: 1 }));
    const full = buildOffer(CANNON, outpost({ buildings: [CORE, ...cannons] }));
    expect(full?.gate).toEqual({ reason: "limit", have: 4, allowed: 4, next: null });
    expect(full?.status).toBe("maxed");
  });

  it("names a missing Housing, not the hall, as what a Hatchery needs", () => {
    // `re: [[112, 1, 1], [15, 1, 1]]`, `OUTPOST_YARD_PROPS.as:885`.
    const offer = buildOffer(13, outpost({ buildings: [CORE] }));
    expect(offer?.gate).toEqual({ reason: "requirements", requirements: [[15, 1, 1]] });
    expect(offer?.needs[0]).toEqual({ kind: "townHall", level: 1, met: true });
  });

  it("offers nothing without the core", () => {
    const offer = buildOffer(CANNON, outpost({ buildings: [] }));
    expect(offer?.gate).toEqual({ reason: "townHall", have: 0, need: 1 });
  });

  it("lists the outpost tabs through buildOffers", () => {
    const types = buildOffers(BuildCategory.BUILDINGS, outpost({ buildings: [CORE] })).map(
      (offer) => offer.type,
    );
    expect(types).toEqual([15, 13, 16, 5, 9]);
  });
});

/**
 * The main yard's Inferno buildings (Inferno WP 6.1): offered once the cave
 * is at level 5, behind the Descent, counted by the Under Hall and priced in
 * the Inferno purse. Quake Tower `costs[0]` = 312,500 / 187,500 / 125,000,
 * `quantity` by Under Hall `[0, 1, 1, 2, 2, 4, ...]`.
 */
describe("buildOffer: the main yard's Inferno buildings", () => {
  const QUAKE = 129;
  const FACTORY = 133;
  const LAB = 134;
  const PURSE = { r1: 5e6, r2: 5e6, r3: 5e6, r4: 5e6, r1max: 1e7, r2max: 1e7, r3max: 1e7, r4max: 1e7 };

  /** An `infernostate` with the cave at `cave`, the Descent `passed` or not, and that Under Hall. */
  const stateOf = (cave: number, passed: boolean, underHall: number) =>
    ({
      now: T0,
      cave: { shown: true, level: cave, maxLevel: 5 },
      emergence: { lastAt: null, nextAt: null, done: cave >= 5 },
      descent: { level: passed ? 14 : 1, destroyed: [], passed },
      hasYard: passed,
      underHall,
      korathNotice: false,
      raised: null,
    }) as unknown as BaseLoadResponse["infernostate"];

  const inferno = (underHall: number, extra: Partial<Fixture> = {}) =>
    contextOf({ buildings: [HALL(9)], infernostate: stateOf(5, true, underHall), iresources: PURSE, ...extra });

  it("is not offered without an infernostate, or before the cave's last level", () => {
    expect(buildOffer(QUAKE, contextOf({ buildings: [HALL(9)] }))).toBeNull();
    expect(buildOffer(QUAKE, contextOf({ buildings: [HALL(9)], infernostate: stateOf(4, true, 3) }))).toBeNull();
    expect(buildOffer(CANNON, contextOf({ buildings: [HALL(9)] }))?.inferno).toBe(false);
  });

  it("waits for the Descent first: infernoLocked, a locked tile, Instant too", () => {
    const offer = buildOffer(QUAKE, inferno(3, { infernostate: stateOf(5, false, 0) }));
    expect(offer).toMatchObject({ inferno: true, status: "locked", gate: { reason: "infernoLocked" } });
    expect(offer?.instantGate).toEqual({ reason: "infernoLocked" });
  });

  it("no Under Hall: the hall gate, read off the Under Hall, not the Town Hall 9", () => {
    const offer = buildOffer(QUAKE, inferno(0));
    expect(offer?.gate).toEqual({ reason: "townHall", have: 0, need: 1 });
    expect(offer?.allowed).toBe(0);
  });

  it("Under Hall 1: one Quake Tower, priced from the purse, the surface's resources not counted", () => {
    const offer = buildOffer(QUAKE, inferno(1, { resources: { r1: 0, r2: 0, r3: 0, r4: 0 } }));
    expect(offer).toMatchObject({ allowed: 1, gate: null, cost: { r1: 312_500, r2: 187_500, r3: 125_000, r4: 0 } });
    expect(offer?.needs).toEqual([{ kind: "townHall", level: 1, met: true }]);

    const one = buildOffer(QUAKE, inferno(1, { buildings: [HALL(9), building(2, QUAKE, { l: 1 })] }));
    expect(one?.gate).toEqual({ reason: "limit", have: 1, allowed: 1, next: 3 });
  });

  it("a purse short of the price is a shortfall, however rich the surface", () => {
    const short = { ...PURSE, r1: 1000 };
    const offer = buildOffer(QUAKE, inferno(1, { iresources: short }));
    expect(offer?.gate).toEqual({
      reason: "shortfall",
      shortfall: { r1: 311_500, r2: 0, r3: 0, r4: 0 },
      overCap: false,
    });
  });

  it("the Siege Factory needs the Siege Lab, and its needs list names the Lab, not the Under Hall entry", () => {
    const offer = buildOffer(FACTORY, inferno(1));
    expect(offer?.gate).toEqual({ reason: "requirements", requirements: [[LAB, 1, 1]] });
    expect(offer?.needs).toEqual([
      { kind: "townHall", level: 1, met: true },
      { kind: "building", type: LAB, count: 1, level: 1, met: false },
    ]);
    const withLab = buildOffer(FACTORY, inferno(1, { buildings: [HALL(9), building(2, LAB, { l: 1 })] }));
    expect(withLab?.gate).toBeNull();
  });

  it("files the Siege buildings after the Champion Chamber, the towers in Flash's order", () => {
    const context = inferno(1);
    const buildings = buildOffers(BuildCategory.BUILDINGS, context).map((offer) => offer.type);
    expect(buildings.slice(5, 10)).toEqual([16, 114, 119, 133, 134]);
    const defensive = buildOffers(BuildCategory.DEFENSIVE, context).map((offer) => offer.type);
    expect(defensive.indexOf(129)).toBe(defensive.indexOf(20) + 1);
    expect(defensive.indexOf(132)).toBe(defensive.indexOf(118) + 1);
  });
});
