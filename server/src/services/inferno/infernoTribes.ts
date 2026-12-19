import { infernoConfig } from "../../config/InfernoConfig.js";
import { UNDER_HALL_TYPE } from "../../game-data/buildingCosts.js";
import { molochTribes } from "../../game-data/tribes/inferno/molochTribes.js";
import { INFERNO_TRIBES } from "../../enums/Tribes.js";
import { InfernoTribeScale } from "../../enums/Tribes.js";
import { calculateBaseLevel } from "../base/calculateBaseLevel.js";
import { baseValueOf } from "../base/economy/resourceBudget.js";
import {
  HOUSING_BUNKER_BUILDING_TYPE,
  housingBunkerCapacity,
  HOUSING_EXPANSION_MULTIPLIER,
} from "../monsters/transferRules.js";
import { levelOf } from "../yardplanner/costs.js";
import type { BuildingDataMap } from "../../types/BuildingData.js";
import type { SaveData } from "../../types/EntityData.js";
import type { JsonObject } from "../../types/JsonObject.js";
import type { TribeData } from "../../types/TribeData.js";

/**
 * The Moloch tribes of the Inferno map (`docs/design/inferno.md` §2.7, WP
 * 2.7-2.8), pure: which seven a player faces, their levels, when a wrecked one
 * is back, what one fling may carry from the Inferno yard, and when an attack
 * on one is won. `infernoTribeMap.ts` reads and writes the rows; the attack
 * start and landing (`controllers/inferno/tribeAttack.ts`,
 * `infernoTribeLanding.ts`) fight by these.
 *
 * Every player fights their own copy of the 21 tribe yards
 * (`game-data/tribes/inferno/molochTribes.ts`, base ids 214-234), as with Map
 * Room 1's tribes: what an attack did to one is kept in the player's
 * `maproom_inferno.tribedata` until it respawns.
 */

/** The first and last Moloch tribe base ids (214-220, 221-227, 228-234). */
export const INFERNO_TRIBE_FIRST_BASEID = 214;
export const INFERNO_TRIBE_LAST_BASEID = 234;

/** A wrecked tribe is back an hour after it fell (the old server's `createInfernoTribes.ts`). */
export const INFERNO_TRIBE_RESPAWN_SECONDS = 60 * 60;

/** The seven tribes' levels next to the player's, in base id order. */
export const INFERNO_TRIBE_LEVEL_OFFSETS = [-2, -1, 0, 0, 0, 1, 3] as const;

/** Whether `baseid` names one of the 21 Moloch tribe yards. */
export const isInfernoTribeBaseid = (baseid: unknown): boolean => {
  const text = String(baseid ?? "");
  if (!/^\d+$/.test(text)) return false;
  const id = Number(text);
  return id >= INFERNO_TRIBE_FIRST_BASEID && id <= INFERNO_TRIBE_LAST_BASEID;
};

/** A tribe yard's data, or undefined for any other base id. */
export const infernoTribeYardOf = (baseid: string): SaveData | undefined =>
  isInfernoTribeBaseid(baseid) ? molochTribes.find((yard) => yard.baseid === baseid) : undefined;

/**
 * The Inferno yard's level, which picks the tribes: its own points and the
 * value of its buildings at the Inferno prices (`BASE.BaseLevel()` on the
 * Inferno yard, `BASE.as:4830-4861`, `:4867`; Flash keeps the higher of the
 * stored value and what the buildings are worth).
 */
export const infernoYardLevel = (yard: InfernoLevelYard): number =>
  calculateBaseLevel(yard.points ?? "0", String(infernoBaseValue(yard)));

/** The slice of an Inferno yard its level reads. */
export interface InfernoLevelYard {
  points?: string | null;
  basevalue?: string | null;
  buildingdata?: BuildingDataMap | null;
}

/** The higher of the stored value and what the buildings are worth at the Inferno prices. */
const infernoBaseValue = (yard: InfernoLevelYard): number => {
  const stored = Number(yard.basevalue);
  return Math.max(Number.isFinite(stored) ? stored : 0, baseValueOf(yard.buildingdata, "inferno"));
};

/**
 * The points behind {@link infernoYardLevel}: the Inferno yard's own points
 * and its value, for the XP bar the top bar shows in the Inferno (beta 10).
 */
export const infernoYardPoints = (yard: InfernoLevelYard): number => {
  const points = Number(yard.points ?? "0");
  return (Number.isFinite(points) ? points : 0) + infernoBaseValue(yard);
};

/** The tier's first base id for an Inferno yard level: up to 10, 214; up to 20, 221; then 228. */
export const infernoTribeFirstBaseid = (level: number): number => {
  if (level <= INFERNO_TRIBES[InfernoTribeScale.LOW].maxLevel) return INFERNO_TRIBES[InfernoTribeScale.LOW].minTribeId;
  if (level <= INFERNO_TRIBES[InfernoTribeScale.MID].maxLevel) return INFERNO_TRIBES[InfernoTribeScale.MID].minTribeId;
  return INFERNO_TRIBES[InfernoTribeScale.HIGH].minTribeId;
};

