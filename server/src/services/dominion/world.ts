import { toCombatYard } from "../../game-rules/combat/index.js";

import { BaseType } from "../../enums/Base.js";
import { Tribe, Tribes } from "../../enums/Tribes.js";
import { damagePercent } from "../../game-rules/combat/damagePercent.js";
import { axialR } from "../../game-rules/maproom/range.js";
import type { BuildingDataMap, BuildingHealthData } from "../../types/BuildingData.js";
import type { JsonObject } from "../../types/JsonObject.js";
import { baseValueOf, RESOURCE_KEYS } from "../base/economy/resourceBudget.js";
import { empirePointsColumnValue } from "../base/calculateEmpirePoints.js";
import { maskBuildings, maskHealth } from "../base/viewMask.js";
import { calculateTribeLevel } from "../maproom/v2/calculateTribeLevel.js";
import { outpostPoints } from "../maproom/v2/outpostPoints.js";
import { outpostValue } from "../maproom/v2/outpostValue.js";
import { takeoverResourceCost } from "../maproom/v2/takeoverCost.js";
import { TAKEOVER_DAMAGE } from "../maproom/v2/takeoverRules.js";
import { TRIBE_IDS, TRIBE_OF, tribeIdAt } from "../maproom/v2/tribeLayouts.js";
import { costOf } from "../../game-data/buildingCosts.js";
import { catchUpRepairs } from "../yard/catchUpRepairs.js";
import { planRepair } from "../yard/repair.js";
import { armiesView, flingerOf, flingRange, hatchInOutposts, ownYards, yardsReaching, type PooledArmies } from "./armies.js";
import { startBotHours } from "./botHours.js";
import { drawWorlds } from "./draw.js";
import { armyView, createEconomy, hatch, hourlyIncome, settle, switchChampion, type Economy } from "./economy.js";
import { DOMINION_HOME_SEED, practiceCamp, practiceCampSave, practiceHome } from "./layout.js";
import type { ActivityEntry, LiveFlingEvent, PracticeCell, PracticeView, PracticeYard, Stock } from "./practiceTypes.js";
import type { StoredDominionAttack } from "./liveAttack.js";
import type { StoredRepeatPlan } from "./repeatPlans.js";
import { dominionDailyBudget, dominionEndsAt, HOUR, type DominionDailyUsage } from "./rules.js";
import { rankDominionFinale, type DominionScoreSample } from "./scoring.js";
import { dominionStorageCap } from "./yard.js";

import { coord, SIZE, terrainAt, priorGround, isLand, type Ground } from "./terrain.js";
export { coord, SIZE };
export { DOMINION_HOME_SEED };
export const HOME = 4 * SIZE + 4;
export const STARTER = HOME + 1;
const stock = (value: number): Stock => ({ r1: value, r2: value, r3: value, r4: value });

/** Odd-q offset hexes. The even-sized world wraps on both axes, including at the corners. */
export function distance(a: number, b: number): number {
  const p = coord(a);
  const q = coord(b);
  const dx = (q.x - p.x + SIZE * 1.5) % SIZE - SIZE / 2;
  const dy = (q.y - p.y + SIZE * 1.5) % SIZE - SIZE / 2;
  const dr = axialR(p.x + dx, p.y + dy) - axialR(p.x, p.y);
  return Math.max(Math.abs(dx), Math.abs(dr), Math.abs(dx + dr));
}

export interface Preparation {
  revision: number;
  seed: number;
  champion: number;
  positions: { id: number; x: number; y: number }[];
}

export interface Seat {
  bot?: boolean;
  /** Visits a bot has finished, see botHours.ts. */
  visits?: number;
  /** When a bot comes back to see what its attack on an outpost did, and the damage it counted on. Server only. */
  errand?: { at: number; cell: number; least: number };
  /** Yards a bot's attack failed on, and until when it leaves them alone. Server only. */
  beaten?: Record<number, number>;
  /** The attacks to repeat, by tribe and level ("11:30"). Private to the player. */
  plans?: Record<string, StoredRepeatPlan>;
  /** Older saves kept one attack for one yard. */
  repeat?: { cell: number; events?: readonly LiveFlingEvent[]; tick?: number };
  combat?: StoredDominionAttack;
  /** Owner slots this seat opened an empty attack on, with the time each wait ends. */
  waits?: Record<number, number>;
  completedCombat?: { id: string; cell: number; result: { message: string; lastBattle?: PracticeView["lastBattle"] } };
  defence?: PracticeView["lastBattle"];
  log?: PracticeView["log"];
  home: number;
  alias: string;
  economy: Economy;
  usage?: DominionDailyUsage;
  samples: DominionScoreSample[];
}

