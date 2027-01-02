import { hatchCost, housingSpace, isInfernoMonster } from "../../game-data/monsterCatalogue.js";
import { ClientSafeError } from "../../middleware/clientSafeError.js";
import { bunkerPutty, readBunker } from "../yard/bunker.js";
import { housedIn, juice, ownYards, rosterOf } from "./armies.js";
import type { Plans } from "./botChoice.js";
import { setGarrison } from "./bunker.js";
import { armyView, hatch } from "./economy.js";
import { garrisonPlan, type GarrisonOrder } from "./layout.js";
import { buildings, combatantBusy, economySources, isHuman, PracticeRefusal, type World } from "./world.js";
import { housingUse, LEVELS } from "./yardArmy.js";

/** A rule of the game said no, as it can to any player. The bot goes on with something else. */
export const isRefusal = (error: unknown): boolean =>
  error instanceof PracticeRefusal || error instanceof ClientSafeError || error instanceof RangeError;

/** Do it if the rules allow. */
export const attempt = (order: () => void): boolean => {
  try {
    order();
    return true;
  } catch (error) {
    if (!isRefusal(error)) throw error;
    return false;
  }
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
    const putty = bunkerPutty(monster, 1, { [monster]: LEVELS[monster]! });
    const add = Math.min(count, e.housed[monster] ?? 0, Math.floor(e.resources.r3 / putty));
    if (add > 0) attempt(() => setGarrison(w, slot, w.sites[home]!, id, monster, loaded + add));
  }
};

/** While it saves for a conquest, a bot spends this share of its Goo on armies. */
const ARMY_SHARE = 0.4;

/**
 * Hatch what the next attacks and the home bunkers still need, from the bot's
 * own Goo. For each yard it takes the attack that pays best after the Goo for
 * the monsters still missing, so leftovers of earlier armies are used up. Bots hatch at home only, and move monsters to an outpost before an
 * attack from there.
 */
export const recruitArmy = (w: World, slot: number, { wishes, gooWorth, saving }: Omit<Plans, "now">): void => {
  const e = w.seats[slot]!.economy;
  const army = armyView(e, economySources(w, slot));
  let goo = Math.max(e.resources.r4 * ARMY_SHARE, e.resources.r4 - saving);
  const spare = rosterOf(ownYards(w, slot).map((site) => ({ cell: site.id, housed: { ...housedIn(w, site) } })));
  const hatching: Record<string, number> = {};
  for (const { id, count } of army.queue) hatching[id] = (hatching[id] ?? 0) + count;
  for (const [id, count] of Object.entries(hatching)) spare[id] = (spare[id] ?? 0) + count;
  let room = army.capacity - army.used - housingUse(hatching);
  const orders = new Map<string, number>();
  const order = (id: string, count: number): void => {
    room -= count * housingSpace(id, LEVELS[id]!)!;
    goo -= count * hatchCost(id, LEVELS[id]!)!;
    orders.set(id, (orders.get(id) ?? 0) + count);
  };
  // Defenders leave housing again as soon as they are in the bunkers, as many at a time as fit.
  for (const { monster, count } of missingDefenders(w, slot)) {
    const add = Math.min(count - (e.housed[monster] ?? 0) - (hatching[monster] ?? 0), Math.floor(room / housingSpace(monster, LEVELS[monster]!)!),
      Math.floor(goo / hatchCost(monster, LEVELS[monster]!)!));
    spare[monster] = Math.max(0, (spare[monster] ?? 0) - count);
    if (add > 0) order(monster, add);
  }
  // Whole armies only. Half of one would fill the housing and attack nothing.
  let picked = 0;
  let crowded = false;
  for (const attacks of wishes) {
    let best: { needs: Readonly<Record<string, number>>; missing: (readonly [string, number])[]; value: number } | undefined;
    for (const { entry: { needs }, value } of attacks) {
      const missing = Object.entries(needs.monsters).map(([id, count]) => [id, Math.max(0, count - (spare[id] ?? 0))] as const);
      const space = missing.reduce((sum, [id, count]) => sum + count * housingSpace(id, LEVELS[id]!)!, 0);
      const cost = missing.reduce((sum, [id, count]) => sum + count * hatchCost(id, LEVELS[id]!)!, 0);
      if (space > room) crowded = true;
      if (space > room || cost > goo) continue;
      const left = value - cost * gooWorth;
      if (left > 0 && (!best || left > best.value)) best = { needs: needs.monsters, missing, value: left };
    }
    if (!best) continue;
    picked++;
    for (const [id, count] of Object.entries(best.needs)) spare[id] = Math.max(0, (spare[id] ?? 0) - count);
    for (const [id, count] of best.missing) if (count) order(id, count);
  }
  // Leftovers that fit no attack are in the way: turn them into Goo, and hatch in their place next time.
  if (crowded && !picked && !army.queue.length) {
    const home = w.sites[w.seats[slot]!.home]!;
    const left = Object.entries(e.housed).filter(([id, count]) => count > 0 && !isInfernoMonster(id));
    if (left.length) attempt(() => juice(w, slot, home, Object.fromEntries(left)));
  }
  for (const [id, count] of orders) attempt(() => hatch(e, id, count, w.now, economySources(w, slot), true));
};
