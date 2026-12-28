import {
  AERIAL_DEFENSE_TYPE,
  aerialSalvo,
  BOMBS,
  buildingClass,
  TESLA_TYPE,
  TOWER_STATS,
  towerRange,
  towerRateScale,
  towerStats,
  type CombatTargetKind,
  type TowerLevelStats,
} from "@/game/combat/rules";
import { RADIO_TOWER_TYPE, radioTowerOn } from "@/game/radio/radioTower";
import { capacityNow } from "@/game/inferno/compoundRoom";
import { outpostRange } from "@/game/maproom/rules/range";
import { allowedAt, buildableTypesFor } from "@/game/yard/buildCatalogue";
import { isSurfaceInferno, SURFACE_INFERNO_TYPES } from "@/game/yard/surfaceInferno";
import { BUILDING_COST_ROWS, INFERNO_COST_ROWS } from "@/game/yard/buildingCostData";
import { maxLevel, quantityOf, rowOf, type YardKind } from "@/game/yard/buildingCosts";
import { typeName } from "@/game/yard/planner/summary";
import { maxHealthOn, type YardBuilding } from "@/game/yard/yardModel";
import { CHAMPION_CAGE_TYPE } from "@/game/yard/championModel";
import { HCC_TYPE, hccLimits } from "@/game/monsters/hatchPlan";
import { bombSize } from "@/ui/attack/bombSize";
import { resourceKeyOf, type ResourceKey } from "@/ui/resourceIcon";

/**
 * The per-type rows at the top of the building panel
 * (`docs/design/yard-buildings.md` §3.1 "Per-type info rows").
 *
 * Every figure is read from a generated table, never typed here: tower range
 * and damage from `TOWER_STATS` (§10 Q1), Flinger payload from
 * `MR2_CAPACITY`, harvester and silo ladders from the cost table's `stats`,
 * Town Hall unlocks from each type's `quantity`, Catapult bombs from the bomb
 * table. The one exception is the Flinger's reach in cells, which is a code
 * literal on the server and is mirrored in {@link FLINGER_REACH}.
 *
 * On an outpost (#191) every figure is the outpost table's, as Flash swaps
 * the whole props table in for one (`client/scripts/GLOBAL.as:716-723`):
 * its level caps, its health, tower and capacity ladders (`towerStats`,
 * `capacity` with `kind` "outpost"), and a Flinger reach of one cell a level
 * (`outpostRange`, `BUILDING5.as:16-18`). An outpost's harvesters bank as
 * they make (autobank), so they show no buffer. A tower's Range row is read
 * through the shared rules' `towerRange` rather than off the table directly
 * (issue #262), so it is also stretched or shrunk by the outpost's own map
 * cell height, exactly as the engine's range is; a harvester's rate stays
 * the table's, since the terrain never touches it.
 *
 * A row carries its value now and, where the next level changes it, its value
 * after the upgrade, so the panel can draw "190 → 200". Nothing here touches
 * the DOM; amounts stay numbers so the panel spells them with the shared
 * resource helper.
 */

/**
 * A value on a row: plain text; an amount (of one resource when `resource` is
 * set, of every resource when not, drawn after the four icons), spelled by
 * the panel with the shared helper; or a set of resources, drawn as their
 * icons.
 */
export type InfoValue =
  | { readonly text: string }
  | { readonly amount: number; readonly resource?: ResourceKey; readonly suffix?: string; readonly prefix?: string }
  | { readonly resources: readonly ResourceKey[] };

export interface InfoRow {
  readonly label: string;
  readonly now: InfoValue;
  /** The value one level up, when the next level exists and changes it. */
  readonly next?: InfoValue;
  /** The next level is worse on this row (a number that drops): not drawn as a gain. */
  readonly down?: true;
}

/**
 * One thing a Town Hall level lets the yard build: the type (for its
 * picture), its name, and how many more of it; `added` counts from none
 * when `isNew`.
 */
