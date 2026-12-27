import {
  CellType,
  isFogCell,
  isPlayerCell,
  isWaterCell,
  type AreaCellGrid,
  type BaseLoadResponse,
  type ChampionSaveEntry,
  type MapCell,
  type PlayerCell,
} from "@/api/types";
import { hexShape, type OffsetCell } from "@/game/HexGrid";
import { academyRanks } from "@/game/combat/rules/defence";
import { surfaceAcademy } from "@/game/monsters/infernoOnSurface";
import {
  hexDistance,
  mainYardRange,
  outpostRange,
  withExtraReach,
} from "@/game/maproom/rules/range";
import { currentAllianceBonuses } from "@/game/alliance/allianceBonuses";
import { storageCapOf } from "./attackerStorage";
import type {
  AttackRoster,
  AttackTargetKind,
  RosterSource,
  SiegeInventory,
} from "./attackTarget";

/**
 * Whether a map cell can be attacked, and with what.
 *
 * The client-side half of the attack gate (`docs/design/attack-flow.md` §F1;
 * `docs/specs/maproom2.md:365-379` for the Flash client's own checks). Every
 * rule here is also enforced by the server (`baseModeAttack.ts:71-104`,
 * `docs/server-api.md:388-394`), so this is UX — a button that says why it is
 * off — and never the authority. A refusal the client misses still comes back
 * from the server and is shown the same way.
 *
 * Pure, and read only from what the map already holds: the cell payloads in
 * the loaded zones and the player's own save from the map's opening
 * `loadOwnYard`. Nothing here fetches.
 */

/**
 * How far one of the player's own cells can fling: its flinger's reach
 * (`game/maproom/rules/range.ts`, the rule the server measures with too),
 * plus the alliance's extra cells (Conquest's full Teratorn: +1), which the
 * server's range check adds the same way (`rangeCheck.ts`).
 */
export const cellReach = (cell: PlayerCell, extra: number = currentAllianceBonuses().reach): number =>
  withExtraReach(cell.b === CellType.OUTPOST ? outpostRange(cell.f) : mainYardRange(cell.f), extra);

/**
 * Hex steps between two cells on the wrapping world: the distance the
 * server's range check measures (`rangeCheck.ts`), and the one the map is
 * drawn with.
 */
export const cellDistance = (a: OffsetCell, b: OffsetCell): number =>
  hexDistance({ x: a.col, y: a.row }, { x: b.col, y: b.row }, hexShape());

/** One of the player's own cells, with where it is. */
export interface OwnCell {
  readonly col: number;
  readonly row: number;
  readonly cell: PlayerCell;
}

/**
 * Every cell marked `mine` across the loaded zones, once each.
 *
 * Neighbouring zones overlap by one row and one column (`zones.ts`), so a
 * cell on a zone edge arrives in two zones, four at a corner. Counted per
 * copy, a yard there flung its housing twice over: the attack screen offered
 * monsters the server never housed, and the save was refused because the
 * server's replay flings only what was housed (`fightableLog`). The copy from
 * the zone fetched last is the one read, mine or not.
 */
export const ownCellsIn = (zones: Iterable<{ data: AreaCellGrid; fetchedAt?: number }>): OwnCell[] => {
  const latest = new Map<string, { fetchedAt: number; own: OwnCell | null }>();
  for (const zone of zones) {
    const fetchedAt = zone.fetchedAt ?? 0;
    for (const [x, column] of Object.entries(zone.data)) {
      for (const [y, cell] of Object.entries(column)) {
        const key = `${x},${y}`;
        const seen = latest.get(key);
        if (seen && seen.fetchedAt > fetchedAt) continue;
        const own = isPlayerCell(cell) && cell.mine === 1 ? { col: Number(x), row: Number(y), cell } : null;
        latest.set(key, { fetchedAt, own });
      }
    }
  }
  return [...latest.values()].flatMap(({ own }) => (own ? [own] : []));
};

