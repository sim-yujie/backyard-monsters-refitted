import { isEventYardId } from "../../game-data/tribes/events/index.js";
import { MR1_TRIBE_IDS } from "../../game-data/tribes/v1/index.js";
import { BaseType } from "../../enums/Base.js";
import { MAX_LOOT_PER_RESOURCE } from "../../controllers/base/save/handlers/defenderLootHandler.js";
import { LOW_LEVEL_LOOT_CEILING, lowLevelLootBonus } from "../../game-rules/combat/index.js";
import { plunderPercent } from "../events/weekendBoosts.js";
import { CAMP_LOOT_BONUS_PERCENT, isMR2Camp } from "./campLootBonus.js";
import { tribeGooBonusPercent } from "./tribeGooBonus.js";

/**
 * What a landing adds to an attack's loot, in percent, in the order it adds
 * them. Served with the attack's load (`lootextras`) so the battle's counter
 * shows what the attacker will get (owner, 23 Dec 2026). For showing only:
 * the landings (`baseSave.ts`, `finaliseAttack.ts`, `scaledMR1Tribes.ts`)
 * work out their own. A part that is 0 is left out.
 */
export interface LootExtras {
  /** The attacker's alliance loot and the defender's raiders-carry, together; can be below 0. */
  readonly alliance?: number;
  /** The wild-tribe Goo bonus, on Goo alone. */
  readonly goo?: number;
  /** A Map Room 2 camp's extra. */
  readonly camp?: number;
  /** Tribe Plunder's, on a weekend. */
  readonly plunder?: number;
  /** The most of one resource a player's outpost pays, before the percents (`heldToOwnersBank`). An amount. */
  readonly most?: number;
}

/**
 * The extras of an attack on `baseid`, or undefined when there are none.
 *
 * A Map Room 1 tribe counts no alliance; a Brukkarg event yard counts nothing.
 *
 * @param alliancePercent - `attackLootPercent` of the two sides; asked only when it counts.
 */
export const lootExtrasOf = async (
  target: { readonly baseid: string; readonly type?: string | null },
  attackerMapVersion: number | undefined,
  now: number,
  alliancePercent: () => Promise<number>,
  attackerLevel?: number
): Promise<LootExtras | undefined> => {
  if (isEventYardId(target.baseid)) return undefined;
  const mr1Tribe = MR1_TRIBE_IDS.has(target.baseid);
  const tribe = mr1Tribe || target.type === BaseType.TRIBE;
  const all = {
    alliance: mr1Tribe ? 0 : await alliancePercent(),
    goo: tribe ? tribeGooBonusPercent(now) : 0,
    camp: !mr1Tribe && isMR2Camp(target.type ?? undefined, attackerMapVersion) ? CAMP_LOOT_BONUS_PERCENT : 0,
    plunder: plunderPercent(tribe, now),
    most:
      target.type === BaseType.OUTPOST
        ? Math.floor(MAX_LOOT_PER_RESOURCE * lowLevelLootBonus(attackerLevel ?? LOW_LEVEL_LOOT_CEILING))
        : 0,
  };
  const some = Object.entries(all).filter(([, value]) => value !== 0);
  return some.length > 0 ? Object.fromEntries(some) : undefined;
};
