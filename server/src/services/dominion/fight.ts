import { randomInt } from "node:crypto";
import { defenderLootHandler } from "../../controllers/base/save/handlers/defenderLootHandler.js";
import { krallenBuffOf } from "../base/combat/attackLoot.js";
import { catapultLevelOf, chargeBombSpend } from "../base/combat/bombSpend.js";
import { garrisonsAfterBattle } from "../base/combat/bunkerGarrison.js";
import { lootPoints } from "../base/combat/lootPoints.js";
import { withCampLootBonus } from "../base/campLootBonus.js";
import { withTribeGooBonus } from "../base/tribeGooBonus.js";
import { RESOURCE_KEYS } from "../base/economy/resourceBudget.js";
import { storedDamage } from "../base/storedDamage.js";
import { OUTPOST_PROTECTION_SECONDS, TAKEOVER_GRANT_SECONDS } from "../maproom/v2/takeoverGrant.js";
import { TAKEOVER_DAMAGE } from "../maproom/v2/takeoverRules.js";
import { creditResources, type CreditResult } from "../yard/credit.js";
import { flingRoomAt } from "../../game-rules/combat/index.js";
import { simulateDominionBattleInWorker, type DominionBattleResult } from "./battle.js";
import { attackSources, bestFlinger, loseHousing, yardsReaching, rosterOf, spendArmy, type AttackSource } from "./armies.js";
import { housingLossLine, lostCount } from "../base/combat/housingLoss.js";
import { emptyProducers, landLoot } from "./landedLoot.js";
import { recordPlan } from "./repeatPlans.js";
import { countArmy } from "./armyCounts.js";
import type { CatapultShot, Drop, LiveFlingEvent, PracticeView, PracticeYard, Stock } from "./practiceTypes.js";
import { HOUR, spendDominionAction } from "./rules.js";
import { buildings, campStock, capOf, combatantBusy, groundAt, inspectYard, isCurrentSite, isHuman, reachOf, refuse, saveBattleSite, tell, alertPlayer, coord, waitFor, wildAcademyOf, yardUnderAttack, type FiredTrap, type Seat, type Site, type World } from "./world.js";

const fightLocks = new WeakSet<World>();

export const attackUsage = (w: World, slot: number, target: Site) => {
  const decision = spendDominionAction(w.startsAt, w.now, target.kind === "wild" ? "attack-tribe" : "attack-player", w.seats[slot]?.usage);
  if (decision.ok) return decision.usage;
  if (decision.reason === "pvp-closed") return refuse("Player attacks open on Day 2.");
  if (decision.reason === "attack-limit") return refuse("You've used all 100 attacks for this day.");
  return refuse("The event is closed to attacks.");
};

/** Validate the army of the yards in reach before the worker runs, including repeated entries for the same troop. */
const checkHousing = (housed: Readonly<Record<string, number>>, drops: readonly Drop[]): void => {
  const requested = new Map<string, number>();
  for (const { id, count } of drops) {
    if (!Number.isSafeInteger(count) || count < 1) refuse("Choose a positive whole number of monsters.");
    if (id.startsWith("G")) continue; // The combat planner checks which champions can fight.
    const total = (requested.get(id) ?? 0) + count;
    if (!Object.hasOwn(housed, id) || total > housed[id]!) refuse("The army still needs more monsters in housing.");
    requested.set(id, total);
  }
};

const updateBuildings = (site: Site, outcome: DominionBattleResult) => {
  const fired = new Set(outcome.firedTraps);
  const left = garrisonsAfterBattle(buildings(site), outcome);
  const used: FiredTrap[] = [];
  for (const [key, entry] of Object.entries(left)) {
    if (fired.has(Number(entry.id ?? key))) {
      used.push({ id: Number(entry.id ?? key), t: entry.t, x: Number(entry.X ?? entry.x), y: Number(entry.Y ?? entry.y) });
      delete left[key];
      continue;
    }
    // The attack interrupts repairs. The replay's health map is now the source of health.
    const { rE: _repairing, hp: _previousHealth, ...building } = entry;
    left[key] = building;
  }
  if (used.length && site.owner !== null) site.firedTraps = [...(site.firedTraps ?? []), ...used];
  return left;
};

const damageShield = (now: number, site: Site, hits: readonly number[], damage: number): number => {
  if (site.kind === "outpost") {
    if (damage >= TAKEOVER_DAMAGE) return now + TAKEOVER_GRANT_SECONDS + OUTPOST_PROTECTION_SECONDS;
    if (damage - site.damage >= 25) return now + OUTPOST_PROTECTION_SECONDS;
  } else if (site.kind === "main") {
    if (damage >= 50) return now + 36 * HOUR;
    if (hits.filter((at) => at > now - HOUR).length >= 4) return now + HOUR;
  }
  return 0;
};

export interface PracticeFightResult {
  readonly message: string;
  readonly lastBattle?: PracticeView["lastBattle"];
}