/** The player's yards whose Flinger reaches `target`: the ones an attack on it takes its army from. */
export const yardsInReach = <Own extends OwnCell>(ownCells: readonly Own[], target: OffsetCell): Own[] =>
  ownCells.filter((own) => {
    const reach = cellReach(own.cell);
    return reach > 0 && cellDistance(own, target) <= reach;
  });

/**
 * The player's outposts whose zones the map has not loaded, so it can fetch
 * them (#187). The roster is read off the loaded zones, and an outpost far
 * from where the map opened would otherwise not count until the player
 * panned past it, although its flinger may reach the target.
 */
export const outpostsToLoad = (
  outposts: readonly { cell: OffsetCell }[],
  loaded: (col: number, row: number) => boolean,
): OffsetCell[] =>
  outposts.map(({ cell }) => cell).filter((cell) => !loaded(cell.col, cell.row));

/** Which load mode family a cell payload takes. */
export const targetKind = (payload: MapCell): AttackTargetKind | null => {
  if (isWaterCell(payload) || isFogCell(payload)) return null;
  if (payload.b === CellType.WILD_MONSTER) return "wild";
  return payload.b === CellType.OUTPOST ? "outpost" : "main";
};

/** Owner username, or a wild monster camp's tribe name. */
export const targetName = (payload: MapCell): string => {
  if (isWaterCell(payload)) return "Water";
  if (isFogCell(payload)) return "Fog";
  return payload.n;
};

/** Building type 51, the Catapult (`YARD_PROPS.as:3849`, `BUILDING51.as`). */
const CATAPULT_TYPE = 51;

/**
 * The attacker's catapult level, which decides which bombs exist: twig at 1,
 * pebble at 2, putty at 3 (`ResourceBombs.as:48-226`).
 *
 * The Flash client read it off the Catapult *building* in the player's yard
 * (`GLOBAL.as:833-835`, `_attackersCatapult = GLOBAL._bCatapult._lvl.Get()`)
 * and wrote the same figure into the save's `catapult` field on every save
 * (`BASE.as:3179`), so in the Flash game the two never disagreed. The web
 * client does not write that field, so on a yard whose Catapult was upgraded
 * since — or on the sandbox fixture, which starts at `catapult: 1` with a
 * level-4 building — the copy goes stale and the pebble and putty tiers
 * vanish (issue #70). The building is the truth; the save field only stands
 * in for a load that carries no `buildingdata`. The higher of the two is
 * taken so a save whose building rows are missing cannot lose a level the
 * field still records.
 *
 * A Catapult still on its initial build (`cB` present) is level 0, as the
 * `BuildingData` type documents; a row without `l` is level 1.
 */
export const ownCatapultLevel = (
  ownSave: Pick<BaseLoadResponse, "catapult" | "buildingdata"> | null,
): number => {
  if (!ownSave) return 0;
  const saved = typeof ownSave.catapult === "number" && ownSave.catapult > 0 ? ownSave.catapult : 0;
  let built = 0;
  for (const row of Object.values(ownSave.buildingdata ?? {})) {
    if (!row || row.t !== CATAPULT_TYPE) continue;
    if (row.cB !== undefined) continue;
    const level = typeof row.l === "number" ? row.l : 1;
    built = Math.max(built, level);
  }
  return Math.max(saved, built);
};

/**
 * What the player can fling at `target`: the housed monsters of every own cell
 * whose flinger reaches it, summed per type
 * (`PopupAttackA.as:214-239`; `docs/specs/combat.md:278-286`).
 *
 * `ownSave` is the map's own-yard load, which carries the champions, the
 * academy levels, the Catapult building (see {@link ownCatapultLevel}), the
 * siege inventory; all belong to the player, not to any one cell.
 *
 * `sources` keeps each contributing cell's whole `m` blob, keyed by its base
 * id, because the attack save has to write the cell's housing back in full
 * (see `RosterSource`). Ordered by base id so two builds from the same zones
 * agree regardless of which zone arrived first.
 */