export interface Site {
  id: number;
  kind: PracticeCell["kind"];
  owner: number | null;
  seed: number;
  level?: number;
  /** A regular camp created on demand, rather than one placed with the world. */
  generated?: true;
  /** A plot carried over from an older map. Expires with the camp on regrowth. */
  priorGround?: Ground;
  kit: number;
  damage: number;
  health: BuildingHealthData;
  buildings?: BuildingDataMap;
  shield: number;
  repairs: number;
  lastHit: number;
  grant?: number;
  hits: number[];
  /** What a damaged camp has left. An untouched one holds the amounts of its Map Room 2 save, see `campStock`. */
  stock?: Stock;
  /** An outpost's own Housing, Hatcheries and queues, as Map Room 2 stores them. The home yard's are on the seat's economy. */
  monsters?: JsonObject;
  /** Traps used up in battle, kept so the owner can put them back where they stood. */
  firedTraps?: FiredTrap[];
}

export interface FiredTrap { id: number; t: number; x: number; y: number }

export interface World {
  terrainVersion?: 1;
  /** Absent while a stored world still has one pooled army per seat. */
  armyVersion?: 1;
  /** Server only. */
  pooledArmies?: PooledArmies;
  preparing?: boolean;
  revision: number;
  startsAt: number;
  now: number;
  elapsedAt: number;
  seats: Seat[];
  sites: Record<number, Site>;
  shared?: boolean;
  // Old private saves kept these fields at world level.
  repeat?: Seat["repeat"];
  defence?: PracticeView["lastBattle"];
  log: PracticeView["log"];
  /** Decides when bots play. Server only: with it, their times could be worked out. */
  botSecret?: string;
  /** How the bots' visits are counted, see botHours.ts. Absent in older saves. */
  botHours?: number;
  nextBotAt: number;
  turn: number;
  basePoints: number;
}

export class PracticeRefusal extends Error {}
export const refuse = (message: string): never => { throw new PracticeRefusal(message); };
export const isHuman = (w: World, slot: number) =>
  !!w.seats[slot] && (w.shared ? w.seats[slot]!.bot === false : slot === 0);

/** An opened attack reserves nothing until monsters or a champion have landed. */
const landed = (combat?: StoredDominionAttack) => !!combat && combat.view.landBy === undefined;

export const yardUnderAttack = (w: World, cell: number) =>
  w.seats.find(seat => landed(seat.combat) && seat.combat!.view.cell === cell)?.combat;

/** A player in a battle of their own, or whose home is under attack. An attack on an outpost locks only that outpost. */
export const combatantBusy = (w: World, slot: number) =>
  landed(w.seats[slot]?.combat) || !!yardUnderAttack(w, w.seats[slot]?.home ?? -1);

/** What a player should hear about outside the event. Delivered after the world is saved. */
export type WorldAlert = { slot: number } & (
  | ({ kind: "attacked" | "lost" } & Required<Pick<ActivityEntry, "by" | "yard">> & Pick<ActivityEntry, "damage" | "loot" | "housedLost">)
  | { kind: "ended"; rank: number; title: boolean });
const alerts = new WeakMap<World, WorldAlert[]>();
export const alertPlayer = (w: World, alert: WorldAlert) => {
  if (!w.shared || !isHuman(w, alert.slot)) return;
  const list = alerts.get(w);
  if (list) list.push(alert);
  else alerts.set(w, [alert]);
};
export const takeAlerts = (w: World): WorldAlert[] => {
  const list = alerts.get(w) ?? [];
  alerts.delete(w);
  return list;
};