/** A main yard fights with its owner's champions, so it can't be attacked while they are in a battle. An outpost can. */
export const ownerBusy = (w: World, site: Site): boolean =>
  site.kind === "main" && site.owner !== null && combatantBusy(w, site.owner);

export function assertAttackTarget(w: World, slot: number, site: Site): Seat {
  const attacker = w.seats[slot];
  if (!attacker || !isCurrentSite(w, site)) return refuse("This yard is no longer available.");
  if (site.owner === slot) return refuse("You already own this yard.");
  if (!reachOf(w, slot)(site.id)) return refuse("This yard is outside your flinger range.");
  if (site.shield > w.now) return refuse("This yard is under damage protection.");
  const wait = waitFor(w, slot, site.owner) - w.now;
  if (wait > 0) {
    return refuse(`Your last attack on this player landed no monsters. Try again in ${Math.ceil(wait / 60)} min.`);
  }
  if (yardUnderAttack(w, site.id) || combatantBusy(w, slot) || ownerBusy(w, site)) {
    return refuse("This yard or army is already in a battle.");
  }
  if (!yardsReaching(w, slot)(site.id).some(({ id }) => !yardUnderAttack(w, id))) {
    return refuse("Your yard in reach is under attack. Wait for the battle there to end.");
  }
  if (attacker.combat && attacker.combat.view.cell !== site.id) return refuse("Finish your current battle first.");
  return attacker;
}

async function resolveFight(
  w: World, slot: number, site: Site, drops: Drop[], bombs: CatapultShot[], shields?: "keep",
): Promise<PracticeFightResult> {
  const attacker = assertAttackTarget(w, slot, site);
  const usage = attackUsage(w, slot, site);
  const sources = attackSources(w, slot, site.id, shields);
  checkHousing(rosterOf(sources), drops);

  const now = w.now;
  const ownerSlot = site.owner;
  const owner = ownerSlot === null ? undefined : w.seats[ownerSlot];
  const resources = { ...(owner?.economy.resources ?? campStock(site)) };
  const champions = attacker.economy.champion;
  const attackerYard = isHuman(w, slot)
    ? structuredClone(inspectYard(w, site, slot, "committed")) : undefined;
  const defenderYard = ownerSlot !== null && isHuman(w, ownerSlot)
    ? structuredClone(inspectYard(w, site, ownerSlot)) : undefined;
  const army = drops.map((drop) => ({ ...drop }));
  const shots = bombs.map((bomb) => ({ ...bomb }));
  const home = w.sites[attacker.home]!;
  const terrain = groundAt(site.id, w);
  const outcome = await simulateDominionBattleInWorker({
    seed: randomInt(0x1_0000_0000),
    attackerChampions: champions,
    defender: {
      buildingdata: buildings(site),
      buildinghealthdata: site.health,
      academy: wildAcademyOf(site),
      champion: site.kind === "main" ? owner?.economy.champion : undefined,
      resources,
      kind: site.kind,
      height: terrain.height,
      land: terrain.lf,
    },
    deployments: army,
    flingRoom: flingRoomAt(bestFlinger(w, sources)),
    bombs: shots,
    catapult: {
      catapultLevel: shots.length > 0 ? catapultLevelOf({ buildingdata: buildings(home) }) : 0,
      resources: attacker.economy.resources,
    },
  }).catch((error: unknown) => {
    if (error instanceof RangeError) return refuse(error.message);
    throw error;
  });
  if (outcome.replay.events.length === 0) {
    if (shots.length > 0) return refuse("No orders landed. Aim damage shots at buildings, Goo Jam at towers or bunkers and putty at your live troops.");
    return refuse("The drop zone overlaps a standing building. Try open ground.");
  }
  if (w.now !== now || !isCurrentSite(w, site)) return refuse("The yard changed while the battle was running. Scout it again.");

  attacker.usage = usage;
  const { message, lastBattle } = settleBattle(w, slot, site, outcome, resources, sources, attackerYard, defenderYard);
  return { message, lastBattle };
}

/**
 * The defender's copy of their yard for the replay. Every attack goes through
 * here, so its fields never show which kind of seat attacked.
 */
const defenceYard = (
  { flinger: _flinger, firedTraps: _fired, battleEndsAt: _ends, waitUntil: _wait, ...yard }: PracticeYard,
): PracticeYard => ({ ...yard, mine: true, inRange: true, canCapture: false, captureCost: 0 });