export interface UnlockItem {
  readonly type: number;
  readonly name: string;
  readonly added: number;
  readonly isNew: boolean;
  /** The yard whose table names and pictures it, when not the panel's own (the Under Hall's main-yard tiles). */
  readonly yard?: YardKind;
}

/** An unlock as words, for a screen reader and the hover: "Cannon Tower +1", "Flinger new". */
export const unlockText = (item: UnlockItem): string => `${item.name} ${item.isNew ? "new" : `+${item.added}`}`;

/**
 * A list row: Town Hall unlocks, which do not fit "now → next". `label` is
 * short ("Lv 3 unlocks"); `title` says whose level it is ("Town Hall 3
 * unlocks"). No items means the level brings no new buildings.
 */
export interface InfoList {
  readonly label: string;
  readonly title: string;
  readonly items: readonly UnlockItem[];
}

export interface BuildingInfo {
  readonly rows: readonly InfoRow[];
  readonly list: InfoList | null;
  /**
   * The Under Hall's second list: what its next level lets the main yard
   * build ({@link underHallYardUnlocks}). Null everywhere else, and when
   * that level adds nothing there.
   */
  readonly yardList: InfoList | null;
}

const FLINGER_TYPE = 5;
const SILO_TYPE = 6;
const TOWN_HALL_TYPE = 14;
const CATAPULT_TYPE = 51;

/**
 * A main yard's Flinger reach in map cells, by Flinger level 1 to 4
 * (`mainYardRange`, `web/src/game/maproom/rules/range.ts`).
 */
export const FLINGER_REACH: readonly number[] = [4, 6, 8, 10];

/** The harvesters and the resource each one makes. */
const HARVESTER_RESOURCE: Readonly<Record<number, ResourceKey>> = {
  1: "r1",
  2: "r2",
  3: "r3",
  4: "r4",
};

/**
 * Damage per second as the original's upgrade text spells it:
 * `int(damage × 40 / rate)` (`client/scripts/BTOWER.as:144-147`).
 */
export const damagePerSecond = (damage: number, rate: number): number =>
  rate > 0 ? Math.trunc((damage * 40) / rate) : 0;

/**
 * The damage a tower deals each time it re-arms: a Spurtz Cannon fires a
 * burst of `shots` shells, one every few ticks, each re-arm (the engine's
 * `SPURTZ_SHOT_TICKS`; the burst ends well inside the re-arm), so its figure
 * counts the whole burst. Only the Spurtz Cannons have `shots`; every other
 * tower deals its `damage` once.
 */
export const burstDamage = (stats: TowerLevelStats): number => (stats.damage ?? 0) * (stats.shots ?? 1);

const text = (value: string): InfoValue => ({ text: value });

const sameValue = (a: InfoValue, b: InfoValue): boolean => JSON.stringify(a) === JSON.stringify(b);

/**
 * A row, with `next` dropped when it is missing or unchanged. `numbers` are
 * the two values compared, when they are numbers, so a drop is marked.
 */
const row = (
  label: string,
  now: InfoValue,
  next?: InfoValue | null,
  numbers?: readonly [now: number, next: number | undefined],
): InfoRow => {
  if (!next || sameValue(now, next)) return { label, now };
  const down = numbers && numbers[1] !== undefined && numbers[1] < numbers[0];
  return down ? { label, now, next, down: true } : { label, now, next };
};

/** A whole number now and next, "190 → 200", marked down when it drops. */
const countRow = (label: string, now: number, next: number | undefined): InfoRow =>
  row(
    label,
    text(now.toLocaleString("en-US")),
    next !== undefined ? text(next.toLocaleString("en-US")) : null,
    [now, next],
  );

/** The level the info reads: a building still being built reads as the level 1 it will be. */
const shownLevel = (building: YardBuilding): number => Math.max(building.level, 1);

/** Whether a level one above exists for the type, in this yard's table. */
const nextLevelOf = (building: YardBuilding, kind: YardKind = "main"): number | null => {
  const level = shownLevel(building);
  return level < maxLevel(building.type, kind) ? level + 1 : null;
};

