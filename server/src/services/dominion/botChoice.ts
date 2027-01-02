import { TAKEOVER_DAMAGE } from "../maproom/v2/takeoverRules.js";
import { RESOURCE_KEYS } from "../base/economy/resourceBudget.js";
import { KRALLEN_TYPE } from "../../game-data/events/eventRewards.js";
import { STARTER_KITS } from "../../game-data/starterKits.js";
import { flingRoomAt } from "../../game-rules/combat/index.js";
import type { YardMove } from "../base/autoAttack/movePlan.js";
import { CHAMPION_STATUS, entryOf, maxHealthOf, statusOf } from "../yard/champion.js";
import type { Counts } from "../yard/attackRoster.js";
import { bestFlinger, housedIn, ownYards, rosterOf, yardsReaching } from "./armies.js";
import { gather } from "./armyMoves.js";
import { CHAMPION_HEALTH_VALUE, POINTS_PER_RESOURCE, type BookEntry } from "./botBook.js";
import { chance } from "./botHours.js";
import { knownAttacks, mindOf, type BotMind } from "./botMind.js";
import { scout } from "./botScout.js";
import { campTarget, type BotTarget } from "./botTargets.js";
import type { Stock } from "./practiceTypes.js";
import { campKeyAt } from "./repeatPlans.js";
import { DAY, dominionDailyBudget, dominionEndsAt, HOUR } from "./rules.js";
import {
  capOf, distance, groundAt, price, reachOf, SIZE, siteAt, territory, waitFor, yardUnderAttack, type Site, type World,
} from "./world.js";

/**
 * Which yard a bot attacks, and with what. Every attack it could make now is
 * put in one measure, points: what the loot scores, what the resources are
 * worth to it today, what the land would bring, less the army, the Catapult
 * and the champion's health. A camp, a bot's yard and a person's yard go
 * through the same sums.
 */

export interface Choice {
  readonly site: Site;
  readonly entry: BookEntry;
  readonly moves: readonly YardMove[];
  /** Leave protected outposts, and their protection, out of the attack. */
  readonly shields: "keep" | undefined;
  readonly value: number;
  /** The damage it counts on. */
  readonly expected: number;
}

/** What one more of each resource is worth to this seat, in points. */
export type Worth = Readonly<Stock>;

/** What a seat knows of itself while it makes up its mind, read once for all the yards it looks at. */
export interface Outlook {
  readonly slot: number;
  readonly mind: BotMind;
  /** Outposts it holds. */
  readonly held: number;
  readonly resources: Readonly<Stock>;
  /** Every monster it houses, in the yards that are not under attack. */
  readonly owned: Readonly<Counts>;
  /** Room left in its stores. */
  readonly room: Readonly<Stock>;
  readonly worth: Worth;
  readonly reach: (cell: number) => boolean;
  /** What it puts aside of each resource for its next conquest. */
  readonly prize: number;
  /** Today's luck in judging yards. */
  readonly luck: number;
}

/** A resource at the brim is worth this share of one it is short of. */
const LEAST_WORTH = 0.15;
/** Goo a seat likes to have for each attack it has left today, up to this many of them. */
const GOO_PER_ATTACK = 400_000;
const ATTACKS_SAVED_FOR = 50;
/** How much more Goo is worth to a seat that has none than to one with enough for its armies. */
const GOO_SHORTAGE = 3;
/** What taking a camp costs of each resource, about. */
const CAMP_PRICE = 6_000_000;

/**
 * The price of the best outpost a seat could ever pay for among the rivals in
 * its reach, whether or not it is protected now: what it saves for. A camp's
 * price if there is none.
 */
const prizeOf = (w: World, slot: number, reach: Outlook["reach"], cap: number): number => {
  let prize = CAMP_PRICE;
  for (const site of Object.values(w.sites)) {
    if (site.kind !== "outpost" || site.owner === slot || !reach(site.id)) continue;
    const cost = price(w, slot, site);
    if (cost > prize && cost + GOO_LEFT <= cap * 0.8) prize = cost;
  }
  return prize;
};

/** The best kit up to this one that the stores can hold the price of. The Regular Kit always fits. */
export const bestKitFor = (most: number, cap: number) =>
  STARTER_KITS.findLast(({ id, resources }) => id === 1 || (id <= most && Math.max(...Object.values(resources)) <= cap))!;

