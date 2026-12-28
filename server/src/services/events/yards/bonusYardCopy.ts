import type { EntityManager } from "@mikro-orm/core";
import type { EntityManager as SqlEntityManager } from "@mikro-orm/postgresql";

import { bonusNumberOf, EVENT_YARDS_MAP } from "../../../game-data/tribes/events/index.js";
import { bunkerGarrisons } from "../../../game-rules/combat/index.js";
import type { SaveData } from "../../../types/EntityData.js";
import type { JsonObject } from "../../../types/JsonObject.js";
import { logger } from "../../../utils/logger.js";
import { realPlayerSql } from "../../stats/realPlayers.js";
import { townHallColumnValue } from "../../yard/townHallColumn.js";
import { LEVELLED, scrambledCopy } from "./ownYardCopy.js";
import { readBonusCopy, readBonusSources, writeBonusCopyOnce } from "./yardStore.js";
import { buildingsNow, type TimedRow } from "../../yard/yardNow.js";

/**
 * Brukkarg War's three optional bonus yards (owner, 24 Dec 2026, beta 13):
 * each a copy of another active player's main yard, one Town Hall above the
 * attacker's (at Town Hall 10, of the strongest others), scrambled as the
 * fifth yard is, its towers 1, 2 and 3 levels up. Made once per player, run
 * and yard, at its first attack.
 *
 * WHOSE YARD IT IS IS NEVER SAID. The copy holds only what
 * {@link anonymousYard} lets through, a short list of numbers, so a name, a
 * sign's words or anything a later release adds to a yard stays out by
 * itself. The source is kept beside it (`event_yard_bonus.source_userid`),
 * read only to pick a different one next time. Their own row is only read.
 */

/**
 * Each bonus yard's loot: the next steps after the fifth yard's 15/15/12/10M
 * (`COPY_YARD_LOOT`), never the source player's stores.
 */
export const BONUS_YARD_LOOT = [
  { r1: 18_000_000, r2: 18_000_000, r3: 15_000_000, r4: 12_000_000 },
  { r1: 21_000_000, r2: 21_000_000, r3: 18_000_000, r4: 14_000_000 },
  { r1: 24_000_000, r2: 24_000_000, r3: 21_000_000, r4: 16_000_000 },
] as const;

const TOP_TOWN_HALL = 10;
/** A Town Hall 10 attacker meets one of this many strongest others. */
const STRONGEST = 10;
/** The share of each Town Hall's yards left out as the weakest, by tower levels. */
const WEAKEST_SHARE = 0.25;
/** "Active": opened their yard within this many days. */
const ACTIVE_DAYS = 30;
/** How long the list of yards to copy is kept (seconds). */
export const SOURCES_TTL = 60 * 60;

/* ── Whose yard ─────────────────────────────────────────────────────────── */

/** A yard that may be copied: its Town Hall and its defences' levels added up. */
export interface SourceYard {
  readonly userid: number;
  readonly townHall: number;
  readonly towers: number;
}

/**
 * Every active real player's main yard with any defence. Bots, test accounts
 * and banned players are left out. This reads the active players' buildings
 * once; the list then serves every attack for {@link SOURCES_TTL}.
 */
const SOURCES_SQL = `
  SELECT s.userid, s.thlevel AS town_hall, d.towers
    FROM bym.save s
    JOIN bym."user" u ON u.userid = s.userid
   CROSS JOIN LATERAL (
     SELECT sum(CASE WHEN jsonb_typeof(b.value->'l') = 'number' THEN (b.value->>'l')::numeric ELSE 1 END) AS towers
       FROM jsonb_each(CASE WHEN jsonb_typeof(s.buildingdata) = 'object' THEN s.buildingdata ELSE '{}'::jsonb END) b
      WHERE b.value->>'t' IN (${[...LEVELLED].map((type) => `'${type}'`).join(", ")})
   ) d
   WHERE s.type = 'main' AND s.thlevel BETWEEN 1 AND ${TOP_TOWN_HALL} AND d.towers > 0
     AND u.last_seen_at > now() - interval '${ACTIVE_DAYS} days'
     AND u.banned = false AND ${realPlayerSql("u")}`;