/**
 * Range and damage per second, now and next; an Aerial Defense Tower's shot
 * and salvo, and a Tesla Tower's zap and charge, as their own texts give them.
 *
 * Range is read through the shared rules' `towerRange` rather than off the
 * stats block directly (issue #262): on an outpost it is the table's figure
 * stretched by the cell's `height`, the same reading the engine fires at and
 * the planner's rings now draw. Damage is the table's own — the terrain
 * never touches it (`client/scripts/BTOWER.as:80-85`).
 *
 * Only a tower's: the Siege Works (134, class "special") carries a stats
 * block too, but its `range` is no reach of anything it fires, so it shows
 * no Range row.
 */
const towerRows = (
  building: YardBuilding,
  kind: YardKind,
  height: number,
  landPct = 0,
  wild = false,
): InfoRow[] => {
  if (!TOWER_STATS[building.type] || buildingClass(building.type) !== "tower") return [];
  const level = shownLevel(building);
  const nextLevel = nextLevelOf(building, kind);
  const now = towerStats(building.type, level, kind);
  const next = nextLevel !== null ? towerStats(building.type, nextLevel, kind) : undefined;
  if (!now) return [];

  const rows: InfoRow[] = [];
  const nowRange = towerRange(building.type, level, kind, height, landPct);
  const nextRange =
    nextLevel !== null ? towerRange(building.type, nextLevel, kind, height, landPct) : undefined;
  if (nowRange !== undefined) rows.push(countRow("Range", nowRange, nextRange));
  // The Aerial Defense Tower's text gives a shell's damage and the shots in a
  // salvo instead of damage per second (`BUILDING115.as:165-176`, issue #265).
  if (building.type === AERIAL_DEFENSE_TYPE && now.damage !== undefined) {
    rows.push(countRow("Damage per shot", now.damage, next?.damage));
    rows.push(
      countRow(
        "Shots per salvo",
        aerialSalvo(level),
        nextLevel !== null ? aerialSalvo(nextLevel) : undefined,
      ),
    );
    return rows;
  }
  // The Tesla Tower's `rate` is the zaps in a charge, not a re-arm time, and its
  // text gives a zap's damage and the zaps a charge (`BUILDING25.as:62-73`, issue #266).
  if (building.type === TESLA_TYPE && now.damage !== undefined && now.rate !== undefined) {
    rows.push(countRow("Damage per shot", now.damage, next?.damage));
    rows.push(countRow("Shots per charge", now.rate, next?.rate));
    return rows;
  }
  if (now.damage !== undefined && now.rate !== undefined) {
    // A Spurtz Cannon on a player's main yard reloads slower than its table
    // `rate` (beta 10, `MAIN_YARD_SPURTZ_RELOAD`); the card reads the same
    // scale the engine fires by. A tribe camp reads as a main yard's props
    // but is fought as a tribe yard, so it keeps Flash's rate.
    const combat: CombatTargetKind = wild ? "tribe" : kind;
    const scale = towerRateScale(building.type, combat);
    const damagePerSecondHere = (stats: TowerLevelStats) =>
      damagePerSecond(burstDamage(stats), (stats.rate ?? 0) * scale);
    const perSecond = (stats: TowerLevelStats) => text(`${damagePerSecondHere(stats).toLocaleString("en-US")}/s`);
    const nextFires = next?.damage !== undefined && next.rate !== undefined ? next : undefined;
    rows.push(
      row(
        "Damage",
        perSecond(now),
        nextFires ? perSecond(nextFires) : null,
        [damagePerSecondHere(now), nextFires ? damagePerSecondHere(nextFires) : undefined],
      ),
    );
  }
  return rows;
};

/** Room in monster space, from the Map Room 2 (or outpost) capacity ladders (Flinger, Bunker). */
const capacityRow = (building: YardBuilding, label: string, kind: YardKind): InfoRow | null => {
  const level = shownLevel(building);
  const nextLevel = nextLevelOf(building, kind);
  // The Compound's room as the server's `INFERNO_NEXT` has it (`capacityNow`).
  const now = capacityNow(building.type, level, kind);
  const next = nextLevel !== null ? capacityNow(building.type, nextLevel, kind) : 0;
  if (!(now > 0)) return null;
  return row(
    label,
    text(now.toLocaleString("en-US")),
    next > 0 ? text(next.toLocaleString("en-US")) : null,
  );
};