export const tell = (w: World, message: string, slot = 0, details: Omit<ActivityEntry, "at" | "message"> = {}) => {
  if (!isHuman(w, slot)) return;
  const log = w.shared ? (w.seats[slot]!.log ??= []) : w.log;
  log.unshift({ at: w.now, message, ...details });
  log.length = Math.min(40, log.length);
};
export const wild = (id: number, seed: number): Site => ({
  id, seed, owner: null, kind: "wild", kit: 0, health: {}, damage: 0, shield: 0,
  repairs: 0, lastHit: 0, hits: [],
});

/** Use the regular MR2 tribe order and level on the canonical, wrapped tile. */
const naturalCamp = (id: number): { seed: number; level: number } => {
  const { x, y } = coord(id);
  const index = (x + y) % TRIBE_IDS.length;
  return { seed: index + 1, level: calculateTribeLevel(x, y, TRIBE_OF[tribeIdAt(index)]) };
};

export const campProfile = (site: Site): { seed: number; level: number } =>
  site.seed === 0 ? { seed: 0, level: 25 }
    : site.level !== undefined || site.buildings || site.lastHit
      // Legacy camps already damaged have persisted building IDs. Give them a
      // normal respawn before using the new level and layout.
      ? { seed: site.seed, level: site.level ?? 35 }
      : naturalCamp(site.id);

/** The native camp's monster levels and ranks come from the same save as its yard. */
export const wildAcademyOf = (site: Site): unknown => {
  if (site.kind !== "wild") return undefined;
  const { seed, level } = campProfile(site);
  return practiceCampSave(seed, level).academy;
};

/**
 * What a wild camp holds: the resources of its Map Room 2 save, or what is left
 * once it has been hit. Worlds saved before this rule keep a flat amount on
 * untouched camps, which is ignored.
 */
export const campStock = (site: Site): Stock => {
  const left = stock(0);
  if (site.lastHit) return { ...left, ...site.stock };
  const { seed, level } = campProfile(site);
  const saved = practiceCampSave(seed, level).resources as Partial<Record<keyof Stock, unknown>> | null | undefined;
  for (const key of RESOURCE_KEYS) left[key] = Math.max(0, Math.floor(Number(saved?.[key]) || 0));
  return left;
};

const generatedCamp = (id: number): Site => {
  const profile = naturalCamp(id);
  return { ...wild(id, profile.seed), ...profile, generated: true };
};
const transientCamps = new WeakMap<Site, World>();

/** Read a site without adding pristine terrain or an untouched camp to a save. */
export function siteAt(w: World, id: number): Site | undefined {
  if (!Number.isSafeInteger(id) || id < 0 || id >= SIZE * SIZE) return;
  const stored = w.sites[id];
  if (stored) return stored;
  if (!isLand(terrainAt(id))) return;
  const camp = generatedCamp(id);
  transientCamps.set(camp, w);
  return camp;
}

/** A fresh camp only remains current while no other order has claimed its cell. */
export const isCurrentSite = (w: World, site: Site): boolean => {
  const stored = w.sites[site.id];
  return stored ? stored === site : transientCamps.get(site) === w;
};

/** An active battle and its damage need a durable camp identity. */
export function saveBattleSite(w: World, site: Site): void {
  if (site.kind === "wild") Object.assign(site, campProfile(site));
  w.sites[site.id] = site;
}

