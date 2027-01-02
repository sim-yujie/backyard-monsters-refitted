import { BaseType } from "../../enums/Base.js";
import { isInfernoMonster } from "../../game-data/monsterCatalogue.js";
import { MAX_MAIN_YARD_RANGE, outpostRange } from "../../game-rules/maproom/range.js";
import type { JsonObject } from "../../types/JsonObject.js";
import { housingLossOf, type HousingLoss } from "../base/combat/housingLoss.js";
import { gaveAny, isShieldUp, spendOrder } from "../maproom/v2/spendOrder.js";
import { planBatchTransfer } from "../monsters/transferBatch.js";
import { takeFlung, type Counts } from "../yard/attackRoster.js";
import { creditResources } from "../yard/credit.js";
import { HATCHERY_TYPE, type HatcheryTarget } from "../yard/hatchery.js";
import { planJuice, type JuiceReport } from "../yard/juice.js";
import { readHoused } from "../yard/production.js";
import { homeMonsters, setHomeMonsters } from "./economy.js";
import type { YardArmy } from "./practiceTypes.js";
import {
  ACADEMY, advanceHatching, homeYard, housingRoom, housingUse, isHatching, LEVELS, orderHatching, yardProduction,
  type ArmyYard, type HatchOrder, type HatchResults,
} from "./yardArmy.js";
import { buildings, capOf, distance, refuse, territory, yardUnderAttack, type Seat, type Site, type World } from "./world.js";

/**
 * Armies per yard, as in Map Room 2. Monsters live, hatch and are lost in the
 * yard they are in, and only the yards whose own Flinger reaches a target can
 * send theirs. The home yard's army is on the seat's economy, an outpost's on
 * its site.
 */

const FLINGER_TYPE = 5;
/** Home Flingers are always complete. */
export const HOME_FLINGER = 4;

export const homeOf = (w: World, slot: number): Site => w.sites[w.seats[slot]!.home]!;
/** The home yard first, then the outposts by cell. */
export const ownYards = (w: World, slot: number): Site[] => [homeOf(w, slot), ...territory(w, slot)];

const armyYard = (site: Site): ArmyYard => site.kind === "main"
  ? homeYard({ buildingdata: site.buildings, buildinghealthdata: site.health })
  : { type: BaseType.OUTPOST, buildingdata: site.buildings ?? {}, buildinghealthdata: site.health };

const monstersIn = (w: World, site: Site): JsonObject =>
  site.kind === "main" ? homeMonsters(w.seats[site.owner!]!.economy) : site.monsters ?? {};

const setMonsters = (w: World, site: Site, monsters: JsonObject): void => {
  if (site.kind === "main") setHomeMonsters(w.seats[site.owner!]!.economy, monsters);
  else site.monsters = monsters;
};

export const housedIn = (w: World, site: Site): Counts =>
  site.kind === "main" ? w.seats[site.owner!]!.economy.housed : readHoused(site.monsters);

export const setHoused = (w: World, site: Site, housed: Readonly<Counts>): void => {
  const kept = Object.fromEntries(Object.entries(housed).filter(([, count]) => count > 0));
  if (site.kind === "main") w.seats[site.owner!]!.economy.housed = kept;
  else site.monsters = { ...site.monsters, housed: kept };
};

/** The Housing that works in the yard now. */
export const housingOf = (site: Site): number => housingRoom(armyYard(site));

/** Free Housing in the yard, below zero while it is over capacity. */
export const freeRoom = (w: World, site: Site): number => housingOf(site) - housingUse(housedIn(w, site));

const addTo = (total: Counts, counts: Readonly<Counts>): Counts => {
  for (const [id, count] of Object.entries(counts)) total[id] = (total[id] ?? 0) + count;
  return total;
};

// Reach and attacks

export const flingerOf = (site: Site): number => site.kind === "main" ? HOME_FLINGER
  : Object.values(site.buildings ?? {}).find(({ t }) => t === FLINGER_TYPE)?.l ?? 0;
export const flingRange = (site: Site): number => site.kind === "main" ? MAX_MAIN_YARD_RANGE : outpostRange(flingerOf(site));

