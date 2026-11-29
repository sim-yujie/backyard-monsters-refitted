/**
 * Test helpers for the outpost income slice (`save.incomedata`, server fix 4,
 * beta 10): the slice rule in JS, and real-shaped outposts to hold the slice
 * to the whole row with. Used by `services/maproom/v2/outpostIncomeSlice.test.ts`
 * (no database) and `outpostIncomeSlice.db.test.ts` (the trigger itself).
 */
import type { OutpostIncomeSave } from "../services/maproom/v2/autobank.js";

/**
 * What the database function `bym.outpost_income_data` keeps of a
 * `buildingdata` (migration `20261211_AddOutpostIncomeData`), written again in
 * JS: a value that is not an object as it stands; of an object, every entry
 * that is an object with a `t`, unless that `t` is a number outside 0.5 to
 * 4.5. The database test holds the function to this, the parity test holds
 * the payout's answer on it to the whole row's.
 */
export const sliceLikeSql = (buildingdata: unknown): unknown => {
  if (buildingdata === null || typeof buildingdata !== "object" || Array.isArray(buildingdata)) return buildingdata;
  const kept: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(buildingdata)) {
    if (value === null || typeof value !== "object" || Array.isArray(value)) continue;
    if (!Object.prototype.hasOwnProperty.call(value, "t")) continue;
    const t = (value as { t: unknown }).t;
    if (typeof t === "number" && !(t >= 0.5 && t <= 4.5)) continue;
    kept[key] = value;
  }
  return kept;
};

/** A small seeded generator, so a failing case can be found again. */
export const seeded = (seed: number) => {
  let state = seed >>> 0 || 1;
  const next = (): number => {
    // mulberry32
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (min: number, max: number): number => min + Math.floor(next() * (max - min + 1));
  const chance = (p: number): boolean => next() < p;
  const pick = <T>(items: readonly T[]): T => items[Math.floor(next() * items.length)]!;
  return { next, int, chance, pick };
};

/** Building types on a real outpost other than harvesters (walls, towers, traps, the rest). */
const OTHER_TYPES = [17, 17, 17, 17, 17, 24, 24, 117, 20, 21, 23, 13, 25, 22, 115, 118, 9, 15, 5, 112, 16, 14, 19];

/** The ways a harvester's `t` has turned up, or could: the payout reads `Number(t)`. */
const ODD_HARVESTER_TYPES: readonly unknown[] = ["1", "2", " 3 ", "4", 2.0, true, [3], ["4"], "0x2", "2e0"];

/** Values of `t` that are no harvester, a few of them near the edge. */
const NOT_HARVESTER_TYPES: readonly unknown[] = [0, 5, 7.5, 0.6, 0.4, 4.4, 4.6, -1, null, false, "", "abc", {}, [], "5", 1e300];

/** Entries that are not a building at all. */
const JUNK_ENTRIES: readonly unknown[] = [null, 0, 5, "x", true, [1, 2], {}, { l: 3 }, { id: 9 }];

/** The moment the generated rows were saved at. */
export const SAVED_AT = 1_790_000_000;

export interface RealShapedOutpost extends OutpostIncomeSave {
  /** Every countdown, repair and health moment worth paying at, as offsets from `savetime`. */
  marks: number[];
}

/**
 * One outpost shaped like the live ones (130 to 170 buildings: walls,
 * towers, traps and 4 to 16 harvesters, levels 1 to 10), with what moves
 * their income mixed in at random: builds, upgrades, fortifies, damage with
 * and without a repair running, health only in `buildinghealthdata`, health 0,
 * a building with no `id`, odd `t` encodings, junk entries, and now and then
 * a whole `buildingdata` that is null, a string (double-encoded) or an array.
 */
export const realShapedOutpost = (rand: ReturnType<typeof seeded>): RealShapedOutpost => {
  const savetime = SAVED_AT + rand.int(-90_000, 90_000);
  const health: Record<string, number> = {};
  const buildings: Record<string, unknown> = {};
  const marks = new Set<number>([0, 1, 10, 60, 600, 3_600, 7_200, 86_400, 2 * 86_400, 40 * 86_400]);
  let id = rand.int(100, 600);

  const place = (t: unknown, harvester: boolean) => {
    id += 1;
    const level = rand.int(1, 10);
    const building: Record<string, unknown> = {
      X: rand.int(-400, 400),
      Y: rand.int(-400, 400),
      t,
      id,
      prefab: rand.int(1, 8),
    };
    if (!rand.chance(0.03)) building.l = level;
    const roll = rand.next();
    if (roll < 0.12) {
      const left = rand.int(1, 200_000);
      building.cB = left;
      building.cL = left + rand.int(0, 50);
      marks.add(left);
    } else if (roll < 0.22) {
      const left = rand.int(1, 300_000);
      building.cU = left;
      building.cL = left + rand.int(0, 50);
      marks.add(left);
    } else if (roll < 0.27) {
      building.cF = rand.int(1, 100_000);
      marks.add(building.cF as number);
    }
    const damage = rand.next();
    if (damage < 0.1) {
      const hp = rand.int(0, harvester ? 6_000 : 20_000);
      if (rand.chance(0.6)) building.hp = hp;
      if (rand.chance(0.7)) health[String(id)] = hp;
      if (rand.chance(0.6)) building.rE = 1;
      for (let s = 1; s <= 3_600; s *= 3) marks.add(s);
    } else if (damage < 0.13) {
      health[String(id)] = 0;
      if (rand.chance(0.5)) building.rE = 1;
    }
    // A building saved without its id: the payout falls back to the key.
    if (rand.chance(0.03)) delete building.id;
    // Keyed by id as a rule; now and then by something else.
    const key = rand.chance(0.04) ? `k${id}` : String(id);
    buildings[key] = building;
  };

  const harvesters = rand.int(4, 16);
  for (let i = 0; i < harvesters; i++) {
    place(rand.chance(0.08) ? rand.pick(ODD_HARVESTER_TYPES) : (i % 4) + 1, true);
  }
  const others = rand.int(110, 155);
  for (let i = 0; i < others; i++) {
    place(rand.chance(0.04) ? rand.pick(NOT_HARVESTER_TYPES) : rand.pick(OTHER_TYPES), false);
  }
  for (let i = rand.int(0, 3); i > 0; i--) buildings[`j${i}`] = rand.pick(JUNK_ENTRIES);
  // A stray health entry for a key no building has, and one under "undefined"
  // (a building with no id is looked up there by the countdown pause).
  if (rand.chance(0.1)) health["999999"] = rand.int(0, 100);
  if (rand.chance(0.05)) health.undefined = rand.int(0, 100);

  const shape = rand.next();
  let buildingdata: unknown = buildings;
  if (shape < 0.02) buildingdata = null;
  else if (shape < 0.04) buildingdata = JSON.stringify(buildings);
  else if (shape < 0.05) buildingdata = Object.values(buildings);
  else if (shape < 0.06) buildingdata = {};

  return {
    buildingdata: buildingdata as OutpostIncomeSave["buildingdata"],
    buildinghealthdata: rand.chance(0.03) ? null : health,
    savetime: rand.chance(0.03) ? null : savetime,
    marks: [...marks].sort((a, b) => a - b),
  };
};

/** The moments to pay at for one outpost: before, at and just after each of its marks. */
export const momentsOf = (outpost: RealShapedOutpost): number[] => {
  const from = Number(outpost.savetime) || SAVED_AT;
  const moments = new Set<number>([from - 5, from]);
  for (const mark of outpost.marks) for (const step of [-1, 0, 1]) moments.add(from + mark + step);
  return [...moments].sort((a, b) => a - b);
};