/** One of the seven tribes a player faces now. */
export interface InfernoTribeSlot {
  baseid: string;
  /** The level the map shows: the player's Inferno level with the slot's offset, at least 1. */
  level: number;
}

/** The seven tribes an Inferno yard of `level` faces, in base id order. */
export const currentInfernoTribes = (level: number): InfernoTribeSlot[] => {
  const first = infernoTribeFirstBaseid(level);
  const own = Math.max(1, level);
  return INFERNO_TRIBE_LEVEL_OFFSETS.map((offset, index) => ({
    baseid: String(first + index),
    level: Math.max(1, own + offset),
  }));
};

/** When a wrecked tribe is back, or 0 when it is standing. One with no time on it is back already. */
export const infernoTribeRespawnAt = (tribe: Pick<TribeData, "destroyed" | "destroyedAt"> | undefined): number => {
  if (!tribe?.destroyed) return 0;
  return (tribe.destroyedAt ?? 0) + INFERNO_TRIBE_RESPAWN_SECONDS;
};

/** Whether a wrecked tribe has come back by `now`. */
export const infernoTribeRespawned = (tribe: Pick<TribeData, "destroyed" | "destroyedAt">, now: number): boolean =>
  Boolean(tribe.destroyed) && now >= infernoTribeRespawnAt(tribe);

/** Stands a wrecked tribe back up: fresh health, nothing looted yet. */
export const respawnInfernoTribe = (tribe: TribeData): void => {
  tribe.destroyed = 0;
  tribe.destroyedAt = undefined;
  tribe.tribeHealthData = {};
  tribe.monsters = undefined;
  tribe.damage = undefined;
  tribe.looted = undefined;
};

/** The Inferno shop's Housing Expansion (`STORE.as:210`). */
const INFERNO_HOUSING_EXPANSION = "EXHI";

/**
 * What one fling may carry from the Inferno yard into a tribe or player
 * attack: the room of ALL its finished Compounds (Housing Bunkers) together,
 * each at its level's 200/300/520/780/1,140/1,500, and a quarter more on each
 * while the Inferno's Housing Expansion (`EXHI`) runs, rounded down per
 * Compound as the housing is (`deriveHousingCapacity`). Owner, 5 Dec 2026
 * (beta 12, desk inferno-numbers): "fling = all Compounds", and Housing
 * Expansion raises the fling too, so three level 6 Compounds fling 4,500, or
 * 5,625 with `EXHI`.
 *
 * Before beta 12 this was what the yard's one best Compound held (owner
 * decision R11, §2.5 "Map"; Flash read the Flinger table at the Housing
 * Bunker's level, `GLOBAL.as:836-838`, `ATTACK.as:588`). A Compound still
 * being built counts for none; one part-way through an upgrade counts at its
 * old level, and a damaged one counts in full, as before. 0 with none.
 *
 * @param buildingdata - The Inferno yard's buildings.
 * @param storedata - The Inferno yard's own store data, where `EXHI` is kept.
 * @param now - Unix seconds; `EXHI` counts while its end is after this.
 */
export const infernoTribeFlingCapacity = (
  buildingdata: BuildingDataMap | null | undefined,
  storedata?: JsonObject | null,
  now = 0
): number => {
  // Housing Expansion raises the fling only with `INFERNO_NEXT` on (beta 12); off, as in beta 11, it does not.
  const expansion = infernoConfig.next && Number(storedata?.[INFERNO_HOUSING_EXPANSION]?.e ?? 0) > now && now > 0;
  // 1,500 at level 6 with `INFERNO_NEXT` on, else 1,820 (`housingBunkerCapacity`).
  const ladder = housingBunkerCapacity();
  let total = 0;
  for (const building of Object.values(buildingdata ?? {})) {
    if (Number(building?.t) !== HOUSING_BUNKER_BUILDING_TYPE) continue;
    const level = levelOf(building);
    if (level < 1) continue;
    const room = ladder[Math.min(level, ladder.length) - 1] ?? 0;
    total += expansion ? Math.trunc(room * HOUSING_EXPANSION_MULTIPLIER) : room;
  }
  return total;
};

/**
 * Whether the tribe's Under Hall has fallen, which wins the attack: Flash's
 * wild-monster rule (`ATTACK.as:957-967`, any Town Hall, `BUILDING14`, at 0
 * health), with no damage threshold outside the Descent. Health missing from
 * `health` is a standing building.
 */
export const underHallFallen = (
  buildingdata: JsonObject | BuildingDataMap | null | undefined,
  health: Readonly<Record<string, unknown>> | null | undefined
): boolean => {
  for (const [key, row] of Object.entries(buildingdata ?? {})) {
    if (!row || typeof row !== "object" || Number((row as { t?: unknown }).t) !== UNDER_HALL_TYPE) continue;
    const id = String((row as { id?: unknown }).id ?? key);
    const left = health?.[id] ?? health?.[key];
    if (left !== undefined && Number(left) <= 0) return true;
  }
  return false;
};
