import { STORAGE_TYPES, TARGET_GROUP, flyerMode, isLootable, towerStats } from "./stats.js";
import type { CombatTargetKind } from "./types.js";
import { distanceSquared, isMainTarget } from "./yard.js";
import type { BuildingClass, EngineBuilding, EngineYard } from "./yard.js";

/**
 * Who may shoot whom, and what a creep walks towards.
 *
 * Two separate mechanisms share this file because the client keeps them in one
 * class. The first is the **flag bitmask**: every attacker carries the flags it
 * can hit and every defender the flags it can be hit by, and `canHitCreep`
 * intersects them (`client/scripts/Targeting.as:11-23`, `:322-325`). It is what
 * decides whether an Aerial Defense Tower may fire at a ground creep, or a
 * Booby Trap at a Teratorn. The second is **target selection**: the six
 * `targetGroup` values, each with its own pool of buildings and its own reason
 * to fall through to "everything"
 * (`client/scripts/com/monsters/monsters/MonsterBase.as:991-1090`).
 *
 * The creep index at the bottom is the client's 100-unit spatial bucketing
 * (`Targeting.as:29`, `:41-52`, `:192-256`), which is what keeps a tower's
 * range scan from touching every creep on the field.
 *
 * ## Fidelity notes
 *
 * 1. **Ties are broken by id.** The client sorts its candidate lists with
 *    `Array.NUMERIC` on `dist` alone (`Targeting.as:332`, `BTOWER.as:399-409`),
 *    and iterates the buckets with `for…in`, so two creeps at the same distance
 *    are ordered by whatever the runtime feels like. The engine sorts by
 *    distance and then by creep id, because a digest cannot survive an
 *    arbitrary order (`docs/design/server-combat.md` §3.4 rule 4).
 * 2. **A creep is a point.** The client tests a creep's `_tmpPoint` against a
 *    circle and a building's anchor against the same circle
 *    (`Targeting.as:151-173`), taking no account of either footprint. That is
 *    reproduced: range is measured anchor to anchor, and only `findTarget`
 *    subtracts the target's `_middle` (`MonsterBase.as:999`).
 * 3. **Invisibility and the Vacuum hose are not modelled.** `Invisibility` is
 *    one of the abilities `docs/specs/combat.md:1362-1375` never traced, and
 *    the hose is a siege weapon target rather than a creep
 *    (`BTOWER.as:163-169`). The flag exists so the table is complete; nothing
 *    in the engine sets it yet.
 */

/* ── The flag bitmask (`Targeting.as:11-23`) ──────────────────────────────── */

export const TARGETS_DEFENDERS = 1 << 0;
export const TARGETS_ATTACKERS = 1 << 1;
export const TARGETS_GROUND = 1 << 2;
export const TARGETS_FLYING = 1 << 3;
export const TARGETS_INVISIBLE = 1 << 4;
export const TARGETS_BUILDINGS = 1 << 5;

/**
 * The flags a flyer mode grants, plus "attackers" (`Targeting.as:175-190`).
 *
 * -1 is the trap's mode: ground and invisible, which is why a Booby Trap fires
 * under a cloaked creep and never at a Teratorn (`client/scripts/BTRAP.as:26`).
 * 0 is ground only, 1 is both, 2 is air only.
 */
export const oldStyleTargets = (mode: number): number => {
  let flags = 0;
  if (mode === -1) flags |= TARGETS_GROUND | TARGETS_INVISIBLE;
  else if (mode === 0) flags |= TARGETS_GROUND;
  else if (mode === 1) flags |= TARGETS_GROUND | TARGETS_FLYING;
  else if (mode === 2) flags |= TARGETS_FLYING;
  return flags | TARGETS_ATTACKERS;
};

/** The flags a defending building fires with, from its `_targetFlyerMode` row. */
export const towerTargets = (type: number): number => oldStyleTargets(flyerMode(type));

/** The trap's fixed mode, which no props entry carries (`BTRAP.as:26`). */
export const TRAP_TARGETS = oldStyleTargets(-1);

/**
 * What a Quake Tower's quake hurts, the same mode: it sets its own
 * `attackFlags` (`INFERNOQUAKETOWER.as:29`), while it picks its target by its
 * flyer mode as any tower does ({@link towerTargets}).
 */
