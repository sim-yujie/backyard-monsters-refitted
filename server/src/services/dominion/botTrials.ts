import { CHAMPION_STATUS, entryOf, maxHealthOf } from "../yard/champion.js";
import { planLog, type AttackPlan } from "../base/autoAttack/attackPlan.js";
import { withCampLootBonus } from "../base/campLootBonus.js";
import { TAKEOVER_DAMAGE } from "../maproom/v2/takeoverRules.js";
import { LISTED_MONSTERS } from "../../game-data/monsterCatalogue.js";
import { dominionEndsAt } from "./rules.js";
import { DOMINION_BATTLE_TICK_LIMIT, dominionDefenderForces, liveFlingLog, replayDominionLive } from "./battle.js";
import { aimPlan } from "./botAim.js";
import { practiceTarget, type BotTarget } from "./botTargets.js";
import { landLoot } from "./landedLoot.js";
import type { LiveFlingEvent, Stock } from "./practiceTypes.js";
import { dominionRoster } from "./yard.js";

/**
 * What an attack does in Monster Dominion's own battle, with Dominion's
 * monster levels, champions and Flinger. Fought a few times on different
 * ground, as no two battles go the same.
 */
export interface TrialResult {
  /** Mean damage, 0 to 100. */
  readonly damage: number;
  /** Share of the battles that left the yard open to take over. */
  readonly win: number;
  /** Mean loot, with the camp bonus. The stock of a player's yard was never the limit. */
  readonly loot: Stock;
  /** Share of its health each champion lost, by type. */
  readonly champions: Readonly<Record<number, number>>;
}

/** Middling ground, and a height only one camp in seven is above. */
const HEIGHTS = [131, 155];
const ALL_MONSTERS = Object.fromEntries(LISTED_MONSTERS.map(({ id }) => [id, 1e5]));
const PURSE = { r1: 1e9, r2: 1e9, r3: 1e9, r4: 1e9 };
const CATAPULT_LEVEL = 4;

const freshChampions = () => dominionRoster(1, dominionEndsAt(0)).champion.map((row) => ({ ...row, status: CHAMPION_STATUS.ACTIVE }));

/** Null when the attack can't be made in Dominion: too big a fling, a monster nobody can hatch, or a camp drop on a building. */
export const tryAttack = async (target: BotTarget, plan: AttackPlan, seed: number): Promise<TrialResult | null> => {
  const yard = practiceTarget(target);
  if (!yard) return null;
  const champions = freshChampions();
  // The camp is the one it was played on. Anything else is aimed as a bot will aim it.
  const { events } = planLog(yard.kind === "wild" ? plan : aimPlan(plan, yard.buildingdata, {}, yard.kind), seed, champions);
  const end = events.at(-1);
  if (!end) return null;
  const total = { damage: 0, wins: 0, loot: { r1: 0, r2: 0, r3: 0, r4: 0 }, champions: {} as Record<number, number> };
  for (const [index, height] of HEIGHTS.entries()) {
    const defender = { ...yard, height, ...(yard.kind === "main" && { champion: dominionRoster(1, dominionEndsAt(0)).champion }) };
    const catapult = { catapultLevel: CATAPULT_LEVEL, resources: PURSE };
    let outcome;
    try {
      const log = liveFlingLog((seed + index * 7919) >>> 0, events as readonly LiveFlingEvent[],
        end.kind === "retreat" ? end.t : DOMINION_BATTLE_TICK_LIMIT, ALL_MONSTERS, champions, catapult);
      outcome = await replayDominionLive(defender, champions, catapult, log, DOMINION_BATTLE_TICK_LIMIT, true, dominionDefenderForces(defender));
    } catch (error) {
      if (error instanceof RangeError) return null;
      throw error;
    }
    if (outcome.refusedDrops.length || !outcome.replay.events.some(({ kind }) => kind === "fling")) return null;
    const damage = outcome.damage ?? 0;
    const camp = yard.kind === "wild";
    const loot = withCampLootBonus(landLoot(yard.kind, yard.resources as Stock, outcome, yard.buildingdata as never).paid, camp);
    total.damage += damage / HEIGHTS.length;
    total.wins += Number(damage >= TAKEOVER_DAMAGE) / HEIGHTS.length;
    for (const key of ["r1", "r2", "r3", "r4"] as const) total.loot[key] += Math.round(loot[key] / HEIGHTS.length);
    for (const event of events) {
      if (event.kind !== "fling" || !event.champion) continue;
      const { t } = event.champion;
      const before = champions.find((row) => row.t === t);
      const after = outcome.attackerChampions.find((row) => row.t === t);
      const entry = before && entryOf(before);
      if (!before || !after || !entry) continue;
      total.champions[t] = (total.champions[t] ?? 0) + Math.max(0, before.hp - after.hp) / maxHealthOf(before, entry) / HEIGHTS.length;
    }
  }
  const round = (value: number): number => Math.round(value * 1000) / 1000;
  return {
    damage: round(total.damage), win: total.wins, loot: total.loot,
    champions: Object.fromEntries(Object.entries(total.champions).map(([type, lost]) => [type, round(lost)])),
  };
};