/**
 * The Hatchery Control Centre's levels (beta 9): its queue, its presets and,
 * at level 3 on the main yard, the outposts it runs from home. The Inferno's
 * Incubator Control Centre has one level and none of these rows.
 */
const hccRows = (building: YardBuilding, kind: YardKind): InfoRow[] => {
  if (kind === "inferno") return [];
  const level = shownLevel(building);
  const nextLevel = nextLevelOf(building, kind);
  const now = hccLimits(level);
  const next = nextLevel !== null ? hccLimits(nextLevel) : null;
  const queue = (at: typeof now) => text(`${at.stacks} × ${at.size}`);
  const rows = [
    row("Queue", queue(now), next ? queue(next) : null),
    row("Presets", text(String(now.presets)), next ? text(String(next.presets)) : null),
  ];
  if (kind === "main") {
    const runs = (at: number) => text(at >= 3 ? "From home" : "No");
    rows.push(row("Runs outposts", runs(level), nextLevel !== null ? runs(nextLevel) : null));
  }
  return rows;
};

const flingerRows = (building: YardBuilding, kind: YardKind): InfoRow[] => {
  const level = shownLevel(building);
  const nextLevel = nextLevelOf(building, kind);
  const reach = (at: number) => {
    const cells =
      kind === "outpost"
        ? outpostRange(at)
        : (FLINGER_REACH[Math.min(at, FLINGER_REACH.length) - 1] ?? 0);
    return text(`${cells} ${cells === 1 ? "cell" : "cells"}`);
  };
  const rows = [row("Attack range", reach(level), nextLevel !== null ? reach(nextLevel) : null)];
  const room = capacityRow(building, "Fling capacity", kind);
  if (room) rows.push(room);
  return rows;
};

/** The resources whose bombs a catapult at this level fires. */
export const bombResources = (catapultLevel: number): ResourceKey[] => {
  const keys: ResourceKey[] = [];
  for (const bomb of BOMBS) {
    const key = resourceKeyOf(bomb.resource);
    if (bomb.catapultLevel <= catapultLevel && !keys.includes(key)) keys.push(key);
  }
  return keys;
};

/**
 * The biggest Goo Jam a catapult at this level fires, and how long it holds a
 * wild monster yard (half that on a player's): "Huge, 15 s". One size a level,
 * so every upgrade has something to show, level 4 too.
 */
export const jamSize = (catapultLevel: number): string => {
  const best = BOMBS.filter((bomb) => bomb.jam !== undefined && bomb.catapultLevel <= catapultLevel).at(-1);
  return best ? `${bombSize(best.id)}, ${best.jam} s` : "None";
};

const catapultRows = (building: YardBuilding, kind: YardKind): InfoRow[] => {
  const level = shownLevel(building);
  const nextLevel = nextLevelOf(building, kind);
  return [
    row(
      "Bombs",
      { resources: bombResources(level) },
      nextLevel !== null ? { resources: bombResources(nextLevel) } : null,
    ),
    row("Goo Jam", text(jamSize(level)), nextLevel !== null ? text(jamSize(nextLevel)) : null),
  ];
};

