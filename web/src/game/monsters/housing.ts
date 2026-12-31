import type { AcademyData, BaseLoadResponse } from "@/api/types";
import { capacity } from "@/game/combat/rules";
import { keptCompoundRoom } from "@/game/inferno/compoundRoom";
import { compareListOrder, housingSpace, monsterEntry, type MonsterEntry } from "./monsterCatalogue";
import { surfaceAcademy } from "./infernoOnSurface";

/**
 * Monster Housing on the client: the Housing tab's roster and building list
 * and the Monsters screen header's used/total (`docs/design/yard-buildings.md`
 * §4.1, §4.5).
 *
 * The same arithmetic the server uses (`deriveHousingCapacity` and
 * `housingUsed`, `server/src/services/monsters/transferRules.ts`, which
 * `server/src/services/yard/housing.ts` wraps): every finished Housing
 * building at its level's Map Room 2 room, none at 10 health or below, 1.25x
 * while Housing Expansion (`EXH`) runs; each housed monster at its academy
 * level's space. A building part-way through an upgrade houses at its old
 * level, because `l` only moves when the upgrade finishes. The server has no
 * separate "under repair" rule: a damaged building counts by its health alone.
 *
 * On the Inferno yard (its save's `type` is `inferno`, Inferno WP 2.4) the
 * housing is its Compounds, the Housing Bunker type 128 at the Inferno's
 * 200/300/520/640/900/1200 (`HOUSING.as:65`; one from before beta 14 may keep
 * its old room, `keptCompoundRoom`), and the expansion is the
 * Inferno shop's `EXHI`, as the server counts them (`deriveHousingCapacity`).
 */

/** Housing type id (`client/scripts/YARD_PROPS.as:1553`). */
export const HOUSING_TYPE = 15;

/** The Inferno yard's housing, the Compound (`HOUSINGBUNKER`, `INFERNOYARDPROPS.as:5995`). */
export const HOUSING_BUNKER_TYPE = 128;

/** Whether a save is the Inferno yard's. */
const isInfernoSave = (save: Pick<BaseLoadResponse, "type">): boolean => save.type === "inferno";

/** The housing building type of the yard `save` is. */
export const housingTypeOf = (save: Pick<BaseLoadResponse, "type">): number =>
  isInfernoSave(save) ? HOUSING_BUNKER_TYPE : HOUSING_TYPE;

/** A Housing building at or below this health houses nothing (`client/scripts/HOUSING.as:66-67`). */
export const HOUSING_MIN_HEALTH = 10;

/**
 * Housing Expansion: 375 Shiny for 1.25x housing over 24 hours
 * (`server/src/game-data/store/storeItems.ts` `EXH`, `client/scripts/STORE.as:2423-2431`).
 * The shop refuses it while one runs (`409 alreadyActive`).
 */
export const HOUSING_EXPANSION = {
  item: "EXH",
  price: 375,
  seconds: 86_400,
  multiplier: 1.25,
} as const;

/** The Inferno's Housing Expansion, `EXHI`: the same 375 Shiny for 1.25x over 24 hours. */
export const INFERNO_HOUSING_EXPANSION = { ...HOUSING_EXPANSION, item: "EXHI" } as const;

/** The Housing Expansion the yard `save` is sells. */
export const housingExpansionOf = (
  save: Pick<BaseLoadResponse, "type">,
): typeof HOUSING_EXPANSION | typeof INFERNO_HOUSING_EXPANSION =>
  isInfernoSave(save) ? INFERNO_HOUSING_EXPANSION : HOUSING_EXPANSION;

export interface HousingSummary {
  readonly used: number;
  readonly total: number;
}

/** Why a Housing building houses nothing, or null when it counts. */
export type HousingZeroReason = "building" | "damaged";

/** One Housing building as the tab lists it. */
export interface HousingBuildingRow {
  readonly id: number;
  /** The level it houses at: the old one while an upgrade runs. */
  readonly level: number;
  /** What it houses now, EXH included; 0 when {@link zero} says why. */
  readonly capacity: number;
  readonly zero: HousingZeroReason | null;
  /** True while an upgrade runs: it still houses at {@link level}. */
  readonly upgrading: boolean;
  /** How much of {@link capacity} is old room a Compound from before beta 14 keeps; absent for none. */
  readonly kept?: number;
}

/** One monster type in the housed army. */
export interface HousedRow {
  readonly monster: MonsterEntry;
  readonly count: number;
  /** Space one takes at its academy level. */
  readonly each: number;
  readonly total: number;
}

