import { STARTER_KITS } from "../../game-data/starterKits.js";
import { KRALLEN_TYPE } from "../../game-data/events/eventRewards.js";
import { hatchCost, housingSpace, INFERNO_LISTED_MONSTERS, maxTrainingLevel } from "../../game-data/monsterCatalogue.js";
import { championByType, flingCost, flingRoomAt } from "../../game-rules/combat/index.js";
import { ClientSafeError } from "../../middleware/clientSafeError.js";
import { RESOURCE_KEYS } from "../base/economy/resourceBudget.js";
import { bunkerPutty, readBunker } from "../yard/bunker.js";
import { TAKEOVER_DAMAGE } from "../maproom/v2/takeoverRules.js";
import { CHAMPION_STATUS, entryOf, maxHealthOf, statusOf } from "../yard/champion.js";
import { attackSources, bestFlinger, freeRoom, housedIn, moveMonsters, ownYards, rosterOf, yardsReaching } from "./armies.js";
import { armyView, hatch } from "./economy.js";
import { setGarrison } from "./bunker.js";
import { fight } from "./fight.js";
import { garrisonPlan, practiceDropPoints, type GarrisonOrder } from "./layout.js";
import { buildKit, capture } from "./play.js";
import type { Drop } from "./practiceTypes.js";
import { DAY, HOUR, dominionDailyBudget } from "./rules.js";
import { LEVELS } from "./yardArmy.js";
import {
  buildings, canClaim, combatantBusy, economySources, distance, isHuman, price, PracticeRefusal, reachOf, SIZE, siteAt, startRepairs, territory, yardUnderAttack,
  type Site, type World,
} from "./world.js";

interface Troop {
  readonly id: string;
  readonly count: number;
}

interface Strategy {
  readonly recruits: readonly Troop[];
  readonly prefers: Site["kind"];
  readonly maxKit: number;
  readonly flank: boolean;
}

/** Inferno monsters hatched before they were taken off the roster. They still fight, and free their housing. */
const veterans = (housed: Readonly<Record<string, number>>): Troop[] =>
  Object.keys(housed).filter(id => INFERNO_LISTED_MONSTERS.some(monster => monster.id === id)).map(id => ({ id, count: 5 }));

const OPENING: readonly Troop[] = [{ id: "C12", count: 14 }];
const STRATEGIES: readonly Strategy[] = [
  // Tower hunters push behind the D.A.V.E.s while Eye-ra opens walls.
  { prefers: "outpost", maxKit: 3, flank: false,
    recruits: [{ id: "C12", count: 7 }, { id: "C5", count: 5 }, { id: "C11", count: 6 }] },
  // Fliers approach from another side while Vorgs heal the first wave.
  { prefers: "wild", maxKit: 2, flank: true,
    recruits: [{ id: "C12", count: 6 }, { id: "C14", count: 8 }, { id: "C16", count: 3 }] },
  // Burrowers and resource hunters look for a second route into the yard.
  { prefers: "main", maxKit: 1, flank: true,
    recruits: [{ id: "C12", count: 6 }, { id: "C13", count: 8 }, { id: "C9", count: 8 }] },
  // Infantry distracts the towers, with Crabatrons coming in behind to break them.
  { prefers: "outpost", maxKit: 2, flank: false,
    recruits: [{ id: "C12", count: 7 }, { id: "C6", count: 10 }, { id: "C10", count: 10 }] },
];

const strategyOf = (slot: number): Strategy => STRATEGIES[slot % STRATEGIES.length]!;
const dayOne = (w: World): boolean => w.now < w.startsAt + DAY;
const isLocalRaid = (w: World, raid: boolean): boolean => raid && !w.shared;
const isOpeningRaid = (w: World, raid: boolean): boolean =>
  isLocalRaid(w, raid) && w.now < w.startsAt + DAY + HOUR;
const canSkip = (error: unknown): boolean =>
  error instanceof PracticeRefusal || error instanceof ClientSafeError || error instanceof RangeError;

/** Choose only from sites the bot could attack with its own flingers. */
export const chooseBotTarget = (w: World, slot: number, raid: boolean): Site | undefined => {
  const home = w.seats[slot]!.home;
  const reach = reachOf(w, slot);
  const localRaid = isLocalRaid(w, raid);
  const priority = (site: Site): number => {
    if (site.kind === "wild" && site.id === home + 1) return -50;
    if (!w.shared && site.owner !== null && isHuman(w, site.owner)) {
      if (!localRaid) return 50;
      const homeFirst = (w.now - w.startsAt) % DAY < 12 * HOUR;
      return (site.kind === "main") === homeFirst ? -100 : -90;
    }
    const preferred = strategyOf(slot).prefers === site.kind ? -6 : 0;
    return distance(site.id, home) - site.damage / 20 + preferred + (site.kind === "main" ? 5 : 0);
  };
  const target = Object.values(w.sites)
    .filter((site) => site.owner !== slot && reach(site.id) && site.shield <= w.now &&
      !yardUnderAttack(w, site.id) && (site.owner === null || !combatantBusy(w, site.owner)) &&
      site.damage < TAKEOVER_DAMAGE && (site.kind === "wild" || !dayOne(w)))
    .sort((a, b) => priority(a) - priority(b) || a.id - b.id)[0];
  if (target || localRaid) return target;

  // Use pristine camps only when none of the normal sites are available.
  // In particular, map density should not change opening camp or raid priorities.
  let closest: Site | undefined;
  let closestDistance = Infinity;
  for (let id = 0; id < SIZE * SIZE; id++) {
    if (w.sites[id] || !reach(id)) continue;
    const near = distance(id, home);
    if (near >= closestDistance) continue;
    const camp = siteAt(w, id);
    if (camp) {
      closest = camp;
      closestDistance = near;
    }
  }
  return closest;
};