/** What the seat is saving for: to conquer the outpost it has its eye on, and the best kit its storage can hold. */
const savingsGoal = ({ kit }: BotMind, takeover: number, growing: boolean, cap: number, armyGoo: number): Stock => {
  const next = bestKitFor(growing ? 1 : kit, cap);
  const { r1, r2, r3 } = next.resources;
  const goal = { r1: r1 + takeover, r2: r2 + takeover, r3: r3 + takeover, r4: armyGoo + takeover };
  for (const key of RESOURCE_KEYS) goal[key] = Math.min(cap, goal[key]);
  return goal;
};

export const outlookOf = (w: World, slot: number): Outlook => {
  const mind = mindOf(w, slot);
  const held = territory(w, slot).length;
  const cap = capOf(w, slot);
  const attacksLeft = dominionDailyBudget(w.startsAt, w.now, w.seats[slot]!.usage)?.attacksLeft ?? 0;
  const armyGoo = GOO_PER_ATTACK * Math.min(ATTACKS_SAVED_FOR, attacksLeft + 10);
  const reach = reachOf(w, slot);
  const prize = prizeOf(w, slot, reach, cap);
  const goal = savingsGoal(mind, prize, held < mind.land, cap, armyGoo);
  const { resources } = w.seats[slot]!.economy;
  const worth = evenly(0);
  const room = evenly(0);
  for (const key of RESOURCE_KEYS) {
    const missing = Math.min(1, Math.max(0, 1.5 - resources[key] / goal[key]));
    worth[key] = POINTS_PER_RESOURCE * (LEAST_WORTH + (1 - LEAST_WORTH) * missing);
    room[key] = Math.max(0, cap - resources[key]);
  }
  worth.r4 *= 1 + GOO_SHORTAGE * Math.max(0, 1 - resources.r4 / armyGoo);
  const luck = Math.floor(chance(w, "eye", slot, Math.floor((w.now - w.startsAt) / DAY)) * 2 ** 32);
  const owned = rosterOf(ownYards(w, slot).filter(({ id }) => !yardUnderAttack(w, id)).map((site) => ({ cell: site.id, housed: housedIn(w, site) })));
  return { slot, mind, held, resources, owned, worth, room, reach, prize, luck };
};

const evenly = (amount: number): Stock => ({ r1: amount, r2: amount, r3: amount, r4: amount });
const scaled = (loot: Readonly<Stock>, share: number): Stock =>
  ({ r1: loot.r1 * share, r2: loot.r2 * share, r3: loot.r3 * share, r4: loot.r4 * share });

const spend = (amounts: Readonly<Stock>, worth: Worth): number =>
  RESOURCE_KEYS.reduce((total, key) => total + amounts[key] * worth[key], 0);

/** Loot always scores. What does not fit in the stores is worth nothing more. */
const lootValue = (loot: Readonly<Stock>, { room, worth }: Outlook): number =>
  RESOURCE_KEYS.reduce((total, key) => total + loot[key] + Math.min(loot[key], room[key]) * worth[key], 0);

/** What an outpost makes in an hour, all resources together, and the points that go with it. */
const OUTPOST_HOUR = 600_000;
const INCOME_POINTS = 3 / 8;
/** Nobody counts on keeping an outpost longer than this. */
const KEEPS_FOR = 2 * DAY;

/**
 * The share of its outposts a seat counts on keeping. It falls with every one
 * it has to look after, sooner for a weaker player, and later in the season as
 * its armies and stores have grown.
 */
const keeps = (w: World, { land }: BotMind, held: number): number => {
  const gone = (w.now - w.startsAt) / (dominionEndsAt(w.startsAt) - w.startsAt);
  return 1 / (1 + (held / (land * (0.4 + 2.6 * gone))) ** 2);
};

/** What each tile of new ground in reach is worth, in points: more camps to attack. */
const NEW_GROUND = 1_000_000;
const MOST_GROUND = 8;
const newGround = (w: World, slot: number, site: Site): number =>
  NEW_GROUND * Math.min(MOST_GROUND, ...[w.seats[slot]!.home, ...territory(w, slot).map(({ id }) => id)].map((id) => distance(id, site.id)));

/** What a rival loses counts too, in a race for points: this share of it to the best player, and less to one who watches the race less. */
const RIVAL_LOSS = 0.85;

/**
 * What holding the land is worth: the points of what stands on it, its income
 * while it lasts, less the more outposts the seat already looks after, and what
 * its owner loses. Below zero if the takeover costs more.
 */
