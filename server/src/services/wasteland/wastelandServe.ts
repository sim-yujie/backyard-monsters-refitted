import { armYard } from "../../game-data/events/wastelandArms.js";
import type { WastelandSlot } from "../../game-data/events/wastelandMap.js";
import { WASTELAND_KRAMPUS_CRYSTALS, WASTELAND_KRAMPUS_LEVELS } from "../../game-data/events/wastelandNumbers.js";
import {
  RESOURCE_KEYS,
  THRONE_KRAMPUS,
  championStat,
  frostifyLayout,
  isTrap,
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
 * - in every yard, Krampus in its Champion Cage (owner, 11 Dec 2026: "Krampus
 *   in a normal Champion Cage on EVERY ring"), at his ring's level
 *   (`WASTELAND_KRAMPUS_LEVELS`: Drift 2, Gate 3, Hollow 4, Keep 5); on
 *   the Ice Throne the boss (level 6, 3 crystals,
 *   `THRONE_KRAMPUS`). He defends from the yard's cage, or from the Town
 *   Hall (the Throne) when a yard has none (the engine's Frostmaw rule), with
 *   the health the last attack on that yard left him. That health is kept
 *   with the yard's own defenders under {@link KRAMPUS_KEY}, so each yard's
 *   Krampus keeps his own damage between attacks, as its buildings do.
 */

/** Where a yard's Krampus's health is kept among its `monsters`. */
export const KRAMPUS_KEY = `G${THRONE_KRAMPUS.t}`;
/** The same key, by its first name (the Ice Throne's was the only Krampus). */
export const THRONE_KRAMPUS_KEY = KRAMPUS_KEY;

/** The Krampus caged in a yard of `ring`: champion type, level and crystals. */
export interface WastelandKrampus {
  readonly t: number;
  readonly level: number;
  readonly powerLevel: number;
}

/** The Krampus of a yard of `ring` (0-4): {@link WASTELAND_KRAMPUS_LEVELS}; the throne's is `THRONE_KRAMPUS`. */
export const wastelandKrampus = (ring: number): WastelandKrampus =>
  ring >= WASTELAND_KRAMPUS_LEVELS.length - 1
    ? { t: THRONE_KRAMPUS.t, level: THRONE_KRAMPUS.level, powerLevel: THRONE_KRAMPUS.powerLevel }
    : {
        t: THRONE_KRAMPUS.t,
        level: WASTELAND_KRAMPUS_LEVELS[Math.max(0, Math.floor(ring))] ?? 1,
        powerLevel: WASTELAND_KRAMPUS_CRYSTALS[Math.max(0, Math.floor(ring))] ?? 0,
      };

/** A yard of `ring`'s Krampus at full health. */
export const krampusFullHp = (ring: number): number =>
  Math.floor(championStat(KRAMPUS_KEY, "health", wastelandKrampus(ring).level));

/** The Throne's Krampus at full health. */
export const throneKrampusFullHp = (): number => krampusFullHp(WASTELAND_KRAMPUS_LEVELS.length - 1);

/** A yard of `ring`'s Krampus as the defence lists a caged champion. */
export const krampusDefender = (ring: number, hp: number): DefenderChampion => {
  const krampus = wastelandKrampus(ring);
  return { t: krampus.t, l: krampus.level, pl: krampus.powerLevel, hp: Math.max(0, Math.floor(hp)) };
};

/** The Throne's Krampus as the defence lists a caged champion. */
export const throneDefender = (hp: number): DefenderChampion => krampusDefender(WASTELAND_KRAMPUS_LEVELS.length - 1, hp);

export interface ServedWastelandYard {
  /** The yard the attack fights (its `baseid` is the slot's). */
  readonly yard: SaveData;
  /** The yard's Krampus: who he is and his health now. */
  readonly krampus: DefenderChampion;
  /** His health now (the same as `krampus.hp`). */
  readonly krampusHp: number;
}

const withoutKrampus = (monsters: unknown): Record<string, number> => {
  const out: Record<string, number> = {};
  if (!monsters || typeof monsters !== "object" || Array.isArray(monsters)) return out;
  for (const [id, count] of Object.entries(monsters as Record<string, unknown>)) {
    if (id === KRAMPUS_KEY) continue;
    const value = Number(count);
    if (Number.isFinite(value)) out[id] = value;
  }
  return out;
};

export const servedWastelandYard = (
  slot: Pick<WastelandSlot, "baseid" | "kind" | "toughness" | "arm" | "ring"> & { readonly layoutId?: string },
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
  // Kept only when the yard's state has him (a number): a yard never fought, or fought before
  // every yard had a Krampus, starts him at full health.
  const keptRaw = kept?.monsters?.[KRAMPUS_KEY];
  const keptKrampus = typeof keptRaw === "number" ? keptRaw : Number.NaN;
  const krampusHp = Number.isFinite(keptKrampus) ? Math.max(0, Math.floor(keptKrampus)) : krampusFullHp(slot.ring);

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
      // A tribe's champion list never defends here: the yard's Krampus is served by the defence.
      champion: [],
    } as SaveData,
    krampus: krampusDefender(slot.ring, krampusHp),
    krampusHp,
  };
};

/**
 * The defenders the landing keeps (`landWastelandYard`'s `monsters`): the
 * yard's Krampus's health after the fight (a Frostmaw yard has no Monster
 * Bunker: it became a Hush Totem). Undefined only for an attack started
 * before every yard had a Krampus (its facts say null).
 */
export const keptDefenders = (
  krampusHp: number | null,
  fell: readonly { readonly t: number; readonly hp: number }[] | undefined
): Record<string, number> | undefined => {
  if (krampusHp === null) return undefined;
  const after = fell?.find((caged) => caged.t === THRONE_KRAMPUS.t);
  return { [KRAMPUS_KEY]: Math.max(0, Math.floor(after ? after.hp : krampusHp)) };
};

/**
 * A served yard (the attack's, `wastelandWireYard`) made fit to LOOK at only
 * (the View, owner 12 Dec 2026), pure:
 *
 * - **Bunker contents stay hidden**, as on any yard looked at: every
 *   building's garrison (`m`, a Monster Bunker's) is left out, and with it the
 *   yard's `academy` (the ring's bunker monsters, their levels and ranks:
 *   `wastelandBunkerAcademy`). The bunkers themselves stay, standing or down.
 * - **Traps** are left out with their health, as a player's yard looked at
 *   sends none (`viewMask.ts`); the attack shows none on screen either
 *   until one fires (`trapReveal.ts`).
 * - **Its Krampus** waits in his cage, as a player's champion does on a
 *   yard looked at (`champion`, the client's caged champion), at the level
 *   and crystals he defends with; a Krampus the last attack killed is gone.
 *
 * Everything else is the attack's yard as it is.
 */
export const wastelandLookOnly = <
  T extends { buildingdata?: unknown; buildinghealthdata?: unknown; academy?: unknown; champion?: unknown },
>(
  base: T,
  krampus: DefenderChampion
): T => {
  const buildings: Record<string, unknown> = {};
  const traps = new Set<string>();
  for (const [key, building] of Object.entries((base.buildingdata ?? {}) as Record<string, unknown>)) {
    if (!building || typeof building !== "object") continue;
    const { m: _garrison, ...rest } = building as Record<string, unknown>;
    if (isTrap(Number(rest.t))) {
      traps.add(String(rest.id ?? key));
      continue;
    }
    buildings[key] = rest;
  }
  const health: Record<string, unknown> = {};
  for (const [id, hp] of Object.entries((base.buildinghealthdata ?? {}) as Record<string, unknown>)) {
    if (!traps.has(id)) health[id] = hp;
  }
  return {
    ...base,
    buildingdata: buildings,
    buildinghealthdata: health,
    academy: {},
    champion: krampus.hp > 0 ? [{ t: krampus.t, l: krampus.l, pl: krampus.pl ?? 0, status: 0 }] : [],
  };
};