export const QUAKE_TARGETS = oldStyleTargets(-1);

/** The Cannon and the Inferno Cannon, whose shells blast with the trap's flags. */
const INVISIBLE_BLAST_TOWERS: ReadonlySet<number> = new Set([20, 130]);

/**
 * What a tower's shell blast may hurt. The Cannon and the Inferno Cannon hand
 * their shells the trap's mode (`BUILDING20.as:43`, `INFERNO_CANNON_TOWER.as:41`,
 * read by `PROJECTILE.Splash`, `PROJECTILE.as:64-69`), so the blast reaches a
 * tunnelling Wormzer or a cloaked Brain the tower itself cannot pick; every
 * other tower's blast hits what the tower aims at.
 */
export const shellBlastTargets = (type: number): number =>
  INVISIBLE_BLAST_TOWERS.has(type) ? TRAP_TARGETS : towerTargets(type);

/**
 * `Targeting.canHitCreep` (`:322-325`): every flag the defender carries must be
 * one the attacker can reach.
 */
export const canHit = (attackerFlags: number, defenderFlags: number): boolean =>
  (~attackerFlags & defenderFlags) === 0;

/** The flags a creep is hit by: which side it is on, and how it travels. */
export const defenseFlags = (friendly: boolean, flying: boolean, invisible: boolean): number => {
  let flags = friendly ? TARGETS_DEFENDERS : TARGETS_ATTACKERS;
  flags |= flying ? TARGETS_FLYING : TARGETS_GROUND;
  if (invisible) flags |= TARGETS_INVISIBLE;
  return flags;
};

/**
 * Whether a monster's `movement` string puts it in the air.
 *
 * `fly` and `fly_low` are the two airborne modes `findTarget` branches on
 * (`MonsterBase.as:1121`); `burrow` and `jump` are on the ground for targeting
 * even though they move differently.
 */
export const isFlyingMovement = (movement: string | undefined): boolean =>
  movement === "fly" || movement === "fly_low";

/* ── The creep index (`Targeting.as:29`, `:192-256`) ──────────────────────── */

/** The side of a 100-unit bucket, which is the client's `_CELLSIZE`. */
export const CREEP_CELL_SIZE = 100;

/** What the index needs to know about a creep; the engine's creep satisfies it. */
export interface CreepView {
  readonly id: number;
  /** Cartesian position, which is the space every range test works in. */
  x: number;
  y: number;
  hp: number;
  /** The flags this creep is hit by, {@link defenseFlags}. */
  flags: number;
  /** A creep in a cage or under a Jar is not a valid target. */
  targetable: boolean;
}

/** One hit from a range scan. */
export interface CreepHit<T extends CreepView> {
  readonly creep: T;
  readonly dist: number;
}

/** Buckets of live creeps, rebuilt once a tick. */
export interface CreepIndex<T extends CreepView> {
  /** Re-bucket every creep; cheap enough to run on the ticks that scan. */
  rebuild(creeps: readonly T[]): void;
  /** Everything inside `radius` of a cartesian point that `flags` may hit. */
  inRange(radius: number, x: number, y: number, flags: number, exclude?: number): CreepHit<T>[];
  /** The single closest, or null. */
  closest(radius: number, x: number, y: number, flags: number, exclude?: number): T | null;
}

const bucketAxis = (value: number): number => Math.trunc(value / CREEP_CELL_SIZE);

/**
 * Buckets within this many of the origin on each axis live in a flat array;
 * that is 4,800 units either way, well past the yard. A creep further out
 * still gets a bucket, kept in a map keyed by a packed pair.
 */
const BUCKET_SPAN = 24;
const BUCKET_SIDE = BUCKET_SPAN * 2;

/** The packed key of an outlying bucket; the offset keeps both halves positive. */
const BUCKET_OFFSET = 512;
const bucketKey = (bucketX: number, bucketY: number): number =>
  (bucketX + BUCKET_OFFSET) * 1024 + (bucketY + BUCKET_OFFSET);

/** Distance then id, so the order is the same on every runtime (note 1). */
const byDistanceThenId = <T extends CreepView>(one: CreepHit<T>, other: CreepHit<T>): number =>
  one.dist === other.dist ? one.creep.id - other.creep.id : one.dist - other.dist;