/** Everything the player houses, in whichever yard. */
const allHoused = (w: World, slot: number): Record<string, number> =>
  rosterOf(ownYards(w, slot).map((site) => ({ cell: site.id, housed: housedIn(w, site) })));

const rosterFor = (w: World, slot: number, raid: boolean): readonly Troop[] =>
  dayOne(w) || isOpeningRaid(w, raid) ? OPENING : [...strategyOf(slot).recruits, ...veterans(allHoused(w, slot))];

/**
 * Bring the troops for this attack into yards whose Flinger reaches the target,
 * as a player moves monsters by hand: only between own yards, and only while
 * the Housing there has room.
 */
export const gatherBotArmy = (w: World, slot: number, target: Site, raid: boolean): void => {
  const near = yardsReaching(w, slot)(target.id);
  const far = ownYards(w, slot).filter((site) => !near.includes(site));
  if (!far.length) return;
  for (const { id, count } of rosterFor(w, slot, raid)) {
    const space = housingSpace(id, maxTrainingLevel(id))!;
    let missing = count - near.reduce((sum, site) => sum + (housedIn(w, site)[id] ?? 0), 0);
    for (const from of far) {
      for (const to of near) {
        const moved = Math.min(missing, housedIn(w, from)[id] ?? 0, Math.floor(freeRoom(w, to) / space));
        if (moved <= 0) continue;
        moveMonsters(w, slot, from, to, { [id]: moved });
        missing -= moved;
      }
    }
  }
};

/** Use the same drop suggestions available when a player scouts the selected yard. */
export const planBotDrops = (w: World, slot: number, target: Site, raid: boolean): Drop[] => {
  const seat = w.seats[slot]!;
  const strategy = strategyOf(slot);
  const opening = dayOne(w) || isOpeningRaid(w, raid);
  const sources = attackSources(w, slot, target.id);
  const housed = rosterOf(sources);
  const room = flingRoomAt(bestFlinger(w, sources));
  const layout = buildings(target);
  const side = slot + target.hits.length;
  const drops: Drop[] = [];

  for (const { id, count } of rosterFor(w, slot, raid)) {
    const ready = Math.min(count, housed[id] ?? 0, Math.floor(room / flingCost({ monsters: { [id]: 1 } }, LEVELS)));
    if (ready === 0) continue;
    const points = practiceDropPoints(layout, { monsters: { [id]: ready } }, { [id]: maxTrainingLevel(id) }, target.health, target.kind);
    const point = points[(side + (strategy.flank ? 2 * drops.length : 0)) % points.length];
    if (point) drops.push({ id, count: ready, ...point, at: 14 * drops.length });
  }

  // Focus the reliable opening on troops. When contesting player territory,
  // send the regular champion after the lead troop has drawn tower fire.
  if (!opening && target.kind !== "wild" && drops.length > 0) {
    const champion = seat.economy.champion.find((row) => {
      const entry = entryOf(row);
      return entry && row.t !== KRALLEN_TYPE && statusOf(row) === CHAMPION_STATUS.ACTIVE && row.hp > maxHealthOf(row, entry) / 2;
    });
    const id = champion && championByType(champion.t);
    if (champion && id) {
      const { t, l, hp } = champion;
      const points = practiceDropPoints(layout, { monsters: {}, champion: { t, l, hp } }, undefined, target.health, target.kind);
      const point = points[side % points.length];
      if (point) drops.push({ id, count: 1, ...point, at: 35 });
    }
  }
  return drops.sort((a, b) => (a.at ?? 0) - (b.at ?? 0));
};

const canPayTakeover = (w: World, slot: number, site: Site): boolean => {
  const cost = price(w, slot, site);
  return RESOURCE_KEYS.every((key) => w.seats[slot]!.economy.resources[key] >= cost);
};