export const rosterInRange = (
  target: OffsetCell,
  ownCells: readonly OwnCell[],
  ownSave: RosterSave | null,
): AttackRoster => {
  const sources: RosterSource[] = [];
  let flingerLevel = 0;
  for (const own of yardsInReach(ownCells, target)) {
    flingerLevel = Math.max(flingerLevel, own.cell.f ?? 0);

    const m = own.cell.m;
    if (typeof m !== "object" || m === null) continue;
    // An outpost under damage protection: flinging from it ends that (desk card pvp-war1).
    const shielded = own.cell.b === CellType.OUTPOST && own.cell.p === 1;
    sources.push({
      baseid: own.cell.bid,
      m,
      ...(shielded ? { shield: { ends: own.cell.pe ?? 0, col: own.col, row: own.row } } : {}),
    });
  }
  sources.sort((a, b) => (a.baseid < b.baseid ? -1 : a.baseid > b.baseid ? 1 : 0));

  return rosterOf(sources, flingerLevel, ownSave);
};

/** What of the own-yard load a roster reads. */
export type RosterSave = Pick<
  BaseLoadResponse,
  | "champion"
  | "academy"
  | "catapult"
  | "buildingdata"
  | "storedata"
  | "resources"
  | "credits"
> &
  Partial<Pick<BaseLoadResponse, "infernoacademy" | "type">> & { siege?: unknown; outposts?: unknown };

/**
 * What a Map Room 1 player can fling (issue #132): the main yard's housing
 * and nothing else, since Map Room 1 has no outposts, and the Flinger's
 * level. The one source is the main yard itself, keyed by its base id, which
 * is the only `monsterupdate` entry the server reads on a Map Room 1 save
 * (`scaledMR1Tribes.ts`; a player target settles the same way,
 * `monsterUpdateHandler.ts`).
 */
export const mainYardRoster = (
  ownSave: RosterSave & Pick<BaseLoadResponse, "baseid" | "monsters">,
  flingerLevel: number,
): AttackRoster => {
  const m = ownSave.monsters;
  const sources: RosterSource[] =
    typeof m === "object" && m !== null
      ? [{ baseid: String(ownSave.baseid), m: m as RosterSource["m"] }]
      : [];
  return rosterOf(sources, flingerLevel, ownSave);
};

/** The monsters summed over `sources`, and what belongs to the player. */
const rosterOf = (
  sources: RosterSource[],
  flingerLevel: number,
  ownSave: RosterSave | null,
): AttackRoster => {
  const monsters = monstersOf(sources);

  // Inferno monsters at their Inferno Academy level and Infernal Lab rank, as
  // the server freezes them at the load (`surfaceArmy`, desk inferno-ranks1),
  // so the roster does not show them at level 1 before that answer arrives.
  const academy = surfaceAcademy(ownSave);
  const levels: Record<string, number> = {};
  for (const [id, entry] of Object.entries(academy ?? {})) {
    if (typeof entry?.level === "number") levels[id] = entry.level;
  }

  const siege = ownSave?.siege;
  const ranks = academyRanks(academy);

  return {
    monsters,
    levels,
    ...(Object.keys(ranks).length > 0 ? { ranks } : {}),
    champions: ownSave?.champion ?? [],
    flingerLevel,
    catapultLevel: ownCatapultLevel(ownSave),
    sources,
    siege: typeof siege === "object" && siege !== null ? (siege as SiegeInventory) : null,
    resources: ownSave?.resources ?? null,
    storageCap: ownSave ? storageCapOf(ownSave) : null,
    ...(typeof ownSave?.credits === "number" ? { credits: ownSave.credits } : {}),
  };
};

/** Monsters per id summed over sources' `housed`, positive counts only. */
export const monstersOf = (sources: readonly RosterSource[]): Record<string, number> => {
  const monsters: Record<string, number> = {};
  for (const { m } of sources) {
    const housed = m["housed"];
    if (typeof housed !== "object" || housed === null) continue;
    for (const [id, count] of Object.entries(housed as Record<string, unknown>)) {
      if (typeof count !== "number" || count <= 0) continue;
      monsters[id] = (monsters[id] ?? 0) + count;
    }
  }
  return monsters;
};

