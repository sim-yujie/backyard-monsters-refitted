/**
 * Test helpers for the outpost map slice (`save.mapdata`, patch 11.8, server
 * lag fix 1): the slice rule in JS, and outposts shaped to move an army and a
 * worker on their own clock, to hold the slice to the whole row with. Used by
 * `services/maproom/v2/mapOutpostsEquivalence.test.ts` (no database) and
 * `ownOutpostsNow.db.test.ts` (the trigger and the reader on a real Postgres).
 */
import type { ArmyOwner } from "../services/yard/armies.js";
import type { ArmyRow } from "../services/yard/catchUpMonsters.js";
import type { seeded } from "./outpostIncome.js";

/** Hatchery, Housing, Hatchery Control Centre, Housing Bunker: what the army catch-up reads. */
const ARMY_TYPES = new Set([13, 15, 16, 128]);

/**
 * What the database function `bym.outpost_map_data` keeps of a `buildingdata`
 * (migration `20261225_AddOutpostMapData`), written again in JS: a value that
 * is not an object as it stands; of an object, every entry that is not an
 * object, has a countdown key (`cB`, `cU`, `cF`), or has a `t` that is not a
 * number or is a number equal to an army type; and when that keeps nothing of
 * a layout that has entries, its first entry (any one would do: the database
 * takes the first in its own key order, so the tests compare that only by
 * what it holds).
 */
export const mapSliceLikeSql = (buildingdata: unknown): unknown => {
  if (buildingdata === null || typeof buildingdata !== "object" || Array.isArray(buildingdata)) return buildingdata;
  const kept = mapSliceKeptByRule(buildingdata as Record<string, unknown>);
  if (Object.keys(kept).length === 0) {
    const first = Object.entries(buildingdata)[0];
    if (first) kept[first[0]] = first[1];
  }
  return kept;
};

/**
 * The entries of a layout object the slice rule keeps on their own merits,
 * before {@link mapSliceLikeSql} falls back to one entry when that is none:
 * so a test can tell the fallback (where the database's pick of entry may
 * differ) from a slice that must match exactly.
 */
export const mapSliceKeptByRule = (buildingdata: Record<string, unknown>): Record<string, unknown> => {
  const kept: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(buildingdata)) {
    if (value === null || typeof value !== "object" || Array.isArray(value)) {
      kept[key] = value;
      continue;
    }
    const has = (field: string) => Object.prototype.hasOwnProperty.call(value, field);
    if (has("cB") || has("cU") || has("cF")) {
      kept[key] = value;
      continue;
    }
    const t = (value as { t?: unknown }).t;
    if (t === undefined || t === null) continue;
    if (typeof t === "number" && !ARMY_TYPES.has(t)) continue;
    kept[key] = value;
  }
  return kept;
};

/** The moment the generated rows were saved at. */
export const MAP_SAVED_AT = 1_790_000_000;

/** Monsters a hatchery can make, and two that are not monsters at all. */
const MONSTERS = ["C1", "C2", "C3", "C4", "C5", "C6", "C7", "C8", "C9", "C10", "C11", "C12", "C100", "", "ZZ"];

/** Building types besides the army's on a real outpost (walls, towers, traps, harvesters, the Flinger, ...). */
const OTHER_TYPES = [17, 17, 17, 17, 17, 24, 24, 117, 20, 21, 23, 25, 22, 115, 118, 9, 5, 112, 14, 19, 1, 2, 3, 4];

/** The ways a building's `t` has turned up, or could: the rules read `Number(t)`. */
const ODD_TYPES: readonly unknown[] = ["13", " 15 ", "16", "128", true, [15], ["13"], "0x10", "1.5e1", null, "", {}, 1e300];

/** Entries that are not a building at all. */
const JUNK_ENTRIES: readonly unknown[] = [null, 0, 5, "x", true, [1, 2], {}, { l: 3 }, { id: 9 }];

/** An outpost row as the map reads it, its owner's main save, and moments worth reading it at. */
export interface ArmyShapedOutpost {
  row: ArmyRow & { type: string; savetime: number; buildinghealthdata?: Record<string, number> | null };
  owner: NonNullable<ArmyOwner>;
  /** Offsets from `savetime` worth catching up to: countdowns, buffs and hatches ending. */
  marks: number[];
}

/**
 * One outpost shaped to move its army and its worker on their own clock:
 * hatcheries making and queueing monsters (some waiting for housing), an HCC
 * queue, Housing and Bunkers being built or upgraded, damaged or repairing
 * buildings (health in `buildinghealthdata`, in `hp`, or both, with and
 * without an `id`), countdowns on other buildings (the worker), overdrive and
 * housing-expansion buffs on the outpost and on its owner, academy levels, odd
 * `t` encodings and junk entries, and now and then a layout with no army
 * building at all, an empty one, or one that is not an object.
 */