export const readSourceYards = async (em: EntityManager): Promise<SourceYard[]> => {
  const rows = await (em as SqlEntityManager).execute<{ userid: number | string; town_hall: number; towers: number | string }[]>(SOURCES_SQL);
  return rows.map((row) => ({ userid: Number(row.userid), townHall: Number(row.town_hall), towers: Number(row.towers) }));
};

let kept: { readonly at: number; readonly list: Promise<SourceYard[]> } | null = null;

/** Forgets the list (tests). */
export const clearSourceYards = (): void => {
  kept = null;
};

/** The list, read at most once an hour; attacks that come while it is read wait for the same read. */
const sourceYards = (em: EntityManager, now: number): Promise<SourceYard[]> => {
  if (!kept || now - kept.at >= SOURCES_TTL) {
    const read = { at: now, list: readSourceYards(em) };
    kept = read;
    read.list.catch(() => {
      if (kept === read) kept = null;
    });
  }
  return kept.list;
};

/** The yards of Town Hall `level` strong enough to be worth a bonus fight, strongest first. */
const worthy = (list: readonly SourceYard[], level: number): SourceYard[] => {
  const all = list.filter((one) => one.townHall === level).sort((a, b) => b.towers - a.towers || a.userid - b.userid);
  return all.slice(0, all.length - Math.floor(all.length * WEAKEST_SHARE));
};

/**
 * The yards the attacker may be given, best Town Hall first: the level above
 * theirs (their own at 10), then one down at a time. Yards in `used` come
 * only when no other is left at any level.
 */
export const sourceChoices = (
  list: readonly SourceYard[],
  attacker: { readonly userid: number; readonly townHall: number },
  used: ReadonlySet<number>
): SourceYard[][] => {
  const others = list.filter((one) => one.userid !== attacker.userid);
  const fresh: SourceYard[][] = [];
  const again: SourceYard[][] = [];
  for (let level = Math.min(TOP_TOWN_HALL, attacker.townHall + 1); level >= 1; level -= 1) {
    const pool = worthy(others, level);
    const unused = pool.filter((one) => !used.has(one.userid));
    fresh.push(attacker.townHall >= TOP_TOWN_HALL && level === TOP_TOWN_HALL ? unused.slice(0, STRONGEST) : unused);
    again.push(pool.filter((one) => used.has(one.userid)));
  }
  return [...fresh, ...again].filter((pool) => pool.length > 0);
};

/* ── What of it ─────────────────────────────────────────────────────────── */

/** Buildings never copied: the signs with a player's words on them, and another tribe's or player's parcel on the yard. */
const NEVER_COPIED: ReadonlySet<number> = new Set([
  27, // Trojan Horse
  52, // Simple Sign
  171, // Christmas present
]);
/** What a copied building keeps, numbers only; `cB` tells the copy that it has no level yet. */
const BUILDING_FIELDS = ["t", "X", "Y", "id", "l", "fort", "cB"] as const;
/** What a copied champion keeps, numbers only: no name, and nothing it has learned. */
const CHAMPION_FIELDS = ["t", "l", "hp", "ft", "fd", "fb", "pl", "status"] as const;

const plain = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};

const numbersOf = (value: unknown, fields: readonly string[]): JsonObject => {
  const from = plain(value);
  const out: JsonObject = {};
  for (const field of fields) {
    if (from[field] === undefined || from[field] === null || from[field] === "") continue;
    const number = Number(from[field]);
    if (Number.isFinite(number)) out[field] = number;
  }
  return out;
};

