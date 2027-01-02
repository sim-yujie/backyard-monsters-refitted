import { championEntry, championMaxHealth } from "../../../game-data/championCatalogue.js";
import type { CombatFacts } from "../../../game-rules/autoAttack/needs.js";
import { BOMBS, bucketCost, flingRoomAt } from "../../../game-rules/combat/index.js";
import { championRoomOf } from "../combat/flingRoom.js";

const bombById = new Map(BOMBS.map((bomb) => [bomb.id, bomb]));

/** The game's own numbers for the shared Repeat attack rules (`game-rules/autoAttack/needs.ts`). */
export const PLAN_COMBAT: CombatFacts = {
  bomb: (id) => bombById.get(id),
  maxHealth: (t, level, foodBonus) => {
    const entry = championEntry(t);
    return entry && championMaxHealth(entry, level, foodBonus);
  },
  monsterRoom: (monsters, levels) => bucketCost(monsters, levels),
  championRoom: (t, level) => championRoomOf({ t, l: level }),
  flingRoomAt,
};