/** What a scan that found nothing returns; frozen, so no caller can fill it. */
const NO_HITS: readonly CreepHit<CreepView>[] = Object.freeze([]);

export const createCreepIndex = <T extends CreepView>(): CreepIndex<T> => {
  const near: T[][] = Array.from({ length: BUCKET_SIDE * BUCKET_SIDE }, () => []);
  const far = new Map<number, T[]>();
  /** The buckets the last rebuild filled, which the next one empties. */
  const filled: T[][] = [];
  /** The rectangle of buckets holding a creep; a scan never looks outside it. */
  let lowX = 0;
  let highX = -1;
  let lowY = 0;
  let highY = -1;

  const bucketAt = (bucketX: number, bucketY: number): T[] | undefined => {
    const nearX = bucketX + BUCKET_SPAN;
    const nearY = bucketY + BUCKET_SPAN;
    if (nearX >= 0 && nearX < BUCKET_SIDE && nearY >= 0 && nearY < BUCKET_SIDE) {
      return near[nearX * BUCKET_SIDE + nearY];
    }
    return far.get(bucketKey(bucketX, bucketY));
  };

  const rebuild = (creeps: readonly T[]): void => {
    for (const bucket of filled) bucket.length = 0;
    filled.length = 0;
    lowX = Infinity;
    highX = -Infinity;
    lowY = Infinity;
    highY = -Infinity;
    for (const creep of creeps) {
      if (creep.hp <= 0) continue;
      const bucketX = bucketAxis(creep.x);
      const bucketY = bucketAxis(creep.y);
      if (bucketX < lowX) lowX = bucketX;
      if (bucketX > highX) highX = bucketX;
      if (bucketY < lowY) lowY = bucketY;
      if (bucketY > highY) highY = bucketY;
      let bucket = bucketAt(bucketX, bucketY);
      if (!bucket) {
        bucket = [];
        far.set(bucketKey(bucketX, bucketY), bucket);
      }
      if (bucket.length === 0) filled.push(bucket);
      bucket.push(creep);
    }
  };

  const inRange = (
    radius: number,
    x: number,
    y: number,
    flags: number,
    exclude?: number,
  ): CreepHit<T>[] => {
    if (radius <= 0 || filled.length === 0) return NO_HITS as CreepHit<T>[];
    let hits: CreepHit<T>[] | null = null;
    const centreX = bucketAxis(x);
    const centreY = bucketAxis(y);
    const reach = Math.trunc(radius / CREEP_CELL_SIZE) + 1;
    const limit = radius * radius;
    const fromX = Math.max(centreX - reach, lowX);
    const toX = Math.min(centreX + reach, highX);
    const fromY = Math.max(centreY - reach, lowY);
    const toY = Math.min(centreY + reach, highY);
    for (let bucketX = fromX; bucketX <= toX; bucketX += 1) {
      for (let bucketY = fromY; bucketY <= toY; bucketY += 1) {
        const bucket = bucketAt(bucketX, bucketY);
        if (!bucket || bucket.length === 0) continue;
        for (let at = 0; at < bucket.length; at += 1) {
          const creep = bucket[at] as T;
          if (creep.hp <= 0 || !creep.targetable || creep.id === exclude) continue;
          if (!canHit(flags, creep.flags)) continue;
          // `int(QuickDistanceSquared(...)) < radius * radius` (`Targeting.as:241`).
          const squared = Math.trunc(distanceSquared(x, y, creep.x, creep.y));
          if (squared < limit) (hits ??= []).push({ creep, dist: Math.sqrt(squared) });
        }
      }
    }
    if (!hits) return NO_HITS as CreepHit<T>[];
    if (hits.length > 1) hits.sort(byDistanceThenId);
    return hits;
  };

  return {
    rebuild,
    inRange,
    closest: (radius, x, y, flags, exclude) =>
      inRange(radius, x, y, flags, exclude)[0]?.creep ?? null,
  };
};

/* ── Choosing a building (`MonsterBase.findTarget`, `:991-1090`) ──────────── */

