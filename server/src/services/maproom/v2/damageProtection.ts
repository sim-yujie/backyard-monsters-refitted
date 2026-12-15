import type { EntityManager } from "@mikro-orm/core";

import { BaseMode, BaseType } from "../../../enums/Base.js";
import { Save } from "../../../database/models/save.model.js";
import { postgres } from "../../../server.js";
import { getCurrentDateTime } from "../../../utils/getCurrentDateTime.js";
import { PROTECTION_ITEMS } from "../../../game-data/store/storeItems.js";
import {
  earnsTakeoverGrant,
  grantProtectedUntil,
  newTakeoverGrant,
  type TakeoverGrant,
} from "./takeoverGrant.js";
import { startTakeoverGrant } from "./takeoverGrantStore.js";

/**
 * Handles the damage protection for the user's base.
 * Wiki: https://backyardmonsters.fandom.com/wiki/Damage_Protection
 *
 * @param {Save} save - The save data object.
 * @param {BaseMode} [mode] - The mode of the base (optional).
 * @param {EntityManager} [em] - Where the change is persisted: the request's by
 *   default, a transaction's when the save was read in one.
 * @param {number} [attackDamage] - The damage the attack that just ended did,
 *   in points (its damage after less before). An outpost's 8 hours count this,
 *   not the outpost's total: an outpost never repaired stays at its old damage,
 *   and every scratch on it would shield it again (owner, 15 Dec 2026, desk
 *   card pvp-war1). Left out, the total stands in.
 */
export const damageProtection = async (
  save: Save,
  mode?: BaseMode,
  em: EntityManager = postgres.em,
  attackDamage?: number
) => {
  let { type, damage, attacks } = save;

  let protection = save.protected;
  const currentTime = getCurrentDateTime();

  const thirtySixHours = 36 * 60 * 60;
  const eightHours = 8 * 60 * 60;
  const oneHour = 3600;

  const thirtySixHoursAgo = currentTime - thirtySixHours;
  const eightHoursAgo = currentTime - eightHours;
  const oneHourAgo = currentTime - oneHour;

  let persist = false;

  const setProtection = (duration: number) => {
    protection = currentTime + duration;
    persist = true;
  };

  if (mode === BaseMode.ATTACK || mode === BaseMode.IATTACK || mode === BaseMode.WMATTACK || mode === BaseMode.IWMATTACK) {
    protection = 0;
    persist = true;
    // Attacking ends bought protection outright ("Removed if you attack
    // anyone", `storeItems.ts`), so its store entry goes with it; left in
    // place, its old end would still announce "Protection ended" (#200).
    save.storedata = withoutProtectionItems(save.storedata);
  } else {
    switch (type) {
      case BaseType.MAIN:
        // Filter attacks after the 1-hour protection period
        const attacksInLastHour = attacks.filter(
          (attack) => attack.starttime > oneHourAgo
        );

        // Filter attacks after the 36-hour protection period
        const attacksInLast36Hours = attacks.filter(
          (attack) => attack.starttime > thirtySixHoursAgo
        );

        const isProtected = protection > 0 && protection > currentTime;

        if (!isProtected) {
          // Clear expired protection timestamp
          if (protection > 0 && protection <= currentTime) {
            protection = 0;
            persist = true;
          }

          // 4 attacks in 1 hour = 1 HOUR
          if (attacksInLastHour.length >= 4) setProtection(oneHour);

          // 50% and 75% or more damage = 36 HOURS
          if (damage >= 50 && attacksInLast36Hours.length !== 0) {
            setProtection(thirtySixHours);
          }
        }
        break;

      case BaseType.OUTPOST:
        // If there are new attacks after the 8-hour protection period
        // has ended, apply protection again.
        const attacksInLast8Hours = attacks.filter(
          (attack) => attack.starttime > eightHoursAgo
        );

        const isOutpostProtected = protection > 0 && protection > currentTime;

        if (!isOutpostProtected) {
          // Clear expired protection timestamp
          if (protection > 0 && protection <= currentTime) {
            protection = 0;
            persist = true;
          }

          // 25% or more damage done by this attack = 8 HOURS
          const dealt = attackDamage ?? damage;
          if (dealt >= 25 && attacksInLast8Hours.length !== 0) {
            setProtection(eightHours);
          }
        }
        break;

      case BaseType.INFERNO:
        // Filter attacks after the 1-hour protection period
        const infernoAttacksInLastHour = attacks.filter(
          (attack) => attack.starttime > oneHourAgo
        );
        
        // Filter attacks after the 36-hour protection period
        const infernoAttacksInLast36Hours = attacks.filter(
          (attack) => attack.starttime > thirtySixHoursAgo
        );

        const isInfernoProtected = protection > 0 && protection > currentTime;

        if (!isInfernoProtected) {
          // Clear expired protection timestamp
          if (protection > 0 && protection <= currentTime) {
            protection = 0;
            persist = true;
          }

          // 4 attacks in 1 hour = 1 HOUR
          if (infernoAttacksInLastHour.length >= 4) setProtection(oneHour);

          // 50% or more damage = 36 HOURS
          if (damage >= 50 && infernoAttacksInLast36Hours.length !== 0) {
            setProtection(thirtySixHours);
          }
        }
        break;
      default:
        throw new Error(`Unknown base type for damage protection: ${type}`);
    }
  }

  if (persist) {
    save.protected = protection;
    em.persist(save);
  }

  return persist;
};

/** A `storedata` with no bought protection in it; the same object when it had none. */
const withoutProtectionItems = (storedata: Save["storedata"]): Save["storedata"] => {
  if (!storedata || !PROTECTION_ITEMS.some((item) => Object.hasOwn(storedata, item))) return storedata;
  const kept = { ...storedata };
  for (const item of PROTECTION_ITEMS) delete kept[item];
  return kept;
};

/**
 * The defender's protection when an attack on it ends (issue #182).
 *
 * A player outpost left at 90% or more earns its attacker a single chance to
 * take it over (`takeoverGrant.ts`): the grant is recorded, and the outpost's
 * protection is set to run from the grant's end, which keeps everyone else off
 * it meanwhile and needs no one to apply it later. Anything else gets the
 * usual {@link damageProtection}.
 *
 * @param {Save} defender - The defender as the attack left it.
 * @param {number} attackerid - The attacker's userid.
 * @param {number} damageBefore - The defender's damage before this attack: an
 *   outpost's 8 hours count only what this attack added.
 * @returns {Promise<TakeoverGrant | null>} The grant made, if any.
 */
export const protectAfterAttack = async (
  defender: Save,
  attackerid: number,
  damageBefore: number
): Promise<TakeoverGrant | null> => {
  if (!earnsTakeoverGrant(defender)) {
    const added = Math.max(0, (Number(defender.damage) || 0) - (Number(damageBefore) || 0));
    await damageProtection(defender, undefined, postgres.em, added);
    return null;
  }

  const grant = newTakeoverGrant(attackerid, defender, getCurrentDateTime());

  defender.protected = grantProtectedUntil(grant);
  postgres.em.persist(defender);
  await startTakeoverGrant(grant);

  return grant;
};
