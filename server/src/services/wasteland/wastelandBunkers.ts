import { WASTELAND_BUNKER_RINGS } from "../../game-data/events/wastelandNumbers.js";
import { hash32 } from "../../game-data/events/wastelandYardPools.js";
import { labAbility, maxTrainingLevel } from "../../game-data/monsterCatalogue.js";
import { mulberry32 } from "../../game-rules/combat/rng.js";
import { fillRoom } from "../bots/yardGenerator.js";
import { BUNKER_TYPE, bunkerCapacity } from "../yard/bunker.js";
import { MAX_RANK, topRank } from "../yard/lab.js";

/**
 * The defenders in a Frozen Wasteland yard's Monster Bunkers (owner, 11 Dec
 * 2026: "add monsters to the bunkers appropriate to their rings";
 * `WASTELAND_BUNKER_RINGS`).
 *
 * Every bunker is filled to its capacity at its level with one to three of
 * the ring's monsters (the bot yards' filler, `bots/yardGenerator.ts`
 * `fillRoom`), drawn from a seed of the yard and the bunker, so the same yard
 * holds the same mix on every visit. A Wasteland yard has no owner's academy:
 * the yard is served with the ring's levels and lab ranks as its `academy`
 * ({@link wastelandBunkerAcademy}), which the fight reads for the defenders'
 * levels and ranks (`defenderForcesOf`: `defenderLevels`, `defenderRanks`). A
 * bunker refills each attack; one destroyed stays down with the yard's kept
 * health.
 */

/**
 * The highest Monster Lab rank monster `id` can have at `level` (owner, 11 Dec
 * 2026: "give them the highest lab abilities they can get at those levels"):
 * rank N needs monster level N+1 (`services/yard/lab.ts`), held to
 * {@link MAX_RANK} and to the monster's own top rank; 0 for a monster with no
 * lab ability.
 */
export const bestLabRank = (id: string, level: number): number => {
  const ability = labAbility(id);
  if (!ability) return 0;
  return Math.max(0, Math.min(MAX_RANK, Math.floor(level) - 1, topRank(ability)));
};

/** One bunker defender's entry in a Wasteland yard's `academy`: its level, and its lab rank when it has one. */
export interface WastelandAcademyEntry {
  level: number;
  powerup?: number;
}

/** Ring `ring`'s bunker monsters, their levels and lab ranks ({@link bestLabRank}), as a yard's `academy`. */
export const wastelandBunkerAcademy = (ring: number): Record<string, WastelandAcademyEntry> => {
  const table = WASTELAND_BUNKER_RINGS[Math.max(0, Math.min(WASTELAND_BUNKER_RINGS.length - 1, Math.floor(ring) || 0))]!;
  const academy: Record<string, WastelandAcademyEntry> = {};
  for (const id of table.monsters) {
    const top = maxTrainingLevel(id);
    const level = table.level === "top" ? top : Math.max(1, Math.min(top, table.level));
    const powerup = bestLabRank(id, level);
    academy[id] = { level, ...(powerup > 0 && { powerup }) };
  }
  return academy;
};

/** A building's bunker contents and level, as the layout spells them. */
interface BunkerBuilding {
  readonly t?: unknown;
  readonly l?: unknown;
  readonly id?: unknown;
  readonly m?: unknown;
}

/**
 * `buildings` with every Monster Bunker filled for ring `ring` (`m`, monster
 * id to count). `yardKey` names the yard (the same key, the same mix). Pure.
 */
export const fillWastelandBunkers = <T extends BunkerBuilding>(
  buildings: Readonly<Record<string, T>>,
  ring: number,
  yardKey: string,
): Record<string, T> => {
  const academy = wastelandBunkerAcademy(ring);
  const pool = Object.keys(academy);
  const out: Record<string, T> = {};
  for (const [key, building] of Object.entries(buildings)) {
    if (Math.floor(Number(building.t)) !== BUNKER_TYPE) {
      out[key] = building;
      continue;
    }
    const level = Math.max(1, Math.floor(Number(building.l ?? 1)) || 1);
    const rng = mulberry32(hash32(`${yardKey}:bunker:${String(building.id ?? key)}`));
    out[key] = { ...building, m: fillRoom(rng, bunkerCapacity(level), { min: 1, max: 1 }, pool, academy) };
  }
  return out;
};