/** The types a `targetGroup` 3 creep is after: harvesters and storage. */
export const isLootableTarget = (building: EngineBuilding): boolean =>
  isLootable(building.type) && !building.looted;

/** Bunker types, which group 4 and group 6 only take when they are in use. */
export const BUNKER_TYPES: readonly number[] = [22, 128];

/** `MONSTERBUNKER.isBunkerBuilding` (`client/scripts/MONSTERBUNKER.as`). */
export const isBunker = (type: number): boolean => BUNKER_TYPES.includes(type);

/** The Stronghold (`GuardTower`), which fights on in a Goo Jam as in the Jars (owner). */
export const STRONGHOLD_TYPE = 138;

/**
 * Whether a Goo Jam sticks to a building: every tower that fights, Inferno
 * towers and Spurtz Cannons too, and both bunkers; never the Stronghold. A
 * tower being built or upgraded is silent already and has nothing to stop.
 */
export const canJam = (
  building: {
    readonly type: number;
    readonly level: number;
    readonly kind: BuildingClass;
    readonly busy: boolean;
  },
  yardKind: CombatTargetKind,
): boolean => {
  if (building.kind !== "tower" || building.type === STRONGHOLD_TYPE) return false;
  if (isBunker(building.type)) return true;
  if (building.busy) return false;
  return towerStats(building.type, building.level, yardKind)?.damage !== undefined;
};

/** What a caller must tell the rules about state the yard does not carry. */
export interface TargetContext {
  /** Whether a bunker still holds or has already sent out defenders. */
  bunkerInUse(building: EngineBuilding): boolean;
  /**
   * Krallen fought by Flash's rules (patch 8.6, `BattleOptions.flashKrallen`):
   * a harvester empty at load that no attacker has hit is still unlooted to
   * her ({@link EngineBuilding.emptyUnhit}).
   */
  readonly flashKrallen?: boolean;
}

/** The closest two buildings, which is what a creep asks a route for. */
export interface BuildingTarget {
  readonly closest: EngineBuilding | null;
  readonly second: EngineBuilding | null;
  /**
   * The group found nothing and fell through to "everything".
   *
   * The client rewrites `_targetGroup` to 1 when it does, unless the creep is a
   * tower specialist, which keeps hunting towers (`MonsterBase.as:1072-1077`).
   */
  readonly fellThrough: boolean;
}

/**
 * A yard's buildings sorted once into the classes a creep can prefer, as
 * indices in id order. A building's class never changes and a fallen building
 * never stands up again, so each list only ever loses entries, which
 * {@link living} drops as it meets them. Iterating these instead of the whole
 * yard visits the same buildings in the same order.
 */
interface TargetLists {
  readonly walls: number[];
  readonly towers: number[];
  readonly bunkers: number[];
  readonly main: number[];
}

const targetLists = new WeakMap<EngineYard, TargetLists>();

const targetListsOf = (yard: EngineYard): TargetLists => {
  const held = targetLists.get(yard);
  if (held) return held;
  const lists: TargetLists = { walls: [], towers: [], bunkers: [], main: [] };
  yard.buildings.forEach((building, index) => {
    if (building.hp <= 0) return;
    if (building.kind === "wall") lists.walls.push(index);
    if (building.kind === "tower") lists.towers.push(index);
    if (isBunker(building.type)) lists.bunkers.push(index);
    if (isMainTarget(building.kind)) lists.main.push(index);
  });
  targetLists.set(yard, lists);
  return lists;
};

/** Drop the fallen from a list, keeping the order of the rest; returns the list. */
const living = (list: number[], buildings: readonly EngineBuilding[]): number[] => {
  let kept = 0;
  for (let read = 0; read < list.length; read += 1) {
    const index = list[read] as number;
    if ((buildings[index] as EngineBuilding).hp > 0) {
      list[kept] = index;
      kept += 1;
    }
  }
  list.length = kept;
  return list;
};

/**
 * The two closest buildings of a creep's preferred class.
 *
 * `checkTarget` measures anchor to anchor and subtracts the candidate's
 * `_middle`, so a big building is "closer" than its corner suggests
 * (`MonsterBase.as:997-1009`). It keeps a running closest and second closest
 * rather than sorting, and the engine keeps the same two because `findTarget`
 * asks the grid for a route to both (`:1163-1169`).
 */
