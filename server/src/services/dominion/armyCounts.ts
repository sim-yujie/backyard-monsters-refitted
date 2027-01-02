import type { EntityManager } from "@mikro-orm/postgresql";
import { randomInt } from "node:crypto";

import { logger } from "../../utils/logger.js";
import { TRIBE_NAMES } from "../base/autoAttack/attackPlan.js";
import type { UsageAttack } from "../stats/monsterUsage.js";
import type { DominionBattleResult } from "./battle.js";
import { campKeyAt } from "./repeatPlans.js";
import { isHuman, type Site, type World } from "./world.js";

/**
 * The armies players send in Monster Dominion, for the dashboard's counts
 * (`monsterUsage.ts`). A battle is noted with seats only, as the world holds no
 * account numbers. The rows are written once the world is saved.
 */
export interface ArmyCount extends Omit<UsageAttack, "session" | "arena" | "defenderUserid"> {
  readonly slot: number;
  /** The seat attacked, or null for a camp. */
  readonly target: number | null;
}

const counts = new WeakMap<World, ArmyCount[]>();

/** Note a settled battle. Call it before the yard changes. Bots and practice worlds are not counted. */
export const countArmy = (
  w: World, slot: number, site: Site, outcome: Pick<DominionBattleResult, "flung" | "attackers" | "destroyed">,
  damageAfter: number, repeat: boolean,
): void => {
  if (!w.shared || !isHuman(w, slot)) return;
  const camp = campKeyAt(site);
  const { flung, attackers, destroyed } = outcome;
  const count: ArmyCount = {
    slot, target: site.owner, repeat,
    mode: camp ? "camp" : "player",
    baseType: camp ? "tribe" : site.kind,
    tribe: camp ? (TRIBE_NAMES[camp.wmid]?.toLowerCase() ?? null) : null,
    campLevel: camp?.level ?? null,
    battle: { flung, attackers, destroyed },
    damageBefore: site.damage, damageAfter, now: w.now,
  };
  const list = counts.get(w);
  if (list) list.push(count);
  else counts.set(w, [count]);
};

export const takeArmyCounts = (w: World): ArmyCount[] => {
  const list = counts.get(w) ?? [];
  counts.delete(w);
  return list;
};

/** Call after the world's transaction has committed. A failure is logged and never undoes a battle. */
export const recordArmyCounts = async (
  em: EntityManager, startsAt: number, world: number, aliases: readonly string[], list: readonly ArmyCount[],
): Promise<void> => {
  if (!list.length) return;
  const rows = await em.execute<{ alias: string; userid: number }[]>(
    "SELECT alias, userid FROM bym.dominion_entry WHERE starts_at = ? AND world = ? AND userid IS NOT NULL", [startsAt, world],
  ).catch((error: unknown) => {
    logger.warn("Monster Dominion armies not counted: {error}", { error: String(error) });
    return [];
  });
  const users = new Map(rows.map(({ alias, userid }) => [alias, Number(userid)]));
  // Brings the whole server with it, which a world played in a script loads without.
  const { recordMonsterUsage } = await import("../stats/monsterUsage.js");
  const userOf = (slot: number | null) => (slot === null ? undefined : users.get(aliases[slot] ?? ""));
  for (const { slot, target, ...attack } of list) {
    const attackerid = userOf(slot);
    if (attackerid === undefined) continue;
    await recordMonsterUsage({
      ...attack,
      arena: "dominion",
      defenderUserid: userOf(target) ?? null,
      // Dominion's attacks have no number of their own.
      session: { attackerid, attackid: randomInt(1, 0x7fff_ffff), startedat: attack.now },
    });
  }
};
