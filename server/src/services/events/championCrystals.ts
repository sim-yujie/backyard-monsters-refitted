import { championEntry } from "../../game-data/championCatalogue.js";
import { Reward } from "../../enums/Rewards.js";
import {
  MAX_CHAMPION_ABILITIES,
  championByType,
  powerForAbilities,
} from "../../game-rules/combat/index.js";
import type { ChampionData } from "../../schemas/ChampionSchema.js";
import type { JsonObject } from "../../types/JsonObject.js";
import { yardRefusedErr } from "../yard/yardErrors.js";
import {
  CHAMPION_CAGE_TYPE,
  CHAMPION_CHAMBER_TYPE,
  CHAMPION_STATUS,
  buildingOfType,
  levelOf,
  readChampions,
  statusOf,
} from "../yard/champion.js";
import type { BuildingDataMap } from "../../types/BuildingData.js";

/** Korath's type, written here so this module never waits on `champion.ts` loading. */
const KORATH_TYPE = 4;
/** A player's own Krampus's type (G7, the Ice Throne's prize; `wastelandNumbers.ts` `OWNED_KRAMPUS_TYPE`). */
const OWNED_KRAMPUS_TYPE = 7;

/**
 * Monster Madness crystals (owner's grilling, 27 Nov 2026).
 *
 * A clear of a Monster Madness run pays a crystal (`grant.ts`, kind
 * `crystal`). The player spends one on Gorgo, Drull, Fomor, Korath or his
 * own Krampus (not Krallen) to unlock that champion's next ability, 1 then 2
 * then 3: 15 crystals unlock everything. Krampus joined on 20 Dec 2026
 * (owner, patch 12.4: "Krampus should get his 3 abilities from crystals, same
 * as the others"): Frostbite, Ice Shards, Blizzard Stomp, which he had by
 * his level before. Crystals are kept until spent, and may be
 * spent on a champion the player does not have yet: the ability waits for
 * him, as a Korath power always did.
 *
 * Kept in the main yard's `rewards`:
 * - `Reward.MM_CRYSTALS` `{ value: n }`, the crystals not yet spent;
 * - `Reward.CHAMPION_ABILITIES` `{ value: { "1": n, "2": n, "3": n, "4": n, "7": n } }`,
 *   Gorgo's, Drull's, Fomor's, Korath's and Krampus's unlocked counts.
 *   Korath's abilities are his three Flash powers.
 *
 * Crystals (event gems) are the ONLY way to unlock an ability (owner, 1 Dec
 * 2026: "Abilities can only be unlocked via the gems (through events)").
 * `Reward.KORATH_POWER`, Monster Madness's old Korath prize, is kept in any
 * save that holds it but read by nothing here: it unlocks nothing.
 *
 * Every champion of that type in the `champion` list (frozen ones too) is
 * lifted to the power level that holds its count (`powerForAbilities`: 1 + n
 * for Gorgo, Drull and Fomor, who hatch at 1; n for Korath and Krampus, who
 * hatch at 0, so the 0 every Krampus was granted with means none); one raised
 * later hatches with it (`planChampionRaise`). The fight rules read nothing
 * else (`game-rules/combat/championAbilities.ts`).
 *
 * Pure: every function hands back fresh `rewards` and, when a champion
 * changed, a fresh list.
 */

/** The champions a crystal can be spent on: Gorgo, Drull, Fomor, Korath and a player's own Krampus. */
export const CRYSTAL_CHAMPION_TYPES: readonly number[] = [1, 2, 3, KORATH_TYPE, OWNED_KRAMPUS_TYPE];

/** The most crystals a player can hold: every ability of every champion. */
export const MAX_CRYSTALS = CRYSTAL_CHAMPION_TYPES.length * MAX_CHAMPION_ABILITIES;

const rewardValue = (rewards: unknown, key: string): unknown => {
  const held = rewards && typeof rewards === "object" ? (rewards as Record<string, unknown>)[key] : null;
  return held && typeof held === "object" ? (held as Record<string, unknown>).value : undefined;
};