export const findBuildingTarget = (
  yard: EngineYard,
  fromX: number,
  fromY: number,
  targetGroup: number,
  context: TargetContext,
): BuildingTarget => {
  const buildings = yard.buildings;
  // Indices rather than references, because the running pair is mutated from a
  // helper and a nullable reference would make every later read a narrowing
  // question TypeScript cannot answer across a call.
  let closestIndex = -1;
  let closestAway = 0;
  let secondIndex = -1;
  let secondAway = 0;

  const consider = (index: number): void => {
    const building = buildings[index] as EngineBuilding;
    // `GRID.FromISO(b._mc.x, b._mc.y + b._middle)` (`MonsterBase.as:998`). The
    // projection is linear in the isometric y, so adding `_middle` there adds
    // it to both cartesian axes: `fromIso(x, y + m) = (cx + m, cy + m)`.
    const away =
      Math.sqrt(
        distanceSquared(fromX, fromY, building.cx + building.middle, building.cy + building.middle),
      ) - building.middle;
    if (closestIndex < 0 || away < closestAway) {
      if (closestIndex >= 0) {
        secondIndex = closestIndex;
        secondAway = closestAway;
      }
      closestIndex = index;
      closestAway = away;
      return;
    }
    if (secondIndex < 0 || away < secondAway) {
      secondIndex = index;
      secondAway = away;
    }
  };

  const usableTower = (building: EngineBuilding): boolean =>
    isBunker(building.type) ? context.bunkerInUse(building) : !building.jarred;

  const lists = targetListsOf(yard);
  if (targetGroup === TARGET_GROUP.WALLS) {
    for (const index of living(lists.walls, buildings)) consider(index);
  } else if (targetGroup === TARGET_GROUP.RESOURCES) {
    for (const index of living(lists.main, buildings)) {
      if (isLootableTarget(buildings[index] as EngineBuilding)) consider(index);
    }
  } else if (targetGroup === TARGET_GROUP.TOWERS) {
    for (const index of living(lists.towers, buildings)) {
      if (usableTower(buildings[index] as EngineBuilding)) consider(index);
    }
  } else if (targetGroup === TARGET_GROUP.CHAMPIONS) {
    for (const index of living(lists.bunkers, buildings)) {
      if (context.bunkerInUse(buildings[index] as EngineBuilding)) consider(index);
    }
  }

  // `if (!closestBuilding || targetGroup == 1)`: the group found nothing, or the
  // creep never had a preference (`MonsterBase.as:1072-1085`).
  const fellThrough = closestIndex < 0;
  if (fellThrough || targetGroup === TARGET_GROUP.ALL) {
    for (const index of living(lists.main, buildings)) {
      const building = buildings[index] as EngineBuilding;
      if (building.kind === "tower" && !isBunker(building.type) && building.jarred) continue;
      consider(index);
    }
  }

  return {
    closest: closestIndex < 0 ? null : (buildings[closestIndex] as EngineBuilding),
    second: secondIndex < 0 ? null : (buildings[secondIndex] as EngineBuilding),
    fellThrough,
  };
};

/* ── A champion's building (`ChampionBase.findTarget`, issue #222) ────────── */

/**
 * A champion's Mode as {@link findChampionTarget} reads it (issue #220): the
 * distance units a building's score loses, and whether to leave it out.
 */
export interface ChampionScoring {
  bonus(building: EngineBuilding): number;
  skip(building: EngineBuilding): boolean;
  /**
   * Told of every candidate the pick weighs, in the order it weighs them: what
   * the learning brain's lesson compares the chosen one against (issue #219).
   * Reads only; it never changes the pick.
   */
  seen?(building: EngineBuilding): void;
}

/** The Storage Silo, the Town Hall and the outpost core (`ChampionBase.as:573`). */
const CHAMPION_CORE_TYPES: readonly number[] = [6, 14, 112];

/**
 * Whether a lootable building is still worth looting to Krallen. Storage is a
 * `BSTORAGE`, which never sets `_looted` (only `BRESOURCE.Loot` does,
 * `BRESOURCE.as:121-125`), so only a harvester runs dry. With `flash`
 * (patch 8.6), a harvester empty at load counts as unlooted until an
 * attacker's hit finds it empty, as Flash's `_looted` does.
 */
