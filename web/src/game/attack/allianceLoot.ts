import { RESOURCE_KEYS, type ResourceAmounts } from "@/game/combat/rules";

/**
 * The alliance change to what an attack brings home (owner, 23 Dec 2026: the
 * battle's counter shows it too, not only the result). The server sends the
 * percent with the attack's load (`lootpercent`: the attacker's alliance loot
 * bonus and the defender's raiders-carry) and adds it as it lands the loot
 * (`allianceBonuses.ts` `mapByPercent`). Shown figures only: the battle, the
 * save and the defender's loss stay without it.
 */

/** The load's `lootpercent`; 0 when absent or not a number. */
export const servedLootPercent = (raw: unknown): number => (typeof raw === "number" && Number.isFinite(raw) ? raw : 0);

/** `loot` as the server will credit it: whole units, then changed by `percent`%, rounded as the server does. */
export const withAllianceLoot = (loot: ResourceAmounts, percent: number): ResourceAmounts => {
  if (!percent) return loot;
  const out = { r1: 0, r2: 0, r3: 0, r4: 0 };
  for (const key of RESOURCE_KEYS) {
    const amount = Math.floor(loot[key]);
    out[key] = amount > 0 ? Math.max(0, Math.round((amount * (100 + percent)) / 100)) : 0;
  }
  return out;
};