/** A harvester's rate per hour and buffer, or a silo's storage, now and next. */
const economyRows = (building: YardBuilding, kind: YardKind): InfoRow[] => {
  const stats = rowOf(building.type, kind)?.[6];
  if (!stats) return [];
  const level = shownLevel(building);
  const nextLevel = nextLevelOf(building, kind);
  const at = (ladder: readonly number[], lvl: number | null) =>
    lvl === null ? undefined : ladder[lvl - 1];

  if (building.type === SILO_TYPE) {
    const now = at(stats.capacity, level);
    if (now === undefined) return [];
    const next = at(stats.capacity, nextLevel);
    // Room in every pool at once: the panel draws all four icons, "+7,500".
    const value = (amount: number): InfoValue => ({ amount, prefix: "+" });
    return [row("Storage added", value(now), next !== undefined ? value(next) : null)];
  }

  const resource = HARVESTER_RESOURCE[building.type];
  if (!resource) return [];
  const rate = (lvl: number | null): InfoValue | undefined => {
    const produce = at(stats.produce, lvl);
    const cycle = at(stats.cycleTime, lvl);
    if (produce === undefined || !cycle) return undefined;
    return { resource, amount: Math.round((produce * 3_600) / cycle), suffix: "/h" };
  };
  const buffer = (lvl: number | null): InfoValue | undefined => {
    const capacity = at(stats.capacity, lvl);
    return capacity === undefined ? undefined : { resource, amount: capacity };
  };
  const rows: InfoRow[] = [];
  const rateNow = rate(level);
  if (rateNow) rows.push(row("Makes", rateNow, rate(nextLevel)));
  // An outpost's harvester banks as it makes (autobank): no buffer to show.
  const bufferNow = kind === "outpost" ? undefined : buffer(level);
  if (bufferNow) rows.push(row("Holds", bufferNow, buffer(nextLevel)));
  return rows;
};

/**
 * Kinds a Town Hall's `quantity` ladder counts that the player builds. The
 * Champion Cage's props `type` is "cage" (`YARD_PROPS.as`, id 114), and its
 * Town Hall 4 unlock is one Flash's own text listed.
 */
const COUNTED_KINDS: ReadonlySet<string> = new Set([
  "resource",
  "special",
  "tower",
  "wall",
  "trap",
  "cage",
]);

/**
 * What raising the Town Hall from `level` lets the yard build: every type
 * whose cap rises, by how many ("Cannon Tower +1"), or marked new when the
 * type was not allowed at all before ("Flinger new"). On the Inferno yard (`yard`), what raising the
 * Under Hall lets it build, from the Inferno table, by the Inferno's names
 * (WP 1.19).
 *
 * Only what the yard's build menu offers is listed, as Flash's own Town Hall
 * text skipped every `block`ed type (`client/scripts/BUILDING14.as:91-94`).
 * That drops the Stone Block (18): a legacy row nobody builds, as a placed
 * Block is upgraded to stone (`BASE.as:1538-1541` turns an old one into a
 * level 2 Block), so its `quantity` ladder caps nothing and a "Stone Block
 * +20" tile read as a stone limit that does not exist.
 *
 * The main yard's Inferno buildings (Quake and Magma Towers, Siege Factory
 * and Lab) are left out too: their counts follow the Inferno Under Hall, not
 * the Town Hall (`GLOBAL.GetBuildingTownHallLevel`, `GLOBAL.as:2149-2157`;
 * {@link isSurfaceInferno}), so a Town Hall level unlocks none of them.
 */
export const townHallUnlocks = (level: number, yard: YardKind = "main"): UnlockItem[] => {
  const items: UnlockItem[] = [];
  const inferno = yard === "inferno";
  const buildable = buildableTypesFor(yard);
  for (const [type, name, kind] of inferno ? INFERNO_COST_ROWS : BUILDING_COST_ROWS) {
    if (!COUNTED_KINDS.has(kind) || type === TOWN_HALL_TYPE) continue;
    if (!buildable.has(type) || isSurfaceInferno(type, yard)) continue;
    // Offered, and built, only while it is on.
    if (type === RADIO_TOWER_TYPE && !radioTowerOn()) continue;
    const before = quantityOf(type, level, yard);
    const after = quantityOf(type, level + 1, yard);
    if (after <= before) continue;
    const shown = inferno ? typeName(type, yard) : name;
    items.push({ type, name: shown, added: after - before, isNew: before === 0 });
  }
  return items;
};

