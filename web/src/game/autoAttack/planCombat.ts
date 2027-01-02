import { BOMBS, bucketCost, championByType, championStat, flingRoomAt } from "@/game/combat/rules";
import { championEntry, championMaxHealth } from "@/game/yard/championCatalogue";
import type { CombatFacts } from "./rules/needs";

const bombById = new Map(BOMBS.map((bomb) => [bomb.id, bomb]));

/** The game's own numbers for the shared Repeat attack rules; the server's are `planCombat.ts` there. */
export const PLAN_COMBAT: CombatFacts = {
  bomb: (id) => bombById.get(id),
  maxHealth: (t, level, foodBonus) => {
    const entry = championEntry(t);
    return entry && championMaxHealth(entry, level, foodBonus);
  },
  monsterRoom: (monsters, levels) => bucketCost(monsters, levels),
  championRoom: (t, level) => {
    const id = championByType(t);
    return id ? championStat(id, "bucket", level) : 0;
  },
  flingRoomAt,
};