export const landValue = (w: World, { slot, mind, held, worth }: Outlook, site: Site, points: number): number => {
  const hours = Math.min(KEEPS_FOR, dominionEndsAt(w.startsAt) - w.now) / HOUR;
  const average = RESOURCE_KEYS.reduce((total, key) => total + worth[key], 0) / RESOURCE_KEYS.length;
  const income = OUTPOST_HOUR * hours * (INCOME_POINTS + average) * (1 + Math.max(0, groundAt(site.id, w).height - 100) / 200);
  const loss = site.owner === null ? 0 : (points + income) * RIVAL_LOSS * mind.skill;
  return (points + income + newGround(w, slot, site)) * keeps(w, mind, held) + loss - spend(evenly(price(w, slot, site)), worth);
};

/** Goo a takeover leaves for the next armies. */
const GOO_LEFT = 5_000_000;

export const canPayTakeover = (w: World, slot: number, site: Site): boolean => {
  const cost = price(w, slot, site);
  return RESOURCE_KEYS.every((key) => w.seats[slot]!.economy.resources[key] >= cost + (key === "r4" ? GOO_LEFT : 0));
};

/** Yards this seat may attack now: in its Flingers' reach, open, and not one it has just failed on. */
const openSites = (w: World, { slot, reach }: Outlook): Site[] => {
  const { beaten = {} } = w.seats[slot]!;
  const dayOne = w.now < w.startsAt + DAY;
  const sites: Site[] = [];
  for (let id = 0; id < SIZE * SIZE; id++) {
    if (!reach(id)) continue;
    const site = siteAt(w, id);
    if (!site || site.kind === "main" || site.owner === slot || site.damage >= TAKEOVER_DAMAGE || site.shield > w.now || (beaten[id] ?? 0) > w.now) continue;
    if (site.owner !== null && (dayOne || waitFor(w, slot, site.owner) > w.now)) continue;
    if (yardUnderAttack(w, id)) continue;
    sites.push(site);
  }
  return sites;
};

/** A champion goes out with some health to spare over what the attack usually costs it. */
const HEALTH_TO_SPARE = 0.15;

const championsReady = (w: World, slot: number, { needs, result }: BookEntry): boolean =>
  needs.champions.every((type) => {
    const row = w.seats[slot]!.economy.champion.find(({ t }) => t === type);
    const known = row && entryOf(row);
    if (!row || !known || statusOf(row) !== CHAMPION_STATUS.ACTIVE) return false;
    const health = row.hp / maxHealthOf(row, known);
    // Krallen mostly comes along for the loot bonus.
    return health >= Math.min(0.95, (result.champions[type] ?? 0) * (type === KRALLEN_TYPE ? 0.5 : 1) + HEALTH_TO_SPARE);
  });

/** How many of the attacks it knows a player thinks of at a yard. */
const THINKS_OF = 4;

type Ready = Pick<Choice, "entry" | "moves" | "shields">;

/** The attacks the seat can make on a yard with the monsters, champions and resources it has now. */
const readyAttacks = (w: World, { slot, resources, owned }: Outlook, site: Site, entries: readonly BookEntry[]): Ready[] => {
  const ready: Ready[] = [];
  const reaching = yardsReaching(w, slot)(site.id);
  const roomOf = (yards: readonly Site[]) => flingRoomAt(bestFlinger(w, yards.map(({ id }) => ({ cell: id, housed: {} }))));
  for (const entry of entries) {
    if (ready.length >= THINKS_OF) break;
    const needs = Object.entries(entry.needs.monsters);
    if (needs.some(([id, count]) => (owned[id] ?? 0) < count)) continue;
    if (RESOURCE_KEYS.some((key) => entry.shots[key] > resources[key]) || !championsReady(w, slot, entry)) continue;
    if (!needs.length) {
      if (entry.room <= roomOf(reaching)) ready.push({ entry, moves: [], shields: undefined });
      continue;
    }
    const { move, from, shielded, keepShields } = gather(w, slot, site.id, entry.needs.monsters);
    if (shielded.length || (move.kind !== "ready" && move.kind !== "moves") || entry.room > roomOf(from)) continue;
    ready.push({ entry, moves: move.kind === "moves" ? move.moves : [], shields: keepShields ? "keep" : undefined });
  }
  return ready;
};

/** A rival's stock is a guess. Most have spent some of it. */
const STOCK_GUESS = 0.7;

interface Prospect { site: Site; entries: readonly BookEntry[]; chance: number; loot: number; land: number }

