import { randomInt } from "node:crypto";
import { STARTER_KITS } from "../../game-data/starterKits.js";
import { TAKEOVER_DAMAGE } from "../maproom/v2/takeoverRules.js";
import { aimPlan, byHand } from "./botAim.js";
import { attempt, isRefusal, loadBunkers, recruitArmy } from "./botArmy.js";
import { bestKitFor, canPayTakeover, landValue, outlookOf, planAttacks, type Choice } from "./botChoice.js";
import { mindOf, pickChampion } from "./botMind.js";
import { scout } from "./botScout.js";
import { returnAfter, type BotVisit } from "./botHours.js";
import { attackWithPlan, openWithPlan } from "./liveAttack.js";
import { armyView } from "./economy.js";
import { buildKit, capture } from "./play.js";
import { DAY, dominionDailyBudget, HOUR } from "./rules.js";
import {
  buildings, canClaim, capOf, combatantBusy, isHuman, startRepairs, territory, yardUnderAttack, type Site, type World,
} from "./world.js";

/**
 * A bot's visit to the game: repair, build, attack once, take over, hatch.
 * Bots pay the same prices under the same rules as players, and every attack
 * and takeover settles through the same code. When they play is `botHours.ts`,
 * who they are `botMind.ts`, and what they attack `botChoice.ts`.
 */

/** How long a bot leaves a yard alone after an attack on it did far less than it counted on. */
const LESSON = 20 * HOUR;

const random = (): number => randomInt(2 ** 32) / 2 ** 32;

/** The best kit the seat can pay for and have `keep` of each resource left, up to the best it cares for. Day 1's outposts stay small. */
const affordableKit = (w: World, slot: number, above: number, keep = 0) => {
  const { resources } = w.seats[slot]!.economy;
  const most = w.now < w.startsAt + DAY ? 1 : mindOf(w, slot).kit;
  return STARTER_KITS.findLast(({ id, resources: cost }) =>
    id <= most && id > above && resources.r1 >= cost.r1 + keep && resources.r2 >= cost.r2 + keep && resources.r3 >= cost.r3 + keep);
};

/** A garrison left in its bunkers stops the kit. The outpost then stays as it is. */
const buildOn = (w: World, slot: number, site: Site): boolean => {
  const kit = affordableKit(w, slot, site.kit);
  return !!kit && attempt(() => buildKit(w, slot, site, kit.id));
};

export const claimAndBuild = (w: World, slot: number, site: Site): void => {
  capture(w, slot, site);
  if (!site.kit) buildOn(w, slot, site);
};

/** Take over the best yard that stands open to this seat and is worth its price, whoever opened it. */
const claimLand = (w: World, slot: number): boolean => {
  const outlook = outlookOf(w, slot);
  const [best] = Object.values(w.sites)
    .filter((site) => site.damage >= TAKEOVER_DAMAGE && canClaim(w, slot, site) && outlook.reach(site.id) && !yardUnderAttack(w, site.id)
      && canPayTakeover(w, slot, site))
    .map((site) => ({ site, value: landValue(w, outlook, site, site.kind === "outpost" ? scout(w, slot, site).points : 0) }))
    .filter(({ value }) => value > 0)
    .sort((a, b) => b.value - a.value || a.site.id - b.site.id);
  return !!best && attempt(() => claimAndBuild(w, slot, best.site));
};

/** A store this full is better spent. */
const BRIMMING = 0.7;

/** Build on a bare outpost, or a better kit on the plainest one once there are enough of them or the stores are full. */
const improveLand = (w: World, slot: number): void => {
  const posts = territory(w, slot).filter((site) => !yardUnderAttack(w, site.id));
  const bare = posts.find(({ kit }) => kit === 0);
  const { land, kit } = mindOf(w, slot);
  if (bare) buildOn(w, slot, bare);
  else if (posts.length >= land || Math.min(...(["r1", "r2", "r3"] as const).map((key) => w.seats[slot]!.economy.resources[key])) > BRIMMING * capOf(w, slot)) {
    const plain = posts.sort((a, b) => a.kit - b.kit || a.id - b.id)[0];
    // Save up for the best kit the stores can hold rather than climb one kit at a time.
    // And never with what it puts aside for its next conquest.
    if (plain && affordableKit(w, slot, plain.kit, outlookOf(w, slot).prize)?.id === bestKitFor(kit, capOf(w, slot)).id) buildOn(w, slot, plain);
  }
};

/** Attack the chosen yard. True once the attack is over, and false while an outpost is under attack or nothing came of it. */
const fightFor = async (w: World, slot: number, { site, entry, moves, shields, expected }: Choice): Promise<boolean> => {
  const before = site.damage;
  const least = before + expected * 0.4;
  try {
    if (site.kind === "wild") {
      const plan = before ? aimPlan(entry.plan, buildings(site), site.health, "wild") : entry.plan;
      await attackWithPlan(w, slot, site, plan, moves, shields);
      if (site.damage < least) remember(w, slot, site);
      return true;
    }
    const { yard } = scout(w, slot, site);
    // Played by hand first, then moved off the buildings: the other way round a drop could land on one again.
    const plan = aimPlan(byHand(entry.plan, random), yard.buildingdata, yard.buildinghealthdata, site.kind);
    const { settlesAt } = await openWithPlan(w, slot, site, plan, moves, shields);
    returnAfter(w, slot, settlesAt, site.id, least);
  } catch (error) {
    if (!isRefusal(error)) throw error;
    remember(w, slot, site);
  }
  return false;
};

const remember = (w: World, slot: number, site: Site): void => {
  const seat = w.seats[slot]!;
  const kept = Object.entries(seat.beaten ?? {}).filter(([, until]) => until > w.now);
  seat.beaten = { ...Object.fromEntries(kept), [site.id]: w.now + LESSON };
};

/** What the attack this bot came back for did. */
const learnFrom = (w: World, slot: number, { cell, least }: NonNullable<BotVisit["errand"]>): void => {
  const site = w.sites[cell];
  if (site && site.owner !== slot && site.damage < least) remember(w, slot, site);
};

/**
 * What a player in this seat would do on one visit. The caller decides who
 * plays like this. Nothing else can be ordered while a battle goes on, so all
 * of it comes before an attack on an outpost.
 */
export async function playVisit(w: World, slot: number): Promise<void> {
  const seat = w.seats[slot]!;
  if (seat.combat || combatantBusy(w, slot)) return;
  const budget = dominionDailyBudget(w.startsAt, w.now, seat.usage);
  if (!budget) return;
  const home = w.sites[seat.home]!;
  for (const site of [home, ...territory(w, slot)]) {
    if (site.damage && !site.repairs && Object.keys(site.health).length && !yardUnderAttack(w, site.id)) attempt(() => startRepairs(w, site));
  }
  pickChampion(w, slot);
  loadBunkers(w, slot);
  claimLand(w, slot);
  improveLand(w, slot);
  // With the day's attacks used and an army on its way, there is nothing left to plan.
  if (!budget.attacksLeft && armyView(seat.economy).queue.length) return;
  const { now, ...plans } = planAttacks(w, slot);
  if (now && budget.attacksLeft && await fightFor(w, slot, now)) claimLand(w, slot);
  if (!seat.combat) recruitArmy(w, slot, plans);
}

/** One visit of a bot, with at most one attack. */
export async function botTurn(w: World, { slot, errand }: BotVisit): Promise<void> {
  if (isHuman(w, slot)) return;
  if (errand) learnFrom(w, slot, errand);
  await playVisit(w, slot);
}
