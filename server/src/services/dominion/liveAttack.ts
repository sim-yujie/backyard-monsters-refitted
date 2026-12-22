import { randomInt, randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";

import { ATTACK_COUNTDOWN_SECONDS, RETREAT_GRACE_SECONDS, ticks } from "../../game-rules/combat/index.js";
import type { ChampionData } from "../../schemas/ChampionSchema.js";
import { catapultLevelOf, type BombAttacker } from "../base/combat/bombSpend.js";
import { noAmounts } from "../base/economy/resourceBudget.js";
import {
  DOMINION_BATTLE_TICK_LIMIT, dominionDefenderForces, liveFlingLog, replayDominionLive, type DominionBattleDefender,
} from "./battle.js";
import { assertAttackTarget, attackUsage, settleBattle, type PracticeFightResult } from "./fight.js";
import type { LiveDominionAttack, LiveFlingEvent, PracticeAction } from "./practiceTypes.js";
import { dominionEndsAt } from "./rules.js";
import { buildings, inspectYard, refuse, saveBattleSite, wildAcademyOf, type Site, type World } from "./world.js";

const RESERVATION_SECONDS = ATTACK_COUNTDOWN_SECONDS + RETREAT_GRACE_SECONDS + 30;

export interface StoredDominionAttack {
  view: LiveDominionAttack;
  attackerChampions: ChampionData[];
  defenderChampions: ChampionData[];
  targetOwner: number | null;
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

function snapshot(w: World, slot: number, site: Site): StoredDominionAttack {
  const attacker = w.seats[slot]!;
  const owner = site.owner === null ? undefined : w.seats[site.owner];
  const attackerChampions = structuredClone(attacker.economy.champion);
  const defenderChampions = site.kind === "main" ? structuredClone(owner?.economy.champion ?? []) : [];
  const target = {
    cell: site.id,
    yard: structuredClone(inspectYard(w, site, slot, "committed")),
    resources: { ...(owner?.economy.resources ?? site.stock ?? noAmounts()) },
  };
  const defence = dominionDefenderForces({ ...defenderOf(target, defenderChampions), academy: wildAcademyOf(site) });
  return {
    attackerChampions,
    defenderChampions,
    targetOwner: site.owner,
    view: {
      id: randomUUID(),
      ...target,
      seed: randomInt(0x1_0000_0000),
      startedAt: w.now,
      endsAt: Math.min(w.now + RESERVATION_SECONDS, dominionEndsAt(w.startsAt)),
      tick: 0,
      events: [],
      defence,
      housed: { ...attacker.economy.housed },
      attackerResources: { ...attacker.economy.resources },
      attackerChampions: attackerChampions.filter(entry => entry.status === 0)
        .map(({ t, l, hp, pl, fb, s }) => ({ t, l, hp, pl, fb, s })),
      catapultLevel: catapultLevelOf({ buildingdata: buildings(w.sites[attacker.home]!) }),
    },
  };
}

export function beginLiveAttack(w: World, slot: number, site: Site): void {
  const existing = w.seats[slot]?.combat;
  if (existing?.view.cell === site.id) return;
  const attacker = assertAttackTarget(w, slot, site);
  const usage = attackUsage(w, slot, site);
  attacker.combat = snapshot(w, slot, site);
  saveBattleSite(w, site);
  attacker.usage = usage;
  // Entering combat relinquishes the main yard's damage protection.
  w.sites[attacker.home]!.shield = 0;
}

function checkpointLog(attack: StoredDominionAttack, events: readonly LiveFlingEvent[], tick: number) {
  try {
    return liveFlingLog(attack.view.seed, events, tick, attack.view.housed, attack.attackerChampions, catapultOf(attack));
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
  if (action.finish || log.events.at(-1)?.kind === "retreat") return finishLiveAttack(w, slot, false);
  return { message: "" };
}

async function finishLiveAttack(w: World, slot: number, abandoned: boolean): Promise<PracticeFightResult> {
  const attacker = w.seats[slot]!;
  const combat = attacker.combat!;
  const { view } = combat;
  const site = w.sites[view.cell]!;
  let result: PracticeFightResult = { message: "Attack ended before any army or Catapult shot landed." };
  if (view.events.some(event => event.kind === "fling" || event.kind === "bomb")) {
    const log = checkpointLog(combat, view.events, view.tick);
    const outcome = await replayDominionLive(defenderOf(view, combat.defenderChampions), combat.attackerChampions,
      catapultOf(combat), log, abandoned ? DOMINION_BATTLE_TICK_LIMIT : view.tick, abandoned, view.defence);
    if (outcome.replay.events.some(event => event.kind === "fling" || event.kind === "bomb")) {
      const opponentYard = site.owner === null ? undefined
        : { ...view.yard, mine: true, canCapture: false, inRange: true, captureCost: 0 };
      result = settleBattle(w, slot, site, outcome, view.resources, view.yard, opponentYard, {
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
  return settleBattle(w, slot, site, outcome, view.resources, view.yard,
    site.owner === null ? undefined : { ...view.yard, mine: true, inRange: true, canCapture: false, captureCost: 0 });
}