export function settleBattle(
  w: World, slot: number, site: Site, outcome: DominionBattleResult, resources: Stock, sources: readonly AttackSource[],
  attackerYard?: PracticeYard, defenderYard?: PracticeYard, liveEvents?: readonly LiveFlingEvent[], repeated = false,
): PracticeFightResult & { loot: CreditResult } {
  const attacker = w.seats[slot]!;
  const ownerSlot = site.owner;
  const owner = ownerSlot === null ? undefined : w.seats[ownerSlot];
  const home = w.sites[attacker.home]!;
  const now = w.now;
  // The Goo bonus, then the camp bonus, in the order `baseSave.ts` lands them.
  const camp = site.kind === "wild";
  const taken = { resources: { ...(owner?.economy.resources ?? resources) } };
  const landed = landLoot(site.kind, taken.resources, outcome, buildings(site));
  const loot = withCampLootBonus(withTribeGooBonus(landed.paid, camp, now), camp);
  const before = { ...taken.resources };
  defenderLootHandler(landed.bankDelta, taken);
  const damage = storedDamage(outcome.damage) ?? site.damage;
  const afterBuildings = emptyProducers(updateBuildings(site, outcome), landed.producers);
  const hits = [...site.hits.filter((at) => at > now - 36 * HOUR), now];
  const shield = damageShield(now, site, hits, damage);
  const cap = Math.floor(capOf(w, slot) * (1 + krallenBuffOf(outcome.replay, attacker.economy.champion)));
  const name = owner?.alias ?? attackerYard?.name ?? "a Wild Monster camp";
  saveBattleSite(w, site);
  if (attackerYard && !repeated) recordPlan(w, slot, site, site.health, outcome);

  countArmy(w, slot, site, outcome, damage, repeated);
  spendArmy(w, slot, sources, outcome.flung);
  // The battle was fought on the health it opened with, which repairs may have moved since.
  const housingLoss = owner ? loseHousing(w, site, attackerYard?.buildinghealthdata ?? site.health, outcome.buildinghealthdata) : null;
  const sentChampions = new Set(outcome.replay.events.flatMap(event =>
    event.kind === "fling" && event.champion ? [event.champion.t] : []));
  attacker.economy.champion = attacker.economy.champion.map(champion =>
    sentChampions.has(champion.t) ? outcome.attackerChampions.find(entry => entry.t === champion.t) ?? champion : champion);
  attacker.economy.resources = chargeBombSpend(outcome.bombSpend, attacker.economy.resources) as Stock;
  if (owner) {
    owner.economy.resources = taken.resources;
    if (site.kind === "main") owner.economy.champion = outcome.defenderChampions;
  } else {
    site.stock = taken.resources;
  }
  const credit = creditResources(attacker.economy, loot, cap);
  attacker.economy.points += lootPoints(loot);
  home.shield = 0;
  site.buildings = afterBuildings;
  site.health = outcome.buildinghealthdata;
  site.repairs = 0;
  site.damage = damage;
  site.hits = hits;
  site.shield = shield;
  site.lastHit = now;
  site.grant = site.kind === "outpost" && damage >= TAKEOVER_DAMAGE ? slot : undefined;

  const fell = housingLossLine(housingLoss);
  const defended = `${attacker.alias} attacked your yard and left it at ${damage}% damage.` + (fell ? ` ${fell}` : "");
  if (owner && ownerSlot !== null && defenderYard) {
    owner.defence = { cell: site.id, yard: defenceYard(defenderYard), resources, replay: outcome.replay };
    const lost = Object.fromEntries(RESOURCE_KEYS.map(key =>
      [key, Math.max(0, Math.floor(before[key] - taken.resources[key]))])) as Stock;
    const details = {
      by: attacker.alias, damage, loot: lost, ...(fell && { housedLost: lostCount(housingLoss) }),
      yard: { kind: site.kind === "main" ? "main" : "outpost", cell: site.id, ...coord(site.id) },
    } as const;
    tell(w, defended, ownerSlot, { kind: "attacked", ...details });
    alertPlayer(w, { slot: ownerSlot, kind: "attacked", ...details });
  }
  if (!attackerYard) return { message: defenderYard ? defended : `${attacker.alias} attacked ${name}.`, loot: credit };
  const skipped = liveEvents
    ? liveEvents.length - outcome.replay.events.length
    : outcome.refusedBombs.length + outcome.refusedDrops.length;
  const message = `You attacked ${name} and left it at ${damage}% damage.` +
    (skipped === 0 ? "" : ` ${skipped} ${skipped === 1 ? "order was" : "orders were"} skipped.`);
  tell(w, message, slot);
  return { message, loot: credit, lastBattle: { cell: site.id, yard: attackerYard, resources, replay: outcome.replay } };
}

/** Players and practice opponents use one authoritative attack and settlement path. */
export async function fight(
  w: World, slot: number, site: Site, drops: Drop[], bombs: CatapultShot[] = [], shields?: "keep",
): Promise<PracticeFightResult> {
  if (fightLocks.has(w)) return refuse("A battle is already running in this practice world.");
  fightLocks.add(w);
  try {
    return await resolveFight(w, slot, site, drops, bombs, shields);
  } finally {
    fightLocks.delete(w);
  }
}
