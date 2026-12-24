import type { LootExtras } from "@/api/types";
import { RESOURCE_KEYS, type ResourceAmounts } from "@/game/combat/rules";

/**
 * What the server adds to an attack's loot as it lands it (owner, 23 Dec 2026:
 * the battle's counter shows it too, not only the result): the alliance's
 * change, the wild tribes' Goo bonus, a Map Room 2 camp's extra and Tribe
 * Plunder. The percents come with the attack's load (`lootextras`, server
 * `services/base/lootExtras.ts`) and are added in that order, each rounded as
 * the server rounds it. Shown figures only: the battle, the save and the
 * defender's loss stay without them. A player's outpost pays at most `most` of
 * each resource, so the counter stops there too (a player's report, 24 Dec 2026).
 */

const part = (raw: unknown): number => (typeof raw === "number" && Number.isFinite(raw) ? raw : 0);

/** `loot` as the server will credit it, in whole units; `loot` itself without extras. */
export const withLootExtras = (loot: ResourceAmounts, extras: LootExtras | undefined): ResourceAmounts => {
  if (!extras) return loot;
  const [alliance, goo, camp, plunder] = [extras.alliance, extras.goo, extras.camp, extras.plunder].map(part) as [number, number, number, number];
  const most = part(extras.most);
  const out = { r1: 0, r2: 0, r3: 0, r4: 0 };
  for (const key of RESOURCE_KEYS) {
    let amount = Math.floor(loot[key]);
    if (!(amount > 0)) continue;
    if (most > 0) amount = Math.min(amount, most);
    if (alliance) amount = Math.max(0, Math.round((amount * (100 + alliance)) / 100));
    if (goo && key === "r4") amount = Math.floor((amount * (100 + goo)) / 100);
    if (camp) amount = Math.floor((amount * (100 + camp)) / 100);
    if (plunder) amount = Math.floor((amount * (100 + plunder)) / 100);
    out[key] = amount;
  }
  return out;
};
