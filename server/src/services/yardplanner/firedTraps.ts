import { costOf, TRAP_TYPES } from "../../game-data/buildingCosts.js";
import type { BuildingData, BuildingDataMap, BuildingHealthData, FiredTrap } from "../../types/BuildingData.js";
import { countOfType, townHallLevel, yardKindOf } from "./costs.js";
import { overlaps, rectOf, type FootprintRect } from "./layoutGeometry.js";

/** The parts of a save {@link liveFiredTraps} reads. */
export interface FiredTrapsSave {
  type?: string | null;
  buildingdata?: BuildingDataMap | null;
  firedtraps?: FiredTrap[] | null;
  buildinghealthdata?: BuildingHealthData | null;
}

/** A used trap as the yard holds it now: it always has an id. */
export type UsedTrap = FiredTrap & { id: number };

/** Whether `raw` can be a building id. */
const isId = (raw: unknown): raw is number => typeof raw === "number" && Number.isInteger(raw) && raw > 0;

/**
 * The yard's used traps, oldest first as stored: the traps that went off and
 * stand on their spot until the player arms them again.
 *
 * **Why they live here and not in `buildingdata`.** Every battle, replay, map
 * value, level and payload reads `buildingdata`. A flag there would have to be
 * remembered in each of those places, and a forgotten one fires a used trap or
 * shows its spot to an attacker. In `firedtraps`, which only the owner is ever
 * sent (`services/base/mapSaveData.ts`), a used trap is out of all of them by
 * itself, and only the few rules about the player's own ground have to add
 * it: {@link withUsedTraps}.
 *
 * Lists written before Beta 13 also hold traps the player has since rebuilt by
 * hand. This drops what the yard has no place for, newest entries winning:
 *
 * - anything that is not a Booby or Heavy Trap at a usable position;
 * - an entry whose spot a building covers;
 * - an older entry under a newer one;
 * - entries past the room the hall leaves for that type, so armed and used
 *   together never pass the limit. Armed traps are never touched.
 *
 * An entry with no id, or one a building or another used trap has, gets the
 * next free one; the same yard always gives the same ids. They are written
 * back by {@link pruneFiredTraps}, which every catch-up runs.
 *
 * Pure: hands back a new list and changes nothing.
 */
export const liveFiredTraps = (save: FiredTrapsSave): UsedTrap[] => {
  const fired = Array.isArray(save.firedtraps) ? save.firedtraps : [];
  if (fired.length === 0) return [];

  const kind = yardKindOf(save);
  const buildings = save.buildingdata ?? {};
  const hall = townHallLevel(buildings, kind);

  const standing: FootprintRect[] = [];
  for (const building of Object.values(buildings)) {
    const x = Number(building?.X);
    const y = Number(building?.Y);
    const type = Number(building?.t);
    if (Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(type)) {
      standing.push(rectOf(type, x, y, kind));
    }
  }

  // Room left per type. A yard with no hall is left uncapped: nothing can be
  // built there anyway, and that is not this list's argument to have.
  const room = new Map<number, number>();
  if (hall > 0) {
    for (const type of TRAP_TYPES) {
      // The last entry stands in for any hall past the end (`BASE.as:3717`);
      // a type with no table at all is left uncapped rather than emptied.
      const quantity = costOf(type, kind)?.quantity ?? [];
      if (quantity.length === 0) continue;
      const max = quantity[Math.min(hall, quantity.length - 1)] ?? 0;
      room.set(type, Math.max(0, max - countOfType(buildings, type)));
    }
  }

  const kept: { entry: FiredTrap; rect: FootprintRect; index: number }[] = [];
  for (let index = fired.length - 1; index >= 0; index--) {
    const entry = fired[index];
    const type = Number(entry?.t);
    const x = Number(entry?.X);
    const y = Number(entry?.Y);
    if (!TRAP_TYPES.includes(type) || !Number.isFinite(x) || !Number.isFinite(y)) continue;

    const left = room.get(type);
    if (left !== undefined && left <= 0) continue;

    const rect = rectOf(type, x, y, kind);
    if (standing.some((other) => overlaps(rect, other))) continue;
    if (kept.some((other) => overlaps(rect, other.rect))) continue;

    kept.push({ entry: entry!, rect, index });
    if (left !== undefined) room.set(type, left - 1);
  }

  const entries = kept.sort((a, b) => a.index - b.index).map(({ entry }) => entry);
  const taken = new Set<number>();
  for (const [key, building] of Object.entries(buildings)) {
    taken.add(Number(key) || 0);
    taken.add(Number(building?.id) || 0);
  }
  // Ids already owned by a used trap are settled before any is handed out, and
  // a new one also keeps off the ids health is stored under.
  const own = entries.map((entry) => {
    if (!isId(entry.id) || taken.has(entry.id)) return null;
    taken.add(entry.id);
    return entry.id;
  });
  let next = 0;
  for (const id of taken) next = Math.max(next, id);
  for (const key of Object.keys(save.buildinghealthdata ?? {})) next = Math.max(next, Number(key) || 0);
  return entries.map((entry, index) => ({ ...entry, id: own[index] ?? ++next }));
};

/**
 * The yard's ground as the player sees it: `buildingdata` plus a plain
 * building entry for each used trap. For the rules about the player's own
 * yard only (the build limit, what stands in the way, ids already given out).
 * Never store it, hand it to a battle or send it to anyone.
 */
export const withUsedTraps = (save: FiredTrapsSave): BuildingDataMap => {
  const used = liveFiredTraps(save);
  if (used.length === 0) return save.buildingdata ?? {};
  const all: BuildingDataMap = { ...(save.buildingdata ?? {}) };
  for (const { id, t, X, Y } of used) all[String(id)] = { id, t, X, Y } as unknown as BuildingData;
  return all;
};

/**
 * Writes {@link liveFiredTraps} back onto the save, and only when it changes
 * something: an untouched list (or a column never written) stays exactly as
 * it was. This is the whole changeover of a yard from before Beta 13: its old
 * list is cut to what fits and given ids the first time the yard is caught up.
 *
 * The zero a trap leaves in `buildinghealthdata` as it goes off is dropped
 * too: a used trap has no health, and an attack's load and a defence replay
 * carry the whole map, so its id would tell which traps are still used.
 */
export const pruneFiredTraps = (save: FiredTrapsSave): void => {
  const current = Array.isArray(save.firedtraps) ? save.firedtraps : [];
  const live = liveFiredTraps(save);
  if (live.length !== current.length || live.some((entry, index) => entry.id !== current[index]?.id)) {
    save.firedtraps = live;
  }

  const health = save.buildinghealthdata;
  if (!health || !live.some(({ id }) => String(id) in health)) return;
  const used = new Set(live.map(({ id }) => String(id)));
  save.buildinghealthdata = Object.fromEntries(Object.entries(health).filter(([id]) => !used.has(id)));
};