export const armyShapedOutpost = (rand: ReturnType<typeof seeded>): ArmyShapedOutpost => {
  const savetime = MAP_SAVED_AT + rand.int(-90_000, 90_000);
  const marks = new Set<number>([0, 1, 10, 60, 600, 3_600, 7_200, 86_400, 2 * 86_400, 40 * 86_400]);
  const health: Record<string, number> = {};
  const buildings: Record<string, unknown> = {};
  const hatcheries: number[] = [];
  let id = rand.int(100, 600);

  const place = (t: unknown) => {
    id += 1;
    const building: Record<string, unknown> = { X: rand.int(-400, 400), Y: rand.int(-400, 400), t, id };
    if (!rand.chance(0.05)) building.l = rand.int(1, 6);
    const roll = rand.next();
    if (roll < 0.1) {
      const left = rand.int(1, 200_000);
      building.cB = left;
      if (rand.chance(0.3)) building.prefab = rand.int(1, 6);
      marks.add(left);
    } else if (roll < 0.2) {
      const left = rand.int(1, 300_000);
      building.cU = left;
      building.cL = left + rand.int(0, 50);
      marks.add(left);
    } else if (roll < 0.24) {
      building.cF = rand.int(1, 100_000);
      marks.add(building.cF as number);
    } else if (roll < 0.26) {
      // A countdown key that runs nothing.
      building[rand.pick(["cB", "cU", "cF"])] = rand.pick([0, null, ""]);
    }
    const damage = rand.next();
    if (damage < 0.12) {
      const hp = rand.int(0, 8_000);
      if (rand.chance(0.6)) building.hp = hp;
      if (rand.chance(0.7)) health[String(id)] = hp;
      if (rand.chance(0.5)) building.rE = 1;
    } else if (damage < 0.15) {
      health[String(id)] = 0;
    }
    // A building saved without its id: the rules fall back to the key, or read "undefined".
    if (rand.chance(0.03)) delete building.id;
    if (Number(t) === 13 && building.id !== undefined) hatcheries.push(id);
    buildings[String(id)] = building;
  };

  const shape = rand.next();
  if (shape < 0.05) {
    // No army building at all, and maybe no countdown: the slice keeps one entry so the cull still runs.
    for (let i = rand.int(1, 20); i > 0; i--) place(rand.pick([17, 21, 24, 1]));
  } else if (shape < 0.07) {
    // An empty layout: nothing is culled.
  } else {
    for (let i = rand.int(0, 3); i > 0; i--) place(13);
    for (let i = rand.int(0, 4); i > 0; i--) place(15);
    if (rand.chance(0.4)) place(16);
    if (rand.chance(0.1)) place(128);
    for (let i = rand.int(20, 120); i > 0; i--) place(rand.pick(OTHER_TYPES));
    for (let i = rand.int(0, 3); i > 0; i--) place(rand.pick(ODD_TYPES));
    if (rand.chance(0.2)) buildings[`j${rand.int(1, 99)}`] = rand.pick(JUNK_ENTRIES);
  }

  const monster = () => rand.pick(MONSTERS);
  const queue = () =>
    Array.from({ length: rand.int(0, 3) }, () => (rand.chance(0.8) ? [monster(), rand.int(1, 12)] : [monster(), rand.int(1, 5), rand.int(1, 4)]));
  const hid = rand.chance(0.8) ? [...hatcheries] : [...hatcheries].reverse();
  if (rand.chance(0.1)) hid.push(rand.int(900, 999));
  const housed: Record<string, number> = {};
  for (let i = rand.int(0, 4); i > 0; i--) housed[rand.pick(MONSTERS.slice(0, 12))] = rand.int(1, 80);
  const monsters: Record<string, unknown> = {
    h: hid.map(() => (rand.chance(0.2) ? [] : [monster(), rand.int(0, 3_000), queue(), rand.chance(0.3) ? rand.int(1, 5) : 0])),
    hid,
    hstage: hid.map(() => rand.pick([0, 1, 1, 1, 2, 3])),
    hcc: rand.chance(0.3) ? queue() : [],
    housed,
    space: rand.int(0, 500),
    overdrivepower: 0,
    overdrivetime: 0,
  };
  if (rand.chance(0.85)) monsters.saved = savetime - rand.int(0, 5_000);
  for (let s = 60; s < 40 * 86_400; s *= 2) marks.add(s + rand.int(0, 59));

  const buff = () => {
    const end = savetime + rand.int(-3_600, 200_000);
    marks.add(end - savetime);
    return { q: 1, e: end, ...(rand.chance(0.5) && { s: end - rand.int(3_600, 86_400) }) };
  };
  const buffs = (items: readonly string[]) => {
    const out: Record<string, unknown> = {};
    for (const item of items) if (rand.chance(0.25)) out[item] = buff();
    return out;
  };
  const academy: Record<string, unknown> = {};
  for (const one of MONSTERS.slice(0, 12)) if (rand.chance(0.4)) academy[one] = { level: rand.int(1, 6) };

  const layout = shape >= 0.995 ? rand.pick<unknown>([null, "[]", [1, 2]]) : buildings;
  return {
    row: {
      type: "outpost",
      savetime,
      monsters,
      buildingdata: layout as ArmyRow["buildingdata"],
      buildinghealthdata: rand.chance(0.1) ? null : health,
      storedata: buffs(["HOD", "HOD2", "EXH"]),
      academy: rand.chance(0.2) ? academy : {},
      resources: { r1: rand.int(0, 1e6), r2: 0, r3: 0, r4: rand.int(0, 1e6) },
      outposts: [],
      mapversion: rand.chance(0.03) ? 3 : 2,
      points: String(rand.int(0, 1e6)),
    },
    owner: { academy, storedata: buffs(["HOD", "HOD2", "HOD3", "EXH"]) },
    marks: [...marks].sort((a, b) => a - b),
  };
};