/** The order an attack takes monsters in: home, unprotected outposts, protected ones. */
const inSpendOrder = (w: World, slot: number, yards: readonly Site[]): Site[] =>
  spendOrder(yards, ({ id }) => String(id), String(w.seats[slot]!.home), (id) => isShieldUp(w.sites[Number(id)]?.shield, w.now));

/** The player's yards whose own Flinger reaches a cell, in spending order. Reads the yards once for many cells. */
export const yardsReaching = (w: World, slot: number): ((cell: number) => Site[]) => {
  const yards = inSpendOrder(w, slot, ownYards(w, slot)).map((site) => ({ site, range: flingRange(site) }));
  return (cell) => yards.filter(({ site, range }) => distance(site.id, cell) <= range).map(({ site }) => site);
};

/** What one yard can give to an attack. */
export interface AttackSource {
  cell: number;
  /** Housed when the attack opened. Monsters that hatch later stay home. */
  housed: Counts;
}

/** The yards an attack on this cell flings from. `keep` leaves protected outposts, and their shields, alone. */
export const attackSources = (w: World, slot: number, cell: number, shields?: "keep"): AttackSource[] =>
  yardsReaching(w, slot)(cell)
    // A yard under attack sends nothing until its battle ends.
    .filter((site) => !yardUnderAttack(w, site.id))
    .filter((site) => shields !== "keep" || site.kind === "main" || !isShieldUp(site.shield, w.now))
    .map((site) => ({ cell: site.id, housed: { ...housedIn(w, site) } }));

export const rosterOf = (sources: readonly AttackSource[]): Counts =>
  sources.reduce((total, { housed }) => addTo(total, housed), {} as Counts);

/** The best Flinger among the yards in the attack, or the home one if none is in it. */
export const bestFlinger = (w: World, sources: readonly AttackSource[]): number =>
  sources.length ? Math.max(...sources.map(({ cell }) => flingerOf(w.sites[cell]!))) : HOME_FLINGER;

const ownSource = (w: World, slot: number, cell: number): Site | undefined => {
  const site = w.sites[cell];
  return site?.owner === slot ? site : undefined;
};

/** Whether the yards still hold everything the attack was opened with. */
export const sourcesHold = (w: World, slot: number, sources: readonly AttackSource[], roster: Readonly<Counts>): boolean => {
  const held = rosterOf(sources.flatMap(({ cell, housed }) => {
    const site = ownSource(w, slot, cell);
    if (!site || yardUnderAttack(w, cell)) return [];
    const now = housedIn(w, site);
    return [{ cell, housed: Object.fromEntries(Object.entries(housed).map(([id, count]) => [id, Math.min(count, now[id] ?? 0)])) }];
  }));
  return Object.entries(roster).every(([id, count]) => (held[id] ?? 0) >= count);
};

/** Take the flung monsters from the yards. An outpost gives up its protection only if it sent any. */
export function spendArmy(w: World, slot: number, sources: readonly AttackSource[], flung: Readonly<Counts>): void {
  const sites = inSpendOrder(w, slot, sources.flatMap(({ cell }) => ownSource(w, slot, cell) ?? []));
  const { taken } = takeFlung(
    sites.map((site) => ({ baseid: String(site.id), housed: housedIn(w, site) })), flung,
    Object.fromEntries(sources.map(({ cell, housed }) => [String(cell), housed])),
  );
  for (const site of sites) {
    const gave = taken[String(site.id)];
    if (!gaveAny(gave)) continue;
    setHoused(w, site, addTo({ ...housedIn(w, site) }, Object.fromEntries(Object.entries(gave!).map(([id, count]) => [id, -count]))));
    site.shield = 0;
  }
}

/** Monsters lost with the Housing that fell between two health maps, and the overflow. Call before the yard takes its new buildings. */
export function loseHousing(w: World, site: Site, before: Readonly<Record<string, number>>, after: Readonly<Record<string, number>>): HousingLoss | null {
  const loss = housingLossOf({
    buildingdata: buildings(site), before, after, housed: housedIn(w, site), levels: LEVELS, expansion: false,
  });
  if (loss) setHoused(w, site, loss.housed);
  return loss;
}