export function newWorld(now: number, members?: { alias: string; bot: boolean; preparation?: Preparation | null }[]): World {
  if (members && (!members.length || members.length > 16)) refuse("Invalid world size.");
  const sites: Record<number, Site> = {};
  const draw = members ?? drawWorlds([{ entryId: 1, groupKey: null }], true);
  const seats = draw.map(({ alias }, slot): Seat => {
    const home = HOME + (slot % 4) * 8 + Math.floor(slot / 4) * 8 * SIZE;
    const prep = members?.[slot]?.preparation;
    const seed = prep?.positions.length ? prep.seed : DOMINION_HOME_SEED;
    if (!isLand(terrainAt(home)) || !isLand(terrainAt(home + 1))) throw new Error("Invalid Dominion spawn terrain");
    sites[home] = { ...wild(home, seed), kind: "main", owner: slot };
    // Prioritise nearby land camps for the bots. Other camps are generated on demand.
    sites[home + 1] = wild(home + 1, 0);
    for (const [index, offset] of [-2, -3 * SIZE + 2, SIZE * 2 - 2, 3 * SIZE + 3, 2 * SIZE, -2 * SIZE - 3].entries()) {
      const id = home + offset;
      if (isLand(terrainAt(id))) sites[id] = wild(id, (index + slot) % 4 + 1);
    }
    const economy = createEconomy(now);
    const bot = members?.[slot]?.bot ?? (slot !== 0);
    if (!bot) {
      const layout = practiceHome(seed);
      // The planner stores server-validated positions only. A fresh army,
      // building catalogue and full resources always come from the season.
      if (prep) {
        for (const { id, x, y } of prep.positions) {
          const building = layout[String(id)];
          if (building) Object.assign(building, { X: x, Y: y, x, y });
        }
        if (prep.champion !== 1) switchChampion(economy, prep.champion);
      }
      sites[home]!.buildings = layout;
    } else {
      const type = [1, 2, 3, 4, 7][slot % 5]!;
      if (type !== 1) switchChampion(economy, type);
      hatch(economy, "C12", 7, now);
    }
    return { home, alias, economy, samples: [], bot };
  });
  const home = sites[HOME]!;
  const end = dominionEndsAt(now);
  const world: World = {
    terrainVersion: 1, armyVersion: 1, revision: 0, shared: !!members, now, startsAt: now, elapsedAt: now, sites, seats, log: [],
    nextBotAt: end, turn: 0,
    basePoints: baseValueOf(buildings(home)),
  };
  startBotHours(world);
  return world;
}

// Unchanged templates stay out of the JSON save. Reuse them until a battle or
// a move materializes the site, including during a long catch-up simulation.
const templates = new WeakMap<Site, BuildingDataMap>();
export function buildings(site: Site): BuildingDataMap {
  if (site.buildings) return site.buildings;
  let template = templates.get(site);
  if (!template) {
    if (site.kind === "wild") {
      const { seed, level } = campProfile(site);
      template = practiceCamp(seed, level);
    } else {
      // Every home starts with empty bunkers, whoever holds the seat.
      template = practiceHome(site.seed);
    }
    templates.set(site, template);
  }
  return template;
}

export function groundAt(id: number, w?: World): Ground {
  return w?.sites[id]?.priorGround ?? terrainAt(id);
}

/** Upgrade previous worlds inside their existing turn transaction, before bots act. */
export function adoptTerrain(w: World): void {
  if (w.terrainVersion) return;
  for (const site of Object.values(w.sites)) {
    if (site.kind === "outpost") {
      site.priorGround = priorGround(site.id);
    } else if (!isLand(terrainAt(site.id))) {
      if (site.kind === "main" || site.lastHit || site.buildings || yardUnderAttack(w, site.id)) {
        site.priorGround = priorGround(site.id);
        if (site.kind === "wild") site.generated = true;
      } else {
        // Untouched pre-seeded camps on water have no saved progress.
        delete w.sites[site.id];
      }
    }
  }
  w.terrainVersion = 1;
}

export const territory = (w: World, slot: number) =>
  Object.values(w.sites).filter(s => s.kind === "outpost" && s.owner === slot);
export const capOf = (w: World, slot: number) =>
  dominionStorageCap(buildings(w.sites[w.seats[slot]!.home]!), territory(w, slot).length);
export const reachOf = (w: World, slot: number) => {
  const sources = ownYards(w, slot).map(site => ({ id: site.id, range: flingRange(site) }));
  return (id: number, extra = 0) => sources.some(s => distance(s.id, id) <= s.range + extra);
};

export const canClaim = (w: World, slot: number, site: Site): boolean =>
  site.owner !== slot && site.kind !== "main" && site.damage >= TAKEOVER_DAMAGE &&
  (site.kind === "wild" || (site.grant === slot && w.now < site.lastHit + 600));

export const price = (w: World, slot: number, site: Site) => takeoverResourceCost({
  isWildMonster: site.kind === "wild", level: site.kind === "wild" ? campProfile(site).level : 35,
  empireValue: site.kind === "outpost" ? outpostValue(site.buildings) : 0,
  adjacentToMainYard: distance(w.seats[slot]!.home, site.id) === 1,
});

/** When the viewer may attack this owner again after an empty attack, or 0. */
export const waitFor = (w: World, slot: number, owner: number | null): number =>
  owner === null ? 0 : w.seats[slot]?.waits?.[owner] ?? 0;

