import { armYard } from "../../game-data/events/wastelandArms.js";
import type { WastelandSlot } from "../../game-data/events/wastelandMap.js";
import {
  RESOURCE_KEYS,
  THRONE_KRAMPUS,
  championStat,
  frostifyLayout,
  type DefenderChampion,
  type FrostifyBuilding,
} from "../../game-rules/combat/index.js";
import type { SaveData } from "../../types/EntityData.js";
import type { WastelandYardState } from "./wasteland.js";
import { isDesignedLayout } from "./wastelandLayouts.js";

/**
 * A Frozen Wasteland yard as its attack fights it (pure; the start route,
 * `wastelandAttack.ts`, serves it and keeps it for the landing):
 *
 * - the map's fresh yard (`wastelandAttackGate`'s `yard`: the slot's layout
 *   and its ring's loot); a placeholder layout (a copied camp) with
 *   Frostmaw's defences put on (`frostifyLayout`, its towers at least the
 *   slot's toughness, then only its arm's frost tower kept, `armYard`), a yard the owner designed in the editor's Wasteland
 *   mode exactly as saved (`isDesignedLayout`: its normal defences, any
 *   count of walls and towers, and its tower levels stay);
 * - what earlier attacks on this map left (`kept`): each building's health,
 *   and the loot pool less what they took;
 * - on the Ice Throne, the Throne's boss Krampus (level 6, 3 crystals,
 *   `THRONE_KRAMPUS`), who defends from the Throne itself (the engine's
 *   Frostmaw rule) with the health the last attack left him. That health is
 *   kept with the yard's defenders under {@link THRONE_KRAMPUS_KEY}, so it
 *   stays between attacks as the buildings' damage does.
 */

/** Where the Throne's Krampus's health is kept among the throne yard's `monsters`. */
export const THRONE_KRAMPUS_KEY = `G${THRONE_KRAMPUS.t}`;

/** The Throne's Krampus at full health. */
export const throneKrampusFullHp = (): number =>
  Math.floor(championStat(THRONE_KRAMPUS_KEY, "health", THRONE_KRAMPUS.level));

/** The Throne's Krampus as the defence lists a caged champion. */
export const throneDefender = (hp: number): DefenderChampion => ({
  t: THRONE_KRAMPUS.t,
  l: THRONE_KRAMPUS.level,
  pl: THRONE_KRAMPUS.powerLevel,
  hp: Math.max(0, Math.floor(hp)),
});

export interface ServedWastelandYard {
  /** The yard the attack fights (its `baseid` is the slot's). */
  readonly yard: SaveData;
  /** The Throne's Krampus's health now; null on any other yard. */
  readonly throneKrampusHp: number | null;
}

const withoutKrampus = (monsters: unknown): Record<string, number> => {
  const out: Record<string, number> = {};
  if (!monsters || typeof monsters !== "object" || Array.isArray(monsters)) return out;
  for (const [id, count] of Object.entries(monsters as Record<string, unknown>)) {
    if (id === THRONE_KRAMPUS_KEY) continue;
    const value = Number(count);
    if (Number.isFinite(value)) out[id] = value;
  }
  return out;
};

export const servedWastelandYard = (
  slot: Pick<WastelandSlot, "baseid" | "kind" | "toughness" | "arm"> & { readonly layoutId?: string },
  fresh: SaveData,
  kept: WastelandYardState | undefined
): ServedWastelandYard => {
  const yard = structuredClone(fresh) as SaveData & Record<string, unknown>;
  const designed = slot.layoutId !== undefined && isDesignedLayout(slot.layoutId);
  const buildings = (yard.buildingdata ?? {}) as Record<string, FrostifyBuilding>;
  const resources = { ...((yard.resources ?? {}) as Record<string, number>) };
  for (const key of RESOURCE_KEYS) {
    const left = (Number(resources[key]) || 0) - Math.max(0, Number(kept?.looted?.[key]) || 0);
    resources[key] = Math.max(0, Math.floor(left));
  }
  const keptKrampus = Number(kept?.monsters?.[THRONE_KRAMPUS_KEY]);
  const throneKrampusHp =
    slot.kind === "throne" ? (Number.isFinite(keptKrampus) ? Math.max(0, Math.floor(keptKrampus)) : throneKrampusFullHp()) : null;

  return {
    yard: {
      ...yard,
      baseid: slot.baseid,
      // A placeholder made Frostmaw's still holds only its arm's frost tower (`wastelandArms.ts`);
      // a designed yard already does (`wastelandYardOf`).
      buildingdata: designed ? buildings : armYard(frostifyLayout(buildings, slot.toughness), slot),
      buildinghealthdata: { ...(kept?.health ?? {}) },
      monsters: withoutKrampus(kept?.monsters ?? yard.monsters),
      resources,
      // A tribe's champion list never defends here: the Throne's Krampus is served by the defence.
      champion: [],
    } as SaveData,
    throneKrampusHp,
  };
};

/**
 * The defenders the landing keeps (`landWastelandYard`'s `monsters`): on the
 * throne, the Krampus's health after the fight; elsewhere undefined, the
 * layout's own (a Frostmaw yard has no Monster Bunker: it became a Hush Totem).
 */
export const keptDefenders = (
  throneKrampusHp: number | null,
  fell: readonly { readonly t: number; readonly hp: number }[] | undefined
): Record<string, number> | undefined => {
  if (throneKrampusHp === null) return undefined;
  const after = fell?.find((caged) => caged.t === THRONE_KRAMPUS.t);
  return { [THRONE_KRAMPUS_KEY]: Math.max(0, Math.floor(after ? after.hp : throneKrampusHp)) };
};