export const unlootedForKrallen = (building: EngineBuilding, flash = false): boolean =>
  isLootable(building.type) &&
  (STORAGE_TYPES.includes(building.type) || !building.looted || (flash && building.emptyUnhit));

/**
 * The building a champion attacks (issue #222).
 *
 * `ChampionBase.findTarget` (`:547-626`) pools three lists and takes the
 * closest of all of them: every harvester, the Storage Silo, the Town Hall and
 * the outpost core; every tower not under a jar; and every bunker in use. Only
 * when all three are empty does it take any main building.
 *
 * Krallen's own (`Krallen.as:60-228`) goes by stages instead: lootables she has
 * not drained; else towers; else the bunkers in use together with the
 * harvesters she has drained (the bunkers alone do not close the stage, so the
 * drained ones always join them); and only then anything.
 *
 * Distances are `GLOBAL.QuickDistance` less the building's `_middle`, stored
 * in an `int` (`:575`), so they truncate, which is why ties are common. The
 * list is sorted on that; ties keep the order the lists were built in, which
 * is id order within each list.
 *
 * With `scoring` (a champion's Mode, issue #220, `stance.ts`), each distance
 * has the building's bonus taken off before the comparison, and a building
 * `skip` names is left out. A stage left with nothing because of `skip` falls
 * through to the next as an empty one would; if nothing is left at all, the
 * pick is made again without `skip`, so the champion never stands still.
 */
export const findChampionTarget = (
  yard: EngineYard,
  fromX: number,
  fromY: number,
  context: TargetContext,
  krallen: boolean,
  scoring?: ChampionScoring,
): EngineBuilding | null => {
  let best: EngineBuilding | null = null;
  let bestScore = 0;
  let found = false;
  let skipped = false;

  const consider = (building: EngineBuilding): void => {
    if (scoring && scoring.skip(building)) {
      skipped = true;
      return;
    }
    found = true;
    scoring?.seen?.(building);
    const away = Math.trunc(
      Math.sqrt(
        distanceSquared(fromX, fromY, building.cx + building.middle, building.cy + building.middle),
      ) - building.middle,
    );
    const score = scoring ? away - scoring.bonus(building) : away;
    if (best === null || score < bestScore) {
      best = building;
      bestScore = score;
    }
  };

  const buildings = yard.buildings;
  const towerUp = (building: EngineBuilding): boolean =>
    building.hp > 0 && building.kind === "tower" && !isBunker(building.type) && !building.jarred;
  const bunkerUp = (building: EngineBuilding): boolean =>
    building.hp > 0 && isBunker(building.type) && context.bunkerInUse(building);

  if (krallen) {
    const flash = context.flashKrallen === true;
    for (const building of buildings) {
      if (building.hp > 0 && unlootedForKrallen(building, flash)) consider(building);
    }
    if (!found) for (const building of buildings) if (towerUp(building)) consider(building);
    if (!found) {
      for (const building of buildings) if (bunkerUp(building)) consider(building);
      for (const building of buildings) {
        if (building.hp > 0 && isLootable(building.type) && !unlootedForKrallen(building, flash)) {
          consider(building);
        }
      }
    }
  } else {
    for (const building of buildings) {
      if (building.hp <= 0) continue;
      if (building.kind === "resource" || CHAMPION_CORE_TYPES.includes(building.type)) {
        consider(building);
      }
    }
    for (const building of buildings) if (towerUp(building)) consider(building);
    for (const building of buildings) if (bunkerUp(building)) consider(building);
  }

  if (!found) {
    for (const building of buildings) {
      if (building.hp <= 0 || !isMainTarget(building.kind)) continue;
      if (building.kind === "tower" && !isBunker(building.type) && building.jarred) continue;
      consider(building);
    }
  }
  if (best === null && skipped && scoring) {
    return findChampionTarget(yard, fromX, fromY, context, krallen, {
      bonus: scoring.bonus,
      skip: () => false,
      ...(scoring.seen ? { seen: scoring.seen } : {}),
    });
  }
  return best;
};