/** The parts of a player's save a bonus yard is made of, and nothing that says whose it is. */
export const anonymousYard = (save: Record<string, unknown>): Record<string, unknown> => {
  const stored = plain(save.buildingdata);
  const garrisons = bunkerGarrisons(stored as never);
  const buildingdata: Record<string, JsonObject> = {};
  for (const [key, one] of Object.entries(stored)) {
    const id = Number(key);
    const building = numbersOf(one, BUILDING_FIELDS);
    if (!Number.isSafeInteger(id) || building.t === undefined || building.X === undefined || building.Y === undefined) continue;
    if (NEVER_COPIED.has(Number(building.t))) continue;
    const garrison = garrisons[Math.floor(Number(building.id ?? id))];
    buildingdata[String(id)] = garrison ? { ...building, m: { ...garrison } as JsonObject } : building;
  }
  const academy: Record<string, JsonObject> = {};
  for (const [monster, one] of Object.entries(plain(save.academy))) {
    if (/^I?C\d{1,2}$/.test(monster)) academy[monster] = numbersOf(one, ["level", "powerup"]);
  }
  const champions = Array.isArray(save.champion) ? save.champion : [];
  return {
    level: Number(save.level) || 1,
    buildingdata,
    academy,
    champion: champions.map((one) => numbersOf(one, CHAMPION_FIELDS)).filter((one) => one.t !== undefined),
    // Read for the plot's size alone, never copied (`currentExpansion`).
    storedata: save.storedata,
  };
};

/** Bonus yard `bonus` (1-3) made of `save`. */
export const bonusCopyOf = (bonus: number, template: SaveData, save: Record<string, unknown>): JsonObject =>
  // The Town Hall stays: the yard is already one above the attacker's.
  scrambledCopy(template, anonymousYard(save), { towers: bonus, townHall: 0 }, BONUS_YARD_LOOT[bonus - 1] ?? BONUS_YARD_LOOT[0]);

/* ── Making it ──────────────────────────────────────────────────────────── */

const readSource = async (em: EntityManager, userid: number): Promise<Record<string, unknown> | null> => {
  // Plain rows, never entities: nothing here can be written back to the player's yard.
  const [row] = await (em as SqlEntityManager).execute<Record<string, unknown>[]>(
    `SELECT level, buildingdata, academy, champion, storedata, type, buildinghealthdata, savetime, yardclock FROM bym.save WHERE userid = ? AND type = 'main' LIMIT 1`,
    [userid]
  );
  if (!row || Object.keys(plain(row.buildingdata)).length === 0) return null;
  const { type, buildinghealthdata, savetime, yardclock, ...source } = row;
  return { ...source, buildingdata: buildingsNow({ ...source, type, buildinghealthdata, savetime, yardclock } as TimedRow) };
};

/** Someone's yard for the attacker, or null when there is none to copy. */
const pickSource = async (
  em: EntityManager,
  userid: number,
  runId: string,
  townHall: number,
  now: number
): Promise<{ userid: number; save: Record<string, unknown> } | null> => {
  const [list, used] = await Promise.all([sourceYards(em, now), readBonusSources(em, userid, runId)]);
  for (const pool of sourceChoices(list, { userid, townHall }, new Set(used))) {
    const one = pool[Math.floor(Math.random() * pool.length)]!;
    const save = await readSource(em, one.userid);
    if (save) return { userid: one.userid, save };
  }
  return null;
};

/**
 * The run's bonus yard `baseid`: the one stored, or one made now and stored.
 * With nobody to copy, or the search failing, it is the attacker's own yard:
 * a bonus yard is never the reason an attack cannot start.
 */
export const ensureBonusCopy = async (
  em: EntityManager,
  userid: number,
  runId: string,
  baseid: string,
  save: Record<string, unknown> | null | undefined,
  now: number = Math.floor(Date.now() / 1000)
): Promise<SaveData> => {
  const stored = await readBonusCopy(em, userid, runId, baseid);
  if (stored) return stored as SaveData;
  const source = await pickSource(em, userid, runId, townHallColumnValue(save?.buildingdata), now).catch((error: unknown) => {
    logger.warn("No yard found for a Brukkarg War bonus yard: {error}", { event: "bonus-yard-source", userid, error: String(error) });
    return null;
  });
  const yard = bonusCopyOf(bonusNumberOf(baseid), EVENT_YARDS_MAP.get(baseid)!, source?.save ?? save ?? {});
  return (await writeBonusCopyOnce(em, userid, runId, baseid, yard, source?.userid ?? null)) as SaveData;
};