// Orders

export interface MonsterMove { from: number; to: number; moved: Readonly<Counts> }

/**
 * Move housed monsters between own yards: free and instant, with an outpost at
 * one end and room at the destination. One bad pair refuses them all.
 */
export function moveBatch(w: World, slot: number, moves: readonly MonsterMove[]): void {
  const yards = new Map([...new Set(moves.flatMap(({ from, to }) => [from, to]))].map((cell) => {
    const site = w.sites[cell];
    if (site?.owner !== slot || site.kind === "wild") return refuse("Choose your own yards.");
    if (yardUnderAttack(w, cell)) return refuse("Monsters can’t move while a yard is under attack.");
    return [String(cell), {
      baseid: String(cell), type: site.kind === "main" ? BaseType.MAIN : BaseType.OUTPOST,
      stored: { housed: housedIn(w, site) }, capacity: housingOf(site),
    }] as const;
  }));
  const pairs = moves.map(({ from, to, moved }) => ({ from: String(from), to: String(to), moved }));
  const verdict = planBatchTransfer({ yards, pairs, monsterLevels: { ...LEVELS } });
  if (!verdict.ok) return refuse(verdict.message.charAt(0).toUpperCase() + verdict.message.slice(1));
  for (const [cell, housed] of Object.entries(verdict.housed)) setHoused(w, w.sites[Number(cell)]!, housed);
}

export const moveMonsters = (w: World, slot: number, from: Site, to: Site, moved: Readonly<Counts>): void =>
  moveBatch(w, slot, [{ from: from.id, to: to.id, moved }]);

/** One hatching order for any own yard, paid from the player's one Goo balance. */
export function orderAt(
  w: World, slot: number, site: Site, order: HatchOrder & { hatchery?: HatcheryTarget; remote?: boolean },
): HatchResults {
  if (site.owner !== slot || site.kind === "wild") refuse("Choose your own yard.");
  const { monsters, ...results } = orderHatching(w.seats[slot]!.economy, {
    yard: armyYard(site), monsters: monstersIn(w, site), home: armyYard(homeOf(w, slot)),
    cap: capOf(w, slot), now: w.now, hatchery: order.hatchery, remote: order.remote,
  }, order);
  if (order.kind !== "hatch-preset-save") setMonsters(w, site, monsters);
  return results;
}

/** Hand waiting stacks to Hatcheries that were just built, and house what now has room. */
export const wakeHatcheries = (w: World, site: Site): void => {
  const monsters = monstersIn(w, site);
  if (isHatching(monsters)) setMonsters(w, site, advanceHatching(armyYard(site), monsters, w.now, w.now));
};

/** Turn housed monsters into Goo at the yard's own Juicer. */
export function juice(w: World, slot: number, site: Site, wanted: Readonly<Counts>): Pick<JuiceReport, "juiced" | "goo" | "lost" | "rate"> {
  if (site.owner !== slot || site.kind === "wild") refuse("Choose your own yard.");
  if (Object.keys(wanted).some(isInfernoMonster)) refuse("Inferno monsters can’t be juiced in Dominion.");
  if (Object.values(wanted).some((count) => !Number.isSafeInteger(count) || count < 1)) refuse("Choose a whole number of monsters.");
  const e = w.seats[slot]!.economy;
  const yard = armyYard(site);
  const plan = planJuice({
    ...yard, monsters: { housed: housedIn(w, site) }, academy: ACADEMY, resources: e.resources as unknown as JsonObject,
    ...{ poolCap: capOf(w, slot) },
  }, wanted);
  setHoused(w, site, readHoused(plan.slices.monsters));
  creditResources(e, plan.credit, capOf(w, slot));
  const { juiced, goo, lost, rate } = plan.report;
  return { juiced, goo, lost, rate };
}

/** Hatch in a player's outposts. The home yard hatches in `settle`. Pass the yards before their repairs advance. */
export function hatchInOutposts(posts: readonly Site[], from: number, to: number): void {
  for (const post of posts) {
    if (isHatching(post.monsters)) post.monsters = advanceHatching(armyYard(post), post.monsters!, from, to);
  }
}

