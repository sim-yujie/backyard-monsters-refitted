import { STARTER_KITS } from "../../game-data/starterKits.js";
import { KRALLEN_TYPE } from "../../game-data/events/eventRewards.js";
import { hatchCost, housingSpace, maxTrainingLevel } from "../../game-data/monsterCatalogue.js";
import { championByType } from "../../game-rules/combat/index.js";
import { ClientSafeError } from "../../middleware/clientSafeError.js";
import { RESOURCE_KEYS } from "../base/economy/resourceBudget.js";
import { TAKEOVER_DAMAGE } from "../maproom/v2/takeoverRules.js";
import { CHAMPION_STATUS, entryOf, maxHealthOf, statusOf } from "../yard/champion.js";
import { armyView, hatch } from "./economy.js";
import { fight } from "./fight.js";
import { practiceDropPoints } from "./layout.js";
import { buildKit, capture } from "./play.js";
import type { Drop } from "./practiceTypes.js";
import { DAY, HOUR, dominionDailyBudget } from "./rules.js";
import {
  buildings, canClaim, combatantBusy, economySources, distance, isHuman, kitsOf, price, PracticeRefusal, reachOf, SIZE, siteAt, startRepairs, tell, territory, yardUnderAttack,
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

const OPENING: readonly Troop[] = [{ id: "C12", count: 14 }];
const STRATEGIES: readonly Strategy[] = [
  // Tower hunters push behind the D.A.V.E.s while Eye-ra opens walls.
  { prefers: "outpost", maxKit: 3, flank: false,
    recruits: [{ id: "C12", count: 7 }, { id: "C5", count: 5 }, { id: "C11", count: 6 }] },
  // Fliers can approach from another side when the first wave reaches towers.
  { prefers: "wild", maxKit: 2, flank: true,
    recruits: [{ id: "C12", count: 6 }, { id: "C14", count: 8 }, { id: "IC5", count: 5 }] },
  // Burrowers and resource hunters look for a second route into the yard.
  { prefers: "main", maxKit: 1, flank: true,
    recruits: [{ id: "C12", count: 6 }, { id: "C13", count: 8 }, { id: "IC6", count: 5 }] },
  // Infantry distracts the towers, with ranged Inferno support coming in behind.
  { prefers: "outpost", maxKit: 2, flank: false,
    recruits: [{ id: "C12", count: 7 }, { id: "C6", count: 10 }, { id: "IC7", count: 5 }] },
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

/** Use the same drop suggestions available when a player scouts the selected yard. */
export const planBotDrops = (w: World, slot: number, target: Site, raid: boolean): Drop[] => {
  const seat = w.seats[slot]!;
  const strategy = strategyOf(slot);
  const opening = dayOne(w) || isOpeningRaid(w, raid);
  const roster = opening ? OPENING : strategy.recruits;
  const layout = buildings(target);
  const side = slot + target.hits.length;
  const drops: Drop[] = [];

  for (const { id, count } of roster) {
    const ready = Math.min(count, seat.economy.housed[id] ?? 0);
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
  if (kit) buildKit(w, slot, site, kit.id);
};

const claimAndBuild = (w: World, slot: number, site: Site): void => {
  capture(w, slot, site);
  buildBotKit(w, slot, site);
  // Notify only players who could scout the site after the takeover.
  w.seats.forEach((_, recipient) => {
    if (isHuman(w, recipient) && reachOf(w, recipient)(site.id, 2)) {
      tell(w, w.seats[slot]!.alias + " claimed an outpost nearby.", recipient);
    }
  });
};

export const recruitBotArmy = (w: World, slot: number): void => {
  const kits = kitsOf(w, slot);
  const e = w.seats[slot]!.economy;
  const army = armyView(e, kits.length, kits, economySources(w, slot));
  if (army.queue.length > 0) return;

  let room = army.capacity - army.used;
  const troops = dayOne(w) ? OPENING : strategyOf(slot).recruits;
  for (const { id, count } of troops) {
    const level = maxTrainingLevel(id);
    const cost = hatchCost(id, level)!;
    const space = housingSpace(id, level)!;
    const missing = count - (army.housed[id] ?? 0);
    // Keep a million Goo available for an ordinary camp takeover.
    const available = Math.max(0, e.resources.r4 - 1_000_000);
    const add = Math.min(missing, Math.floor(room / space), Math.floor(available / cost));
    if (add <= 0) continue;
    hatch(e, id, add, w.now, kits.length, kits, economySources(w, slot));
    room -= add * space;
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
  // Fund a bare outpost on a later turn if there was not enough after capture.
  const bare = posts.find((site) => site.kit === 0);
  if (bare) buildBotKit(w, slot, bare);

  const target = budget.attacksLeft ? chooseBotTarget(w, slot, raid) : undefined;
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