/**
 * The roster once smart moving has moved monsters into the yards in range
 * (beta 9): each yard's housing as the attack load served it (`smartmoved`,
 * the attack session's own record), so the battle can fling the monsters that
 * just moved in and the attack save's `monsterupdate` counts them. A yard the
 * served housing does not name keeps what the map had.
 */
export const rosterWithHousing = (
  roster: AttackRoster,
  housed: Readonly<Record<string, Readonly<Record<string, number>>>>,
): AttackRoster => {
  const byId = new Map(roster.sources.map((source) => [source.baseid, source]));
  for (const [baseid, counts] of Object.entries(housed)) {
    const known = byId.get(baseid);
    byId.set(baseid, { ...known, baseid, m: { ...(known?.m ?? {}), housed: { ...counts } } });
  }
  const sources = [...byId.values()].sort((a, b) => (a.baseid < b.baseid ? -1 : a.baseid > b.baseid ? 1 : 0));
  return { ...roster, sources, monsters: monstersOf(sources) };
};

/**
 * The roster with the army the attack load served (`attackerhoused`), which is
 * all the server's replay lets the attack fling: a yard it does not name gives
 * nothing. The map's copy can be old, as after a Repeat that spent the army
 * while the yard's zone was off the screen. Unchanged when none was served.
 */
export const rosterServed = (roster: AttackRoster, served: unknown): AttackRoster => {
  if (typeof served !== "object" || served === null || Array.isArray(served)) return roster;
  const housed: Record<string, Record<string, number>> = {};
  for (const [baseid, counts] of Object.entries(served)) {
    if (typeof counts === "object" && counts !== null) housed[baseid] = counts as Record<string, number>;
  }
  return rosterWithHousing({ ...roster, sources: roster.sources.filter(({ baseid }) => baseid in housed) }, housed);
};

/** A champion that may be flung (`combat.md:750-751`). */
export const isHealthyChampion = (champion: ChampionSaveEntry): boolean =>
  champion.hp > 0 && champion.status === 0;

/** True when the roster holds at least one monster or a healthy champion. */
export const hasAnythingToSend = (roster: AttackRoster): boolean =>
  Object.values(roster.monsters).some((count) => count > 0) ||
  roster.champions.some(isHealthyChampion);

/**
 * Attack's refusal when the yards in range hold nothing to send. Smart moving
 * (beta 9) may still bring a camp's saved army in, so the map asks it first.
 */
export const NOTHING_IN_RANGE = "You have no monsters or healthy champion in range.";

/** Attack's refusal on a tribe camp at 100% damage: nothing is left standing to attack. */
export const WIPED_OUT = "Destroyed 100%: nothing left to attack.";

/**
 * Why Attack is not offered on this cell, or null when it is.
 *
 * The order is the Flash client's (`maproom2.md:365-379`), minus the feature
 * flag (the server no longer reads one) and the two confirmation prompts,
 * which do not block. The wording is what the button shows.
 */
export const attackRefusal = (
  payload: MapCell | undefined,
  roster: AttackRoster,
  nowSeconds: number,
): string | null => {
  if (!payload) return "Waiting for this zone to load.";
  if (isWaterCell(payload)) return "Water cannot be attacked.";
  if (isFogCell(payload)) return "That cell is hidden by fog.";
  if (isPlayerCell(payload)) {
    const outpost = payload.b === CellType.OUTPOST;
    if (payload.mine === 1) return outpost ? "This is your own outpost." : "This is your own yard.";
    if (payload.p === 1) {
      return outpost ? "This outpost is under damage protection." : "This yard is under damage protection.";
    }
    if (payload.t !== undefined && payload.t > nowSeconds) return "You have a truce with this player.";
  } else if (payload.b === CellType.WILD_MONSTER && payload.dm >= 100) {
    // A camp wrecked to the last building (owner, 1 Dec 2026): Attack shows, greyed.
    return WIPED_OUT;
  }
  if (roster.flingerLevel === 0) return "None of your flingers can reach this cell.";
  if (!hasAnythingToSend(roster)) return NOTHING_IN_RANGE;
  return null;
};