/**
 * What raising the Inferno's Under Hall from `level` lets the main yard
 * build: its Quake and Magma Towers and the Siege Factory and Works count by the
 * Under Hall, not the Town Hall (`GLOBAL.GetBuildingTownHallLevel`,
 * `GLOBAL.as:2149-2157`; `server/src/services/yard/surfaceInferno.ts`). Read
 * from the main table at the Under Hall's level, as the build menu caps them
 * (`buildCatalogue.ts`), by the main yard's names. The Siege Factory and Works
 * allow one from Under Hall 1, so no Under Hall upgrade lists them.
 */
export const underHallYardUnlocks = (level: number): UnlockItem[] => {
  const items: UnlockItem[] = [];
  for (const [type, , , , , quantity] of BUILDING_COST_ROWS) {
    if (!SURFACE_INFERNO_TYPES.has(type)) continue;
    const before = allowedAt(quantity, level);
    const after = allowedAt(quantity, level + 1);
    if (after <= before) continue;
    items.push({ type, name: typeName(type, "main"), added: after - before, isNew: before === 0, yard: "main" });
  }
  return items;
};

/**
 * The label of a building's own health. The Champion Cage's says it is the
 * cage's, as its panel also shows the champion's health and full health.
 */
export const buildingHealthLabel = (type: number): string =>
  type === CHAMPION_CAGE_TYPE ? "Cage health" : "Health";

/**
 * The health row: maximum health now and, when the next level raises it,
 * there (owner, 18 Dec: "for each upgrade, show the hp upgrade as well"), as
 * the HP ladder gives it, the outpost's own on an outpost. The current health
 * is the health block's alone (owner, desk win-layout1), so the panel never
 * lists this row; only its "now → next" reaches the upgrade plate.
 */
const healthRow = (building: YardBuilding, kind: YardKind): InfoRow | null => {
  if (building.maxHp === null) return null;
  const nextLevel = nextLevelOf(building, kind);
  const next = nextLevel === null ? null : maxHealthOn(kind, building.type, nextLevel);
  const spell = (value: number) => text(value.toLocaleString("en-US"));
  return row(
    buildingHealthLabel(building.type),
    spell(building.maxHp),
    next === null ? null : spell(next),
    [building.maxHp, next ?? undefined],
  );
};

/**
 * Every info row for one building, read from its yard's table (`kind`).
 *
 * `height` is the outpost's map cell height (issue #262), 0 on the main
 * yard: the one thing a tower's Range row needs that nothing else here does.
 * `wild` marks a tribe camp (`Yard.wild`), which reads the main props but is
 * fought as a tribe yard, so its Spurtz Cannons keep Flash's reload.
 */
export const buildingInfo = (
  building: YardBuilding,
  kind: YardKind = "main",
  height = 0,
  landPct = 0,
  wild = false,
): BuildingInfo => {
  const rows: InfoRow[] = [];
  const health = healthRow(building, kind);
  if (health) rows.push(health);

  switch (building.type) {
    case FLINGER_TYPE:
      rows.push(...flingerRows(building, kind));
      break;
    case CATAPULT_TYPE:
      rows.push(...catapultRows(building, kind));
      break;
    case HCC_TYPE:
      rows.push(...hccRows(building, kind));
      break;
    default: {
      rows.push(...towerRows(building, kind, height, landPct, wild));
      if (TOWER_STATS[building.type]) {
        const room = capacityRow(building, "Holds monsters", kind);
        if (room) rows.push(room);
      }
      rows.push(...economyRows(building, kind));
    }
  }

  let list: InfoList | null = null;
  let yardList: InfoList | null = null;
  if (building.type === TOWN_HALL_TYPE && nextLevelOf(building, kind) !== null) {
    const next = shownLevel(building) + 1;
    list = {
      label: `Lv ${next} unlocks`,
      title: `${kind === "inferno" ? "Under Hall" : "Town Hall"} ${next} unlocks`,
      items: townHallUnlocks(shownLevel(building), kind),
    };
    const onYard = kind === "inferno" ? underHallYardUnlocks(shownLevel(building)) : [];
    if (onYard.length > 0) {
      yardList = { label: "Main yard", title: `Under Hall ${next} unlocks on your main yard`, items: onYard };
    }
  }

  return { rows, list, yardList };
};
