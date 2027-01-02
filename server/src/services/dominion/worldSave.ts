import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import type { BuildingDataMap } from "../../types/BuildingData.js";
import { practiceCamp } from "./layout.js";
import { wild, type Site, type World } from "./world.js";

/**
 * How a world is written to the database. Hundreds of camps lie in ruins once
 * everyone uses their attacks, and each would repeat a whole yard the server
 * already knows by tribe and level. A damaged camp is stored as its
 * differences from that yard. In memory every site is as it always was, and
 * worlds stored in full still load.
 */

interface CampChanges {
  /** Which version of the camp's yard they are differences from. */
  of: string;
  /** Buildings that are no longer there. */
  gone: string[];
  /** Fields that changed, by building. A null is a field that is gone. */
  set: Record<string, Record<string, unknown>>;
}

type SavedSite = Site & { changes?: CampChanges };

const yards = new Map<string, { yard: BuildingDataMap; of: string }>();
const yardOf = (seed: number, level: number) => {
  const key = `${seed}:${level}`;
  let known = yards.get(key);
  if (!known) {
    const yard = JSON.parse(JSON.stringify(practiceCamp(seed, level))) as BuildingDataMap;
    known = { yard, of: createHash("sha256").update(JSON.stringify(yard)).digest("base64url").slice(0, 12) };
    yards.set(key, known);
  }
  return known;
};

const packSite = (site: Site): SavedSite => {
  if (site.kind !== "wild" || !site.buildings || site.level === undefined) return site;
  const { yard, of } = yardOf(site.seed, site.level);
  const { buildings, ...rest } = site;
  const changes: CampChanges = { of, gone: Object.keys(yard).filter((id) => !buildings[id]), set: {} };
  for (const [id, building] of Object.entries(buildings)) {
    const before = (yard[id] ?? {}) as unknown as Record<string, unknown>;
    const after = building as unknown as Record<string, unknown>;
    const fields: Record<string, unknown> = {};
    for (const [name, value] of Object.entries(after)) {
      // A field that is null in earnest can't be told from one that is gone. Keep such a camp whole.
      if (value === null && before[name] !== null) return site;
      if (value !== undefined && value !== before[name] && !isDeepStrictEqual(value, before[name])) fields[name] = value;
    }
    for (const name of Object.keys(before)) if (after[name] === undefined) fields[name] = null;
    if (Object.keys(fields).length || !yard[id]) changes.set[id] = fields;
  }
  return { ...rest, changes };
};

const unpackSite = (site: SavedSite): Site => {
  const { changes, ...rest } = site;
  if (!changes) return site;
  const { yard, of } = yardOf(site.seed, site.level!);
  // The camp's yard was redrawn in the meantime. It has grown back in its new shape.
  if (of !== changes.of) {
    return site.generated ? { ...wild(site.id, site.seed), level: site.level, generated: true } : wild(site.id, site.seed);
  }
  const buildings = structuredClone(yard);
  for (const id of changes.gone) delete buildings[id];
  for (const [id, fields] of Object.entries(changes.set)) {
    const building = { ...buildings[id], ...fields } as Record<string, unknown>;
    for (const [name, value] of Object.entries(fields)) if (value === null) delete building[name];
    buildings[id] = building as unknown as BuildingDataMap[string];
  }
  return { ...rest, buildings };
};

const withSites = (world: World, each: (site: Site) => Site): World => ({
  ...world, sites: Object.fromEntries(Object.entries(world.sites).map(([id, site]) => [id, each(site)])),
});

/** The world as it goes into the database. Leaves the one in memory alone. */
export const packWorld = (world: World): World => withSites(world, packSite);
/** A world as it came from the database. */
export const unpackWorld = (stored: World): World => withSites(stored, unpackSite);