const publicCell = (w: World, s: Site, inRange: boolean, viewer: number, ground = groundAt(s.id, w)): PracticeCell => {
  const camp = s.kind === "wild" ? campProfile(s) : undefined;
  const name = s.owner !== null ? w.seats[s.owner]!.alias
    : camp?.seed ? Tribes[(camp.seed - 1) % Tribes.length]!
      : s.id === w.seats[viewer]!.home + 1 ? `${Tribe.LEGIONNAIRE} · Training camp` : Tribe.LEGIONNAIRE;
  return {
    ...ground, id: s.id, name, ...(camp && { level: camp.level }),
    inRange, kind: s.kind, kit: s.kit, mine: s.owner === viewer, damage: s.damage,
    shieldUntil: s.shield, repairAt: s.repairs,
    captureCost: s.kind === "main" ? 0 : price(w, viewer, s),
    canCapture: inRange && canClaim(w, viewer, s),
    ...(s.owner === viewer && { flinger: flingerOf(s) }),
    battleEndsAt: yardUnderAttack(w, s.id)?.view.endsAt,
    ...(waitFor(w, viewer, s.owner) > w.now && { waitUntil: waitFor(w, viewer, s.owner) }),
  };
};

/** The normal build price of every trap this yard has used up. */
export const trapCost = (s: Site): Stock => {
  const total = stock(0);
  for (const { t } of s.firedTraps ?? []) {
    const step = costOf(t, s.kind === "main" ? "main" : "outpost")?.costs[0];
    if (!step) continue;
    total.r1 += step[0]; total.r2 += step[1]; total.r3 += step[2]; total.r4 += step[3];
  }
  return total;
};

/**
 * Foreign scouting shows the drawable layout, never concealed defences. A committed
 * replay needs the untouched layout, as a normal MR2 attack load does. Only fight
 * settlement uses that projection, for participants whose battle went through.
 */
export function inspectYard(w: World, s: Site, viewer = 0, detail: "scout" | "committed" = "scout"): PracticeYard {
  const reach = reachOf(w, viewer);
  if (!reach(s.id, 2)) refuse("Scout closer to this yard first.");
  const original = buildings(s);
  const masked = detail === "scout" && s.kind !== "wild" && s.owner !== viewer;
  const visible = masked ? maskBuildings(original, s.kind) : original;
  const champion = s.kind === "main" ? w.seats[s.owner!]!.economy.champion : [];
  return {
    ...publicCell(w, s, reach(s.id), viewer),
    buildinghealthdata: masked ? maskHealth(s.health, original, s.kind) : s.health,
    // Starter kits use the original X/Y fields. The practice canvas needs numeric x/y too.
    buildingdata: Object.fromEntries(Object.entries(visible).map(([key, b]) => {
      const x = Number(b.X ?? b.x);
      const y = Number(b.Y ?? b.y);
      if (!masked) return [key, { ...b, x, y }];
      // Keep the art level and conspicuous fortification. Bunker roster, production
      // stock and any future fields require an explicit decision before exposing them.
      const { id, t, l, fort } = b;
      return [key, { id, t, l, fort, X: x, Y: y, x, y }];
    })),
    ...(s.owner === viewer && s.firedTraps?.length && { firedTraps: { count: s.firedTraps.length, cost: trapCost(s) } }),
    champion: masked ? [] : champion.filter(c => c.status === 0).map(({ t, l, hp }) => ({ t, l, hp })),
  };
}

export function scores(w: World, viewer = 0) {
  return w.seats.map((p, slot) => {
    const posts = territory(w, slot);
    const points = empirePointsColumnValue(p.economy.points, w.basePoints)
      + posts.reduce((sum, s) => sum + outpostPoints(s.buildings), 0);
    return { alias: p.alias, you: slot === viewer, points, outposts: posts.length };
  });
}