/** How well the seat reads this yard today. The best are close, and weaker players are off by up to half either way. */
const eye = ({ mind, luck }: Outlook, { id }: Site): number =>
  1 + (1 - mind.skill) * 1.2 * ((Math.imul(luck ^ Math.imul(id + 1, 0x9e3779b1), 0x85ebca6b) >>> 0) / 2 ** 32 - 0.5);

/** The same camps lie all around, so the attacks the seat knows for each kind are looked up once. */
type Lookup = (target: BotTarget) => readonly BookEntry[];

const prospectOf = (w: World, outlook: Outlook, known: Lookup, site: Site): Prospect => {
  const key = campKeyAt(site);
  const left = 1 - site.damage / 100;
  const payable = canPayTakeover(w, outlook.slot, site);
  if (key) {
    return { site, entries: known(campTarget(key.wmid, key.level)), chance: 1, loot: left, land: payable ? landValue(w, outlook, site, 0) : 0 };
  }
  const { target, likeness, points } = scout(w, outlook.slot, site);
  // A yard unlike any it knows may go wrong. Weaker players are surer of themselves than they should be.
  const sure = likeness + (1 - likeness) * (1 - outlook.mind.skill) * 0.6;
  return {
    site, entries: known(target), chance: sure ** 1.5, loot: STOCK_GUESS * left,
    land: payable ? landValue(w, outlook, site, points) : 0,
  };
};

const valueOf = (outlook: Outlook, { site, chance: works, loot, land }: Prospect, { result, goo, shots }: BookEntry): number => {
  const gain = lootValue(scaled(result.loot, loot * works), outlook) + Math.max(0, land) * result.win * works;
  const health = Object.values(result.champions).reduce((total, lost) => total + lost, 0);
  return gain * eye(outlook, site) - goo * outlook.worth.r4 - spend(shots, outlook.worth) - health * CHAMPION_HEALTH_VALUE;
};

/** An attack a seat could hatch for, and what it is worth before the Goo its monsters cost. */
export interface Wish {
  readonly entry: BookEntry;
  readonly value: number;
}

export interface Plans {
  /** The best attack this seat can make now, if any. */
  readonly now?: Choice;
  /** For each yard it would like to attack next, the best yard first, the attacks it knows for it. For hatching ahead. */
  readonly wishes: readonly (readonly Wish[])[];
  /** What one Goo is worth to it, in points. */
  readonly gooWorth: number;
  /** Goo it would rather keep for its next conquest. */
  readonly saving: number;
}

/** Yards a bot hatches for at once: about a session's. */
const YARDS_AHEAD = 20;
/** Attacks it knows for a yard that it hatches from. */
const HATCHES_FROM = 30;

/** Yards a player looks at before settling for the best attack so far. */
const LOOKS_AT = 12;

export const planAttacks = (w: World, slot: number): Plans => {
  const outlook = outlookOf(w, slot);
  const lookups = new Map<BotTarget, readonly BookEntry[]>();
  const known: Lookup = (target) => {
    let entries = lookups.get(target);
    if (!entries) lookups.set(target, entries = knownAttacks(w, slot, target));
    return entries;
  };
  // First guess from the book alone, then look at the army for the most promising yards.
  const ranked = openSites(w, outlook).flatMap((site) => {
    const prospect = prospectOf(w, outlook, known, site);
    const [first] = prospect.entries.slice(0, THINKS_OF).map((entry) => ({ entry, value: valueOf(outlook, prospect, entry) }))
      .sort((a, b) => b.value - a.value);
    return first ? [{ prospect, entry: first.entry, guess: first.value }] : [];
  }).sort((a, b) => b.guess - a.guess || a.prospect.site.id - b.prospect.site.id);

  let best: Choice | undefined;
  let looked = 0;
  for (const { prospect, guess } of ranked) {
    if (best && (looked >= LOOKS_AT || guess <= best.value)) break;
    looked++;
    for (const ready of readyAttacks(w, outlook, prospect.site, prospect.entries)) {
      const value = valueOf(outlook, prospect, ready.entry);
      if (!best || value > best.value) best = { ...ready, site: prospect.site, value, expected: ready.entry.result.damage * prospect.chance };
    }
  }
  const wishes = ranked.filter(({ prospect }) => prospect.site.id !== best?.site.id).slice(0, YARDS_AHEAD)
    .map(({ prospect }) => prospect.entries.slice(0, HATCHES_FROM)
      .map((entry) => ({ entry, value: valueOf(outlook, prospect, entry) + entry.goo * outlook.worth.r4 })));
  return { ...(best && { now: best }), wishes, gooWorth: outlook.worth.r4, saving: outlook.prize };
};