/** The academy level a monster hatches and houses at; absent means 1. */
export const academyLevel = (academy: AcademyData | null | undefined, id: string): number => {
  const level = Number(academy?.[id]?.level);
  return Number.isFinite(level) && level >= 1 ? Math.floor(level) : 1;
};

/** How many of one monster are housed: 0 for none or a count that is not a number. */
export const housedCount = (save: Pick<BaseLoadResponse, "monsters">, id: string): number => {
  const count = Math.floor(Number(save.monsters?.housed?.[id] ?? 0));
  return Number.isFinite(count) && count > 0 ? count : 0;
};

/** When the running Housing Expansion ends (unix seconds), or null when none runs. */
export const expansionEndsAt = (save: BaseLoadResponse, now: number): number | null => {
  const ends = Number(save.storedata?.[housingExpansionOf(save).item]?.e);
  return Number.isFinite(ends) && ends > now ? ends : null;
};

/** Every Housing building in the yard, by id, with what each houses and why not. */
export const housingBuildings = (save: BaseLoadResponse, now: number): HousingBuildingRow[] => {
  const expanded = expansionEndsAt(save, now) !== null;
  const type = housingTypeOf(save);
  const kind = isInfernoSave(save) ? "inferno" : "main";
  const scale = (room: number): number => (expanded ? Math.trunc(room * HOUSING_EXPANSION.multiplier) : room);
  const rows: (HousingBuildingRow & { readonly mark: unknown })[] = [];
  for (const [key, building] of Object.entries(save.buildingdata ?? {})) {
    if (!building || Number(building.t) !== type) continue;
    const id = Number(building.id ?? key);
    const level = Math.max(1, Math.floor(Number(building.l ?? 1)) || 1);
    const health = save.buildinghealthdata?.[String(building.id ?? key)] ?? building.hp;
    const zero: HousingZeroReason | null =
      Number(building.cB ?? 0) > 0
        ? "building"
        : health !== undefined && Number(health) <= HOUSING_MIN_HEALTH
          ? "damaged"
          : null;
    rows.push({
      id,
      level,
      capacity: zero ? 0 : scale(capacity(type, level, kind)),
      zero,
      upgrading: zero === null && Number(building.cU ?? 0) > 0,
      mark: building["kl"],
    });
  }
  const standing = rows.filter((row) => row.zero === null);
  const kept = kind === "inferno" ? keptCompoundRoom(standing.map((row) => ({ level: row.level, kept: row.mark })), scale) : 0;
  // The old room goes to the marked Compound of the highest level, so the blocks add up to the total.
  const keeper = kept > 0 ? standing.filter((row) => Number(row.mark) >= 1).sort((a, b) => b.level - a.level)[0] : undefined;
  return rows
    .sort((a, b) => a.id - b.id)
    .map(({ mark: _mark, ...row }) => (row.id === keeper?.id ? { ...row, capacity: row.capacity + kept, kept } : row));
};

/** Housing capacity from the yard's own Housing buildings. */
export const housingCapacity = (save: BaseLoadResponse, now: number): number =>
  housingBuildings(save, now).reduce((total, row) => total + row.capacity, 0);

/** The housed army, one row per type in the hatchery and housing list order. */
export const housedRows = (save: BaseLoadResponse): HousedRow[] => {
  const rows: HousedRow[] = [];
  const academy = surfaceAcademy(save);
  for (const [id, raw] of Object.entries(save.monsters?.housed ?? {})) {
    const count = Number(raw);
    const monster = monsterEntry(id);
    if (!monster || !Number.isFinite(count) || count <= 0) continue;
    // An Inferno monster at its Inferno Academy level (`infernoacademy`), as the
    // server's Cavern Transfer counts it. No Inferno monster's size changes
    // with its level today (one `cStorage` each), so this changes no number.
    const each = housingSpace(id, academyLevel(academy, id)) ?? 0;
    rows.push({ monster, count, each, total: each * count });
  }
  return rows.sort((a, b) => compareListOrder(a.monster, b.monster));
};

/** Space the housed army takes. */
export const housingUsed = (save: BaseLoadResponse): number =>
  housedRows(save).reduce((used, row) => used + row.total, 0);

export const housingSummary = (save: BaseLoadResponse, now: number): HousingSummary => ({
  used: housingUsed(save),
  total: housingCapacity(save, now),
});