const wholeIn = (raw: unknown, top: number): number => {
  const value = Math.floor(Number(raw));
  return Number.isFinite(value) ? Math.min(Math.max(value, 0), top) : 0;
};

/** The crystals a yard's `rewards` hold, not yet spent. */
export const crystalsOf = (rewards: unknown): number => wholeIn(rewardValue(rewards, Reward.MM_CRYSTALS), 999);

/** How many abilities champion type `t` has unlocked, 0 to 3; 0 for Krallen or an unknown type. */
export const abilitiesOf = (rewards: unknown, t: number): number => {
  if (!CRYSTAL_CHAMPION_TYPES.includes(t)) return 0;
  const counts = rewardValue(rewards, Reward.CHAMPION_ABILITIES);
  const raw = counts && typeof counts === "object" ? (counts as Record<string, unknown>)[String(t)] : 0;
  return wholeIn(raw, MAX_CHAMPION_ABILITIES);
};

/** Every crystal champion's unlocked count, by type, for the page. */
export const abilityCountsOf = (rewards: unknown): Record<string, number> =>
  Object.fromEntries(CRYSTAL_CHAMPION_TYPES.map((t) => [String(t), abilitiesOf(rewards, t)]));

/**
 * The power level a champion of type `t` hatches or is lifted to: the
 * catalogue's `base` plus its crystal-unlocked abilities (Korath's base is 0).
 */
export const powerLevelFor = (rewards: unknown, t: number, base: number): number => {
  const id = championByType(t);
  if (!id || !CRYSTAL_CHAMPION_TYPES.includes(t)) return base;
  return Math.max(base, powerForAbilities(id, abilitiesOf(rewards, t)));
};

const baseRewards = (rewards: unknown): JsonObject =>
  rewards && typeof rewards === "object" ? { ...(rewards as JsonObject) } : {};

/** `count` crystals more in `rewards`. */
export const grantCrystals = (rewards: unknown, count: number): { rewards: JsonObject; held: number } => {
  const held = crystalsOf(rewards) + Math.max(0, Math.floor(count) || 0);
  return {
    rewards: { ...baseRewards(rewards), [Reward.MM_CRYSTALS]: { id: Reward.MM_CRYSTALS, value: held } },
    held,
  };
};

/**
 * Whether the yard can spend crystals: it has a Champion Cage or a Champion
 * Chamber (the Monsters screen's Champion tab opens for either).
 */
export const hasChampionBuilding = (save: { buildingdata?: BuildingDataMap | null }): boolean =>
  buildingOfType(save, CHAMPION_CAGE_TYPE) !== null || buildingOfType(save, CHAMPION_CHAMBER_TYPE) !== null;

/**
 * Whether the player owns champion type `t`, for crystals (owner, 29 Nov
 * 2026: a crystal goes only on a champion the player owns): one in the cage
 * or frozen in the Chamber. A juiced one is not owned (the page's
 * `ownsChampion` in `web/src/game/events/crystals.ts` is the same rule); its
 * abilities still wait for him in `rewards` and come back when he is raised.
 */
export const ownedChampion = (champions: unknown, t: number): ChampionData | null =>
  readChampions(champions).find((one) => {
    if (Math.trunc(Number(one.t)) !== t) return false;
    const status = statusOf(one);
    return status === CHAMPION_STATUS.ACTIVE || status === CHAMPION_STATUS.FROZEN;
  }) ?? null;

/** Whether the player owns champion type `t` ({@link ownedChampion}). */
export const ownsChampion = (champions: unknown, t: number): boolean => ownedChampion(champions, t) !== null;