const buildBotKit = (w: World, slot: number, site: Site): void => {
  const { resources } = w.seats[slot]!.economy;
  const max = dayOne(w) ? 1 : strategyOf(slot).maxKit;
  const kit = STARTER_KITS.findLast(({ id, resources: cost }) =>
    id <= max && id > site.kit && resources.r1 >= cost.r1 && resources.r2 >= cost.r2 && resources.r3 >= cost.r3);
  // A garrison left in its bunkers stops the kit. The outpost then stays as it is.
  try { if (kit) buildKit(w, slot, site, kit.id); } catch (error) { if (!canSkip(error)) throw error; }
};

export const claimAndBuild = (w: World, slot: number, site: Site): void => {
  capture(w, slot, site);
  buildBotKit(w, slot, site);
};

/** Defenders still missing from the home bunkers. */
const missingDefenders = (w: World, slot: number): (GarrisonOrder & { loaded: number })[] => {
  const home = w.sites[w.seats[slot]!.home]!;
  const yard = buildings(home);
  return garrisonPlan(yard, home.seed).flatMap((order) => {
    const bunker = Object.values(yard).find(({ id }) => id === order.id);
    const loaded = readBunker(bunker)[order.monster] ?? 0;
    return loaded < order.count ? [{ ...order, count: order.count - loaded, loaded }] : [];
  });
};

/** Move hatched defenders from housing into the home bunkers, for the Putty and under the rules a player has. */
export const loadBunkers = (w: World, slot: number): void => {
  if (isHuman(w, slot) || combatantBusy(w, slot)) return;
  const { home, economy: e } = w.seats[slot]!;
  for (const { id, monster, count, loaded } of missingDefenders(w, slot)) {
    const putty = bunkerPutty(monster, 1, { [monster]: maxTrainingLevel(monster) });
    const add = Math.min(count, e.housed[monster] ?? 0, Math.floor(e.resources.r3 / putty));
    if (add <= 0) continue;
    try { setGarrison(w, slot, w.sites[home]!, id, monster, loaded + add); } catch (error) { if (!canSkip(error)) throw error; }
  }
};

/**
 * Refill the army and the home bunkers from the bot's own Goo. The army has
 * first call on the Goo. The defenders hatch first, and the army takes their
 * room in housing once they are loaded. Bots hatch at home only.
 */
export const recruitBotArmy = (w: World, slot: number): void => {
  const e = w.seats[slot]!.economy;
  const army = armyView(e, economySources(w, slot));
  const owned = allHoused(w, slot);
  if (army.queue.length > 0) return;

  // Keep a million Goo available for an ordinary camp takeover.
  let goo = Math.max(0, e.resources.r4 - 1_000_000);
  const plan = (orders: readonly Troop[]): Troop[] => {
    let room = army.capacity - army.used;
    return orders.flatMap(({ id, count }) => {
      const level = maxTrainingLevel(id);
      const cost = hatchCost(id, level)!;
      const space = housingSpace(id, level)!;
      const add = Math.min(count, Math.floor(room / space), Math.floor(goo / cost));
      if (add <= 0) return [];
      room -= add * space;
      goo -= add * cost;
      return [{ id, count: add }];
    });
  };
  const troops = plan((dayOne(w) ? OPENING : strategyOf(slot).recruits)
    .map(({ id, count }) => ({ id, count: count - (owned[id] ?? 0) })));
  const defenders = plan(missingDefenders(w, slot)
    .map(({ monster, count }) => ({ id: monster, count: count - (army.housed[monster] ?? 0) })));
  for (const { id, count } of [...defenders, ...troops]) {
    hatch(e, id, count, w.now, economySources(w, slot), true);
  }
};

/** One battle per turn. Bots pay the same resources and obey the same attack rules as players. */
export async function botTurn(w: World, slot: number, raid: boolean): Promise<void> {
  if (isHuman(w, slot) || combatantBusy(w, slot)) return;
  const seat = w.seats[slot]!;
  const home = w.sites[seat.home]!;
  const posts = territory(w, slot);
  for (const site of [home, ...posts]) {
    if (site.damage && !site.repairs && Object.keys(site.health).length) {
      try { startRepairs(w, site); } catch (error) { if (!canSkip(error)) throw error; }
    }
  }
  const budget = dominionDailyBudget(w.startsAt, w.now, seat.usage);
  if (!budget) return;
  loadBunkers(w, slot);
  // Fund a bare outpost on a later turn if there was not enough after capture.
  const bare = posts.find((site) => site.kit === 0);
  if (bare) buildBotKit(w, slot, bare);

  const target = budget.attacksLeft ? chooseBotTarget(w, slot, raid) : undefined;
  if (target) gatherBotArmy(w, slot, target, raid);
  const drops = target ? planBotDrops(w, slot, target, raid) : [];
  if (target && drops.length > 0) {
    try {
      await fight(w, slot, target, drops);
      if (canClaim(w, slot, target) && canPayTakeover(w, slot, target)) claimAndBuild(w, slot, target);
    } catch (error) {
      if (!canSkip(error)) throw error;
    }
  }
  recruitBotArmy(w, slot);
}