export function viewWorld(w: World, yard: Site | undefined, message: string, viewer = 0): PracticeView {
  const p = w.seats[viewer]!;
  const budget = dominionDailyBudget(w.startsAt, w.now, p.usage);
  const reach = reachOf(w, viewer);
  const reaching = yardsReaching(w, viewer);
  const ground = [];
  const cells: PracticeCell[] = [];
  if (!w.preparing) {
    for (let id = 0; id < SIZE * SIZE; id++) {
      if (!reach(id, 2)) continue;
      const land = groundAt(id, w);
      const site = w.sites[id] ?? (isLand(land) ? generatedCamp(id) : undefined);
      if (site) {
        const from = reaching(id);
        // Only on the viewer's own map: a stored yard also reaches the other side of a battle.
        cells.push({
          ...publicCell(w, site, from.length > 0, viewer, land),
          ...(site.owner !== viewer && from.length > 0 && { reachedBy: from.map((yard) => yard.id) }),
        });
      }
      else ground.push(land);
    }
  }
  const standings = scores(w, viewer);
  const finale = rankDominionFinale(w.startsAt, w.now, w.seats, p.alias);
  standings.sort((a, b) => b.points - a.points || a.alias.localeCompare(b.alias));
  const ranked = finale?.readings ? finale.rows.map(row => ({
    ...standings.find(s => s.alias === row.alias)!, rank: row.rank, points: Math.floor(row.averageEmpirePoints),
  })) : standings.map((row, i) => ({ ...row, rank: standings.findIndex(s => s.points === standings[i]!.points) + 1 }));
  return {
    revision: w.revision, now: w.now, startsAt: w.startsAt, endsAt: dominionEndsAt(w.startsAt),
    day: budget?.day ?? 14, attacksLeft: budget?.attacksLeft ?? 0, switchesLeft: budget?.championSwitchesLeft ?? 0,
    alias: p.alias, resources: p.economy.resources, cap: capOf(w, viewer), income: hourlyIncome(economySources(w, viewer)), army: armyView(p.economy, economySources(w, viewer)), armies: armiesView(w, viewer),
    size: SIZE, home: p.home, ground, cells,
    // From any of the player's own yards, not only the one that was hit.
    ...(yard?.owner === viewer && p.defence && { lastBattle: p.defence }),
    ...(p.combat && { attack: p.combat.view }),
    standings: ranked, readings: finale?.readings ?? 0, yard: yard ? inspectYard(w, yard, viewer) : null, log: w.shared ? p.log ?? [] : w.log, message,
  };
}

export function startRepairs(w: World, s: Site) {
  if (s.repairs > w.now || !Object.keys(s.health).length) refuse("There are no new repairs to start.");
  const { report, slices } = planRepair({
    type: s.kind === "main" ? BaseType.MAIN : BaseType.OUTPOST,
    buildingdata: buildings(s), buildinghealthdata: s.health,
  }, { all: true }, w.now);
  s.buildings = slices.buildingdata;
  s.repairs = report.doneBy;
}

export function economySources(w: World, slot: number, posts = territory(w, slot)) {
  const home = w.sites[w.seats[slot]!.home]!;
  return {
    main: { buildingdata: home.buildings, buildinghealthdata: home.health },
    outposts: posts.map(post => {
      const ground = groundAt(post.id, w);
      return { buildingdata: post.buildings, buildinghealthdata: post.health,
        height: ground.height, land: ground.lf };
    }),
  };
}

export function advanceEconomy(w: World, at: number) {
  if (at <= w.now) return;
  const from = w.now;
  w.now = at;
  // Settle from the pre-repair snapshots before advancing health to this tick.
  w.seats.forEach((seat, slot) => {
    const posts = territory(w, slot);
    settle(seat.economy, at, economySources(w, slot, posts));
    hatchInOutposts(posts, from, at);
  });
  for (const s of Object.values(w.sites)) {
    if (yardUnderAttack(w, s.id)) continue;
    if (s.kind === "wild" && s.lastHit && at >= s.lastHit + 12 * HOUR) {
      if (s.generated) delete w.sites[s.id];
      else w.sites[s.id] = wild(s.id, s.seed);
    } else if (s.repairs && s.buildings) {
      const save = { type: s.kind, buildingdata: s.buildings, buildinghealthdata: s.health };
      catchUpRepairs(save, from, at);
      s.buildings = save.buildingdata;
      s.health = save.buildinghealthdata ?? {};
      if (at >= s.repairs) s.repairs = 0;
      s.damage = Math.max(0, Math.floor(damagePercent(toCombatYard({ buildingdata: s.buildings, buildinghealthdata: s.health, kind: s.kind }), s.health)));
    }
  }
}
