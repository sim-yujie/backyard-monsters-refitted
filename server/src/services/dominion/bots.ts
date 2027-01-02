import { randomInt } from "node:crypto";
import { STARTER_KITS } from "../../game-data/starterKits.js";
import { TAKEOVER_DAMAGE } from "../maproom/v2/takeoverRules.js";
import { aimPlan, byHand } from "./botAim.js";
import { attempt, isRefusal, loadBunkers, recruitArmy } from "./botArmy.js";
import { bestKitFor, canPayTakeover, landValue, outlookOf, planAttacks, type Choice } from "./botChoice.js";
import { mindOf, pickChampion } from "./botMind.js";
import { scout } from "./botScout.js";
import { attackWithPlan } from "./liveAttack.js";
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

/** The best kit the seat can pay for, up to the best it cares for. Day 1's outposts stay small. */
const affordableKit = (w: World, slot: number, above: number) => {
  const { resources } = w.seats[slot]!.economy;
  const most = w.now < w.startsAt + DAY ? 1 : mindOf(w, slot).kit;
  return STARTER_KITS.findLast(({ id, resources: cost }) =>
    id <= most && id > above && resources.r1 >= cost.r1 && resources.r2 >= cost.r2 && resources.r3 >= cost.r3);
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
  const wantsMore = outlook.held < outlook.mind.land;
  const [best] = Object.values(w.sites)
    .filter((site) => site.damage >= TAKEOVER_DAMAGE && canClaim(w, slot, site) && outlook.reach(site.id) && !yardUnderAttack(w, site.id)
      && canPayTakeover(w, slot, site) && (wantsMore || site.kind === "outpost"))
    .map((site) => ({ site, value: landValue(w, outlook, site, site.kind === "outpost" ? scout(w, slot, site).points : 0) }))
    .filter(({ value }) => value > 0)
    .sort((a, b) => b.value - a.value || a.site.id - b.site.id);
  return !!best && attempt(() => claimAndBuild(w, slot, best.site));
};

/** Build on a bare outpost, or a better kit on the plainest one once there are enough of them. */
const improveLand = (w: World, slot: number): void => {
  const posts = territory(w, slot).filter((site) => !yardUnderAttack(w, site.id));
  const bare = posts.find(({ kit }) => kit === 0);
  const { land, kit } = mindOf(w, slot);
  if (bare) buildOn(w, slot, bare);
  else if (posts.length >= land) {
    const plain = posts.sort((a, b) => a.kit - b.kit || a.id - b.id)[0];
    // Save up for the best kit the stores can hold rather than climb one kit at a time.
    if (plain && affordableKit(w, slot, plain.kit)?.id === bestKitFor(kit, capOf(w, slot)).id) buildOn(w, slot, plain);
  }
};

const fightFor = async (w: World, slot: number, { site, entry, moves, shields, expected }: Choice): Promise<boolean> => {
  const camp = site.kind === "wild";
  const { yard } = camp ? { yard: undefined } : scout(w, slot, site);
  // Aimed last, so an unsteady hand never puts a drop back on a building.
  const plan = yard ? aimPlan(byHand(entry.plan, random), yard.buildingdata, yard.buildinghealthdata, site.kind)
    : site.damage ? aimPlan(entry.plan, buildings(site), site.health, "wild") : entry.plan;
  const before = site.damage;
  try {
    await attackWithPlan(w, slot, site, plan, moves, shields);
  } catch (error) {
    if (!isRefusal(error)) throw error;
    remember(w, slot, site);
    return false;
  }
  if (site.damage - before < expected * 0.4) remember(w, slot, site);
  return true;
};

const remember = (w: World, slot: number, site: Site): void => {
  const seat = w.seats[slot]!;
  const kept = Object.entries(seat.beaten ?? {}).filter(([, until]) => until > w.now);
  seat.beaten = { ...Object.fromEntries(kept), [site.id]: w.now + LESSON };
};

/** What a player in this seat would do on one visit. The caller decides who plays like this. True if it attacked. */
export async function playVisit(w: World, slot: number, raid = false): Promise<boolean> {
  if (combatantBusy(w, slot)) return false;
  const home = w.sites[w.seats[slot]!.home]!;
  for (const site of [home, ...territory(w, slot)]) {
    if (site.damage && !site.repairs && Object.keys(site.health).length) attempt(() => startRepairs(w, site));
  }
  const budget = dominionDailyBudget(w.startsAt, w.now, w.seats[slot]!.usage);
  if (!budget) return false;
  pickChampion(w, slot);
  loadBunkers(w, slot);
  improveLand(w, slot);
  const plans = budget.attacksLeft ? planAttacks(w, slot, raid) : { wishes: [], gooWorth: 0 };
  const attacked = !!plans.now && await fightFor(w, slot, plans.now);
  claimLand(w, slot);
  recruitArmy(w, slot, plans);
  return attacked;
}

/** One visit of a bot, with at most one attack. True if it made it. */
export const botTurn = async (w: World, slot: number, raid: boolean): Promise<boolean> =>
  !isHuman(w, slot) && playVisit(w, slot, raid);
