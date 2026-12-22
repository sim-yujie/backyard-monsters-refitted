import { randomInt, randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";

import { ATTACK_COUNTDOWN_SECONDS, flingRoomAt, RETREAT_GRACE_SECONDS, ticks } from "../../game-rules/combat/index.js";
import type { ChampionData } from "../../schemas/ChampionSchema.js";
import { catapultLevelOf, type BombAttacker } from "../base/combat/bombSpend.js";
import {
  DOMINION_BATTLE_TICK_LIMIT, dominionDefenderForces, liveFlingLog, replayDominionLive, type DominionBattleDefender,
} from "./battle.js";
import { attackSources, bestFlinger, rosterOf, sourcesHold, type AttackSource } from "./armies.js";
import { assertAttackTarget, attackUsage, settleBattle, type PracticeFightResult } from "./fight.js";
import type { LiveDominionAttack, LiveFlingEvent, PracticeAction } from "./practiceTypes.js";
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

const isLanding = (event: { kind: string; monsters?: Readonly<Record<string, number>>; champion?: unknown }): boolean =>
  event.kind === "fling" && (!!event.champion || Object.values(event.monsters ?? {}).some(count => count > 0));

/** Why monsters can no longer land on the yard this attack was opened on. */
function landingRefusal(w: World, slot: number, combat: StoredDominionAttack, site: Site | undefined): string | null {
  if (!site || !isCurrentSite(w, site) || site.owner !== combat.targetOwner || !reachOf(w, slot)(site.id)) {
    return "This yard is no longer available.";
  }
  if (yardUnderAttack(w, site.id) || combatantBusy(w, slot) || (site.owner !== null && combatantBusy(w, site.owner))) {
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
  if (view.landBy !== undefined) return closeEmpty(w, slot, null);
  const site = w.sites[view.cell]!;
  let result: PracticeFightResult = { message: "Attack ended before any army or Catapult shot landed." };
  if (view.events.some(event => event.kind === "fling" || event.kind === "bomb")) {
    const log = checkpointLog(combat, view.events, view.tick);
    const outcome = await replayDominionLive(defenderOf(view, combat.defenderChampions), combat.attackerChampions,
      catapultOf(combat), log, abandoned ? DOMINION_BATTLE_TICK_LIMIT : view.tick, abandoned, view.defence);
    if (outcome.replay.events.some(event => event.kind === "fling" || event.kind === "bomb")) {
      const opponentYard = site.owner === null ? undefined : view.yard;
      result = settleBattle(w, slot, site, outcome, view.resources, combat.sources, view.yard, opponentYard, {
        cell: view.cell,
        drops: [],
        events: outcome.replay.events as readonly LiveFlingEvent[],
        tick: outcome.tick,
      }, view.events);
    }
  }
  if (site.generated && !site.lastHit) delete w.sites[site.id];
  delete attacker.combat;
  attacker.completedCombat = { id: view.id, cell: view.cell, result };
  return result;
}

export const nextAttackExpiry = (w: World): number =>
  Math.min(...w.seats.flatMap(seat => seat.combat ? [seat.combat.view.endsAt] : []));

export async function closeExpiredAttacks(w: World): Promise<void> {
  for (const [slot, seat] of w.seats.entries()) {
    if (seat.combat && seat.combat.view.endsAt <= w.now) await finishLiveAttack(w, slot, true);
  }
}

/** Repeat a native attack at the same ticks using this army's current troops and powers. */
export async function repeatLiveAttack(
  w: World, slot: number, site: Site, events: readonly LiveFlingEvent[], tick: number,
): Promise<PracticeFightResult> {
  const attacker = assertAttackTarget(w, slot, site);
  const usage = attackUsage(w, slot, site);
  const combat = snapshot(w, slot, site);
  const { view } = combat;
  const log = checkpointLog(combat, events, tick);
  const outcome = await replayDominionLive(defenderOf(view, combat.defenderChampions), combat.attackerChampions,
    catapultOf(combat), log, tick, false, view.defence);
  if (outcome.refusedDrops.length || outcome.refusedBombs.length || !outcome.replay.events.some(event => event.kind === "fling" || event.kind === "bomb")) {
    return refuse("The old plan no longer fits this yard. Scout it and start another attack.");
  }
  attacker.usage = usage;
  return settleBattle(w, slot, site, outcome, view.resources, combat.sources, view.yard,
    site.owner === null ? undefined : view.yard);
}