/**
 * The champion level each ability needs before a crystal can unlock it,
 * ability 1, 2, 3, for Gorgo, Drull, Fomor, Korath and Krampus alike (owner,
 * 29 Nov 2026: "tier 1 abilities min L3, tier 2 at L4, tier 3 at L5"; for
 * Krampus too, 20 Dec 2026). The page's
 * `ABILITY_LEVELS` (`web/src/game/events/crystals.ts`) is the same table.
 * Only the spend checks it: the fights gate Korath's Breath of Fire and
 * Fists of Doom by his level as Flash did (4+, 5+), and nothing else.
 */
export const ABILITY_LEVELS: readonly number[] = [3, 4, 5];

export interface CrystalSpend {
  rewards: JsonObject;
  /** The new list, only when a champion in it changed. */
  champions?: ChampionData[];
  /** The champion type spent on, and its unlocked count now (1-3). */
  type: number;
  abilities: number;
  /** Crystals left. */
  crystals: number;
  /** Whether the player owns that champion: always, since only an owned one can take a crystal. */
  hasChampion: boolean;
}

/**
 * Spends one crystal on champion type `t`: its next ability.
 *
 * Refusals: `409 notCrystalChampion` (Krallen or an unknown type),
 * `409 noCage` (the yard has neither a Champion Cage nor a Champion
 * Chamber: owner, 29 Nov 2026, the crystals wait in the bank until one is
 * built), `409 notOwned` (no such champion in the cage or frozen:
 * {@link ownsChampion}), `409 noCrystal`, `409 allAbilities` (it has all
 * three), `409 needsLevel` (below the next ability's {@link ABILITY_LEVELS}).
 */
export const spendCrystal = (
  save: { rewards?: unknown; champion?: unknown; buildingdata?: BuildingDataMap | null },
  t: number,
): CrystalSpend => {
  if (!CRYSTAL_CHAMPION_TYPES.includes(t)) {
    throw yardRefusedErr("notCrystalChampion", "Crystals unlock Gorgo, Drull, Fomor, Korath and Krampus only.", { type: t });
  }
  if (!hasChampionBuilding(save)) {
    throw yardRefusedErr("noCage", "Build a Champion Cage to spend crystals.");
  }
  if (!ownsChampion(save.champion, t)) {
    throw yardRefusedErr("notOwned", "Crystals unlock abilities for champions you own.", { type: t });
  }
  const crystals = crystalsOf(save.rewards);
  if (crystals < 1) throw yardRefusedErr("noCrystal", "You have no crystal to spend.");
  const before = abilitiesOf(save.rewards, t);
  if (before >= MAX_CHAMPION_ABILITIES) {
    throw yardRefusedErr("allAbilities", "That champion has all three abilities already.", { type: t });
  }
  // The next ability waits for his level ({@link ABILITY_LEVELS}).
  const entry = championEntry(t);
  const owned = ownedChampion(save.champion, t);
  const need = ABILITY_LEVELS[before] ?? ABILITY_LEVELS[ABILITY_LEVELS.length - 1]!;
  if (entry && owned && levelOf(owned, entry) < need) {
    throw yardRefusedErr("needsLevel", `${entry.name} needs level ${need} for this ability.`, { type: t, need });
  }
  const abilities = before + 1;
  let rewards: JsonObject = {
    ...baseRewards(save.rewards),
    [Reward.MM_CRYSTALS]: { id: Reward.MM_CRYSTALS, value: crystals - 1 },
  };

  const counts = abilityCountsOf(save.rewards);
  counts[String(t)] = abilities;
  rewards = { ...rewards, [Reward.CHAMPION_ABILITIES]: { id: Reward.CHAMPION_ABILITIES, value: counts } };

  const id = championByType(t)!;
  const power = powerForAbilities(id, abilities);
  const list = readChampions(save.champion);
  let changed = false;
  let hasChampion = false;
  for (const [index, one] of list.entries()) {
    if (Math.trunc(Number(one.t)) !== t) continue;
    hasChampion = true;
    if ((Number(one.pl) || 0) >= power) continue;
    list[index] = { ...one, pl: power };
    changed = true;
  }
  return { rewards, ...(changed && { champions: list }), type: t, abilities, crystals: crystals - 1, hasChampion };
};
