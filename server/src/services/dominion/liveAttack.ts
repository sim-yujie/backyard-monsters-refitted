import { randomInt, randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";

import { ATTACK_COUNTDOWN_SECONDS, flingRoomAt, RETREAT_GRACE_SECONDS, ticks } from "../../game-rules/combat/index.js";
import type { ChampionData } from "../../schemas/ChampionSchema.js";
import { autoAttackRefusedErr } from "../../errors/errors.js";
import { TAKEOVER_DAMAGE } from "../maproom/v2/takeoverRules.js";
import { CAMP_LOOT_BONUS_PERCENT } from "../base/campLootBonus.js";
import { tribeGooBonusPercent } from "../base/tribeGooBonus.js";
import { catapultLevelOf, type BombAttacker } from "../base/combat/bombSpend.js";
import {
  DOMINION_BATTLE_TICK_LIMIT, dominionDefenderForces, liveFlingLog, replayDominionLive, type DominionBattleDefender,
} from "./battle.js";
import type { AttackPlan } from "../base/autoAttack/attackPlan.js";
import type { YardMove } from "../base/autoAttack/movePlan.js";
import { afterMoves } from "./armyMoves.js";
import { allowanceOf, requirePlan, requireSmartMoves, type ShownRepeat } from "./repeatPlans.js";
import { attackSources, bestFlinger, rosterOf, sourcesHold, type AttackSource } from "./armies.js";
import { assertAttackTarget, attackUsage, ownerBusy, settleBattle, type PracticeFightResult } from "./fight.js";
import type { LiveDominionAttack, LiveFlingEvent, PracticeAction, RepeatResult } from "./practiceTypes.js";
import {
  dominionDailyBudget, dominionEndsAt, EMPTY_ATTACK_GRACE_SECONDS, EMPTY_ATTACK_SECONDS, EMPTY_ATTACK_WAIT_SECONDS,
} from "./rules.js";
import {
  buildings, campStock, combatantBusy, inspectYard, isCurrentSite, reachOf, refuse, saveBattleSite, siteAt, wildAcademyOf, yardUnderAttack,
  type Site, type World,
} from "./world.js";

const RESERVATION_SECONDS = ATTACK_COUNTDOWN_SECONDS + RETREAT_GRACE_SECONDS + 30;

export interface StoredDominionAttack {
  view: LiveDominionAttack;
  attackerChampions: ChampionData[];
  defenderChampions: ChampionData[];
  targetOwner: number | null;
  /** What each yard in reach can send. The player sees only the total. */
  sources: AttackSource[];
  /** The defence this battle was opened on, compared again when the first monsters land. */
  defenceKey?: string;
  /**
   * When the battle ends, for an attack whose every drop was ordered at the
   * start, as a bot's is. Players see only `view.endsAt`, as in any battle.
   */
  settlesAt?: number;
}

const defenderOf = (
  view: Pick<LiveDominionAttack, "yard" | "resources">,
  defenderChampions: ChampionData[],
): DominionBattleDefender => ({
  buildingdata: view.yard.buildingdata,
  buildinghealthdata: view.yard.buildinghealthdata,
  champion: defenderChampions,
  kind: view.yard.kind,
  height: view.yard.height,
  land: view.yard.lf,
  resources: view.resources,
});

const catapultOf = ({ view }: StoredDominionAttack): BombAttacker => ({
  catapultLevel: view.catapultLevel,
  resources: view.attackerResources,
});

/** Everything a defender can change that would make the attacker's copy of the yard wrong. */
const defenceKeyOf = (w: World, site: Site): string => JSON.stringify([
  site.owner, site.kind, site.kit, site.lastHit, site.shield > w.now,
  Object.values(buildings(site)).map(b => [b.id, b.t, b.l, b.fort, Number(b.X ?? b.x), Number(b.Y ?? b.y),
    Object.entries(b.m ?? {}).sort(([a], [c]) => a.localeCompare(c))]).sort(([a], [c]) => Number(a) - Number(c)),
  site.kind === "main" && site.owner !== null
    ? w.seats[site.owner]!.economy.champion.filter(c => c.status === 0).map(c => c.t) : null,
]);

function snapshot(w: World, slot: number, site: Site, shields?: "keep"): StoredDominionAttack {
  const attacker = w.seats[slot]!;
  const owner = site.owner === null ? undefined : w.seats[site.owner];
  const attackerChampions = structuredClone(attacker.economy.champion);
  const defenderChampions = site.kind === "main" ? structuredClone(owner?.economy.champion ?? []) : [];
  const target = {
    cell: site.id,
    yard: structuredClone(inspectYard(w, site, slot, "committed")),
    resources: { ...(owner?.economy.resources ?? campStock(site)) },
  };
  const defence = dominionDefenderForces({ ...defenderOf(target, defenderChampions), academy: wildAcademyOf(site) });
  const sources = attackSources(w, slot, site.id, shields);
  return {
    attackerChampions,
    defenderChampions,
    targetOwner: site.owner,
    sources,
    defenceKey: defenceKeyOf(w, site),
    view: {
      id: randomUUID(),
      ...target,
      // As settleBattle lands them, in the same order.
      ...(site.kind === "wild" && { lootextras: { goo: tribeGooBonusPercent(w.now), camp: CAMP_LOOT_BONUS_PERCENT } }),
      seed: randomInt(0x1_0000_0000),
      startedAt: w.now,
      endsAt: Math.min(w.now + RESERVATION_SECONDS, dominionEndsAt(w.startsAt)),
      tick: 0,
      events: [],
      defence,
      housed: rosterOf(sources),
      flingerLevel: bestFlinger(w, sources),
      attackerResources: { ...attacker.economy.resources },
      attackerChampions: attackerChampions.filter(entry => entry.status === 0)
        .map(({ t, l, hp, pl, fb, s }) => ({ t, l, hp, pl, fb, s })),
      catapultLevel: catapultLevelOf({ buildingdata: buildings(w.sites[attacker.home]!) }),
    },
  };
}

export function beginLiveAttack(w: World, slot: number, site: Site, shields?: "keep"): void {
  const existing = w.seats[slot]?.combat;
  if (existing?.view.cell === site.id) return;
  const attacker = assertAttackTarget(w, slot, site);
  const usage = attackUsage(w, slot, site);
  // Nothing is reserved yet: the defender keeps every order until monsters land.
  const combat = snapshot(w, slot, site, shields);
  const landBy = Math.min(w.now + EMPTY_ATTACK_SECONDS, combat.view.endsAt);
  combat.view.landBy = landBy;
  combat.view.endsAt = Math.min(landBy + EMPTY_ATTACK_GRACE_SECONDS, combat.view.endsAt);
  attacker.combat = combat;
  attacker.usage = usage;
}

/** Move & attack: bring the camp's saved army into reach and open the attack, or do neither. */
export async function beginWithMoves(w: World, slot: number, site: Site, accepted: string, useShields: boolean): Promise<void> {
  if (w.seats[slot]?.combat?.view.cell === site.id) return;
  assertAttackTarget(w, slot, site);
  attackUsage(w, slot, site);
  const { moves, keepShields } = requireSmartMoves(w, slot, site, accepted, useShields);
  await afterMoves(w, slot, moves, () => beginLiveAttack(w, slot, site, keepShields ? "keep" : undefined));
}

const isLanding = (event: { kind: string; monsters?: Readonly<Record<string, number>>; champion?: unknown }): boolean =>
  event.kind === "fling" && (!!event.champion || Object.values(event.monsters ?? {}).some(count => count > 0));

/** Why monsters can no longer land on the yard this attack was opened on. */
function landingRefusal(w: World, slot: number, combat: StoredDominionAttack, site: Site | undefined): string | null {
  if (!site || !isCurrentSite(w, site) || site.owner !== combat.targetOwner || !reachOf(w, slot)(site.id)) {
    return "This yard is no longer available.";
  }
  if (yardUnderAttack(w, site.id) || combatantBusy(w, slot) || ownerBusy(w, site)) {
    return "Another battle started here first.";
  }
  if (!sourcesHold(w, slot, combat.sources, combat.view.housed)) return "Your army changed before your monsters landed.";
  return defenceKeyOf(w, site) === combat.defenceKey ? null : "The yard changed before your monsters landed.";
}

/** Close an attack that never took hold. Only the attacker's own empty attack costs anything. */
function closeEmpty(w: World, slot: number, blocked: string | null): PracticeFightResult {
  const attacker = w.seats[slot]!;
  const { view, targetOwner } = attacker.combat!;
  delete attacker.combat;
  let message: string;
  if (blocked) {
    const usage = attacker.usage;
    // Give the attack back only on the day it was spent.
    if (usage && usage.attacks > 0 && dominionDailyBudget(w.startsAt, view.startedAt)?.day === usage.day) {
      attacker.usage = { ...usage, attacks: usage.attacks - 1 };
    }
    message = `${blocked} Your army and your attack were not used.`;
  } else {
    message = "The attack closed because no monsters landed.";
    if (targetOwner !== null) {
      const waits = Object.entries(attacker.waits ?? {}).filter(([, until]) => until > w.now);
      attacker.waits = { ...Object.fromEntries(waits), [targetOwner]: w.now + EMPTY_ATTACK_WAIT_SECONDS };
      message += ` You can attack this player again in ${Math.ceil(EMPTY_ATTACK_WAIT_SECONDS / 60)} minutes.`;
    }
  }
  const result = { message };
  attacker.completedCombat = { id: view.id, cell: view.cell, result };
  return result;
}

/** Lock the defender once the server's own replay shows monsters or a champion on the ground. */
async function landIfArrived(w: World, slot: number, combat: StoredDominionAttack): Promise<string | null> {
  const { view } = combat;
  if (view.landBy === undefined || !view.events.some(isLanding)) return null;
  const outcome = await replayDominionLive(defenderOf(view, combat.defenderChampions), combat.attackerChampions,
    catapultOf(combat), checkpointLog(combat, view.events, view.tick), view.tick, false, view.defence);
  if (!outcome.replay.events.some(isLanding)) return null;
  const site = siteAt(w, view.cell);
  const blocked = landingRefusal(w, slot, combat, site);
  if (blocked) return blocked;
  delete view.landBy;
  view.endsAt = Math.min(view.startedAt + RESERVATION_SECONDS, dominionEndsAt(w.startsAt));
  saveBattleSite(w, site!);
  // Landing troops gives up the main yard's own damage protection.
  w.sites[w.seats[slot]!.home]!.shield = 0;
  return null;
}

function checkpointLog(attack: StoredDominionAttack, events: readonly LiveFlingEvent[], tick: number) {
  try {
    return liveFlingLog(attack.view.seed, events, tick, attack.view.housed, attack.attackerChampions, catapultOf(attack),
      attack.view.flingerLevel === undefined ? undefined : flingRoomAt(attack.view.flingerLevel));
  } catch (error) {
    if (error instanceof RangeError) return refuse(error.message);
    throw error;
  }
}

const comparable = (event: LiveFlingEvent): LiveFlingEvent => {
  if (event.kind !== "fling" || !event.champion) return event;
  const { t, s } = event.champion;
  return { ...event, champion: { t, ...(s && { s }) } };
};

/** Persist each append-only checkpoint so abandoning the browser still spends the committed army. */
export async function advanceLiveAttack(
  w: World, slot: number, action: Extract<PracticeAction, { kind: "attack-progress" }>,
): Promise<PracticeFightResult> {
  const seat = w.seats[slot]!;
  const { combat, completedCombat } = seat;
  if (completedCombat?.id === action.attackId && completedCombat.cell === action.cell) return completedCombat.result;
  if (!combat || combat.view.id !== action.attackId || combat.view.cell !== action.cell) {
    return refuse("This attack is no longer open.");
  }
  const { view } = combat;
  // Native combat runs at 1× or 2×. Allow the client's frame clock a little drift.
  const latestTick = ticks((w.now - view.startedAt + 5) * 2);
  if (action.tick > latestTick || action.tick < view.tick || action.events.length < view.events.length) {
    return refuse("The attack checkpoint is outside its clock.");
  }
  const log = checkpointLog(combat, action.events, action.tick);
  if (view.events.some((event, index) => !isDeepStrictEqual(comparable(event), comparable(log.events[index]!))) ||
    log.events.slice(view.events.length).some(event => event.t < view.tick)) {
    return refuse("The attack checkpoint changed an earlier order.");
  }
  view.events = log.events as readonly LiveFlingEvent[];
  view.tick = action.tick;
  const blocked = await landIfArrived(w, slot, combat);
  if (blocked) return closeEmpty(w, slot, blocked);
  if (action.finish || log.events.at(-1)?.kind === "retreat") return finishLiveAttack(w, slot, false);
  return { message: "" };
}

async function finishLiveAttack(w: World, slot: number, abandoned: boolean): Promise<PracticeFightResult> {
  const attacker = w.seats[slot]!;
  const combat = attacker.combat!;
  const { view } = combat;
  const planned = combat.settlesAt !== undefined;
  if (view.landBy !== undefined) return closeEmpty(w, slot, null);
  const site = w.sites[view.cell]!;
  let result: PracticeFightResult = { message: "Attack ended before any army or Catapult shot landed." };
  if (view.events.some(event => event.kind === "fling" || event.kind === "bomb")) {
    const log = checkpointLog(combat, view.events, view.tick);
    const outcome = await replayDominionLive(defenderOf(view, combat.defenderChampions), combat.attackerChampions,
      catapultOf(combat), log, abandoned ? DOMINION_BATTLE_TICK_LIMIT : view.tick, abandoned, view.defence);
    if (outcome.replay.events.some(event => event.kind === "fling" || event.kind === "bomb")) {
      const opponentYard = site.owner === null ? undefined : view.yard;
      const { message, lastBattle } = settleBattle(w, slot, site, outcome, view.resources, combat.sources, view.yard,
        opponentYard, view.events, planned);
      result = { message, lastBattle };
    }
  }
  if (site.generated && !site.lastHit) delete w.sites[site.id];
  delete attacker.combat;
  // Only a browser asks for the result again.
  if (!planned) attacker.completedCombat = { id: view.id, cell: view.cell, result };
  return result;
}

const closesAt = ({ settlesAt, view }: StoredDominionAttack): number => settlesAt ?? view.endsAt;

export const nextAttackExpiry = (w: World): number =>
  Math.min(...w.seats.flatMap(seat => seat.combat ? [closesAt(seat.combat)] : []));

export async function closeExpiredAttacks(w: World): Promise<void> {
  for (const [slot, seat] of w.seats.entries()) {
    if (seat.combat && closesAt(seat.combat) <= w.now) await finishLiveAttack(w, slot, true);
  }
}

/** Fight a saved plan on the yard as it stands, to the battle's natural end. Settles nothing. */
async function fightPlan(w: World, slot: number, site: Site, plan: AttackPlan, shields?: "keep") {
  const combat = snapshot(w, slot, site, shields);
  const end = plan.events.at(-1);
  const log = checkpointLog(combat, plan.events as readonly LiveFlingEvent[], end?.kind === "retreat" ? end.t : DOMINION_BATTLE_TICK_LIMIT);
  const outcome = await replayDominionLive(defenderOf(combat.view, combat.defenderChampions), combat.attackerChampions,
    catapultOf(combat), log, DOMINION_BATTLE_TICK_LIMIT, true, combat.view.defence);
  return { combat, outcome, log: { events: log.events as readonly LiveFlingEvent[], tick: end?.kind === "retreat" ? end.t : DOMINION_BATTLE_TICK_LIMIT } };
}

/** From the last monster's fall to the player closing the battle. */
const CLOSING_SECONDS = 8;

/**
 * Open an attack on an outpost with a whole plan: the moves and the attack
 * both happen, or neither does. It shows as under attack, holds the outpost
 * and is settled by `closeExpiredAttacks`, as an attack played drop by drop
 * is, when the battle would have ended.
 */
export async function openWithPlan(
  w: World, slot: number, site: Site, plan: AttackPlan, moves: readonly YardMove[] = [], shields?: "keep",
): Promise<{ settlesAt: number }> {
  const attacker = assertAttackTarget(w, slot, site);
  if (attacker.combat) refuse("Finish your current battle first.");
  const usage = attackUsage(w, slot, site);
  return afterMoves(w, slot, moves, async () => {
    const { combat, outcome, log } = await fightPlan(w, slot, site, plan, shields);
    const first = outcome.replay.events.find(isLanding) ?? refuse("No monsters landed.");
    const { view } = combat;
    view.events = log.events;
    view.tick = log.tick;
    // The outpost is held from the first landing, a moment after the attack was opened.
    view.startedAt = w.now - Math.floor(first.t / ticks(1));
    view.endsAt = Math.min(view.startedAt + RESERVATION_SECONDS, dominionEndsAt(w.startsAt));
    const settlesAt = Math.min(view.endsAt,
      Math.max(w.now + 1, view.startedAt + Math.ceil(outcome.tick / ticks(1)) + randomInt(2, CLOSING_SECONDS)));
    combat.settlesAt = settlesAt;
    attacker.combat = combat;
    attacker.usage = usage;
    saveBattleSite(w, site);
    w.sites[attacker.home]!.shield = 0;
    return { settlesAt };
  });
}

/**
 * Attack a camp with a whole plan at once, as a player's Repeat attack does:
 * the moves and the attack both happen, or neither does.
 */
export async function attackWithPlan(
  w: World, slot: number, site: Site, plan: AttackPlan, moves: readonly YardMove[] = [], shields?: "keep",
): Promise<PracticeFightResult> {
  const attacker = assertAttackTarget(w, slot, site);
  if (attacker.combat) refuse("Finish your current battle first.");
  if (site.kind !== "wild") refuse("Only an attack on a camp ends at once.");
  const usage = attackUsage(w, slot, site);
  return afterMoves(w, slot, moves, async () => {
    const { combat: { view, sources }, outcome } = await fightPlan(w, slot, site, plan, shields);
    if (!outcome.replay.events.some(isLanding)) refuse("No monsters landed.");
    attacker.usage = usage;
    return settleBattle(w, slot, site, outcome, view.resources, sources, view.yard, undefined, undefined, true);
  });
}

/**
 * Repeat the saved attack for this kind of camp, with today's champions, to the
 * battle's natural end. The moves and the attack both happen, or neither does.
 */
export async function repeatAttack(
  w: World, slot: number, site: Site, shown: ShownRepeat,
): Promise<PracticeFightResult & { repeatResult: RepeatResult }> {
  const attacker = assertAttackTarget(w, slot, site);
  if (attacker.combat) refuse("Finish your current battle first.");
  const usage = attackUsage(w, slot, site);
  const { key, plan, view: { plan: summary, fee, moves, yards } } = requirePlan(w, slot, site, shown);
  const { economy } = attacker;
  const purse = economy.resources;
  const damageBefore = site.damage;
  return afterMoves(w, slot, moves, async () => {
    try {
      economy.resources = { ...purse };
      // Nobody is there to agree to it, so a Repeat never ends an outpost's protection.
      const { combat, outcome } = await fightPlan(w, slot, site, plan, "keep");
      const { view } = combat;
      const [clash] = outcome.refusedDrops;
      if (clash) {
        const { t, x, y } = plan.events[clash.index] as Extract<LiveFlingEvent, { kind: "fling" }>;
        throw autoAttackRefusedErr("planOnBuilding", { fling: { t, x, y } });
      }
      if (!outcome.replay.events.some(isLanding)) throw autoAttackRefusedErr("failed");
      attacker.usage = usage;
      const { message, lastBattle, loot } = settleBattle(w, slot, site, outcome, view.resources, combat.sources, view.yard,
        undefined, undefined, true);
      const { events } = outcome.replay;
      return {
        message, lastBattle,
        repeatResult: {
          baseid: String(site.id), tribe: summary!.tribe, level: key.level,
          startedAt: w.now,
          damageBefore, damageAfter: site.damage, damageAdded: Math.max(0, site.damage - damageBefore),
          conquered: site.damage >= TAKEOVER_DAMAGE, destroyed: outcome.destroyed ? 1 : 0,
          loot: loot.credited, lootLeft: loot.overflow, flung: outcome.flung,
          champions: events.flatMap(event => event.kind === "fling" && event.champion ? [event.champion.t] : [])
            .map(t => ({ t, hp: outcome.attackerChampions.find(champion => champion.t === t)?.hp ?? 0 })),
          bombs: events.flatMap(event => event.kind === "bomb" ? [event.id] : []),
          report: outcome.report, plan: summary!, moved: moves, yards, fee, repeats: allowanceOf(w, slot),
        },
      };
    } catch (error) {
      economy.resources = purse;
      throw error;
    }
  });
}