export const armiesView = (w: World, slot: number): YardArmy[] => ownYards(w, slot).map((site) => {
  const yard = armyYard(site);
  const housed = housedIn(w, site);
  return {
    cell: site.id, kind: site.kind === "main" ? "main" : "outpost",
    housed: { ...housed }, capacity: housingRoom(yard), used: housingUse(housed),
    flinger: flingerOf(site), range: flingRange(site), shieldUntil: site.shield, underAttack: !!yardUnderAttack(w, site.id),
    ...yardProduction(yard, monstersIn(w, site), w.now),
  };
});

// Worlds stored with one pooled army

/** The pooled army as it was before the split. Server only, to repair a mistake with. */
export interface PooledArmies {
  at: number;
  seats: { housed: Counts; monsters: JsonObject }[];
}

/** The pool numbered the home Hatcheries 1 to 5. Give the queue their building ids, and lose nothing if one is missing. */
function renumberHatcheries(monsters: JsonObject, yard: ArmyYard): JsonObject {
  if (!Array.isArray(monsters.hid)) return monsters;
  const ids = Object.entries(yard.buildingdata).filter(([, { t }]) => t === HATCHERY_TYPE)
    .map(([key, { id }]) => Number(id ?? key)).sort((a, b) => a - b);
  const lines = (monsters.hid as number[]).map((old, index) => ({
    id: ids[old - 1], line: (monsters.h as [string, number, unknown[]?, number?][])[index]!, stage: (monsters.hstage as number[])[index]!,
  }));
  const kept = lines.filter(({ id }) => id !== undefined);
  const homeless = lines.filter(({ id, line: [monster] }) => id === undefined && monster !== "")
    .map(({ line: [monster, , , level] }) => [monster, 1, level]);
  return {
    ...monsters, hid: kept.map(({ id }) => id), h: kept.map(({ line }) => line), hstage: kept.map(({ stage }) => stage),
    hcount: kept.length, hcc: [...homeless, ...(monsters.hcc as unknown[] | undefined ?? [])],
  };
}

/** Fill the home yard, then outposts with room. What fits nowhere stays at home, over capacity. */
function splitPool(w: World, seat: Seat, slot: number): void {
  const [home, ...posts] = ownYards(w, slot) as [Site, ...Site[]];
  const { housed } = seat.economy;
  const left: Counts = { ...housed };
  // The biggest monsters first, so that they pack best.
  const ids = Object.keys(left).sort((a, b) => housingUse({ [b]: 1 }) - housingUse({ [a]: 1 }) || a.localeCompare(b));
  const fill = (site: Site): Counts => {
    let room = housingRoom(armyYard(site));
    const placed: Counts = {};
    for (const id of ids) {
      const space = housingUse({ [id]: 1 });
      const count = space > 0 ? Math.min(left[id]!, Math.floor(room / space)) : 0;
      if (count <= 0) continue;
      placed[id] = count;
      left[id]! -= count;
      room -= count * space;
    }
    return placed;
  };
  const atHome = fill(home);
  for (const post of posts) {
    const placed = fill(post);
    if (gaveAny(placed)) setHoused(w, post, placed);
  }
  setHoused(w, home, addTo(atHome, left));
}

/**
 * Split a stored world's pooled armies by yard, once, before its clock moves.
 * An attack in progress may be paid from any yard: it was opened on the pool.
 */
export function adoptArmies(w: World): void {
  if (w.armyVersion) return;
  w.pooledArmies = {
    at: w.now, seats: w.seats.map(({ economy: { housed, monsters } }) => structuredClone({ housed, monsters })),
  };
  w.seats.forEach((seat, slot) => {
    seat.economy.monsters = renumberHatcheries(seat.economy.monsters, armyYard(homeOf(w, slot)));
    splitPool(w, seat, slot);
    if (seat.combat) seat.combat.sources = ownYards(w, slot).map((site) => ({ cell: site.id, housed: { ...housedIn(w, site) } }));
  });
  w.armyVersion = 1;
}
