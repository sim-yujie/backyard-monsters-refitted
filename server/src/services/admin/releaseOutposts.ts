import { allianceSightInvalidationKeys } from "../maproom/sight/sightCacheKeys.js";
import type { EntityManager } from "@mikro-orm/postgresql";

import { BaseType } from "../../enums/Base.js";
import { MapRoomCell, MapRoomVersion } from "../../enums/MapRoom.js";
import { MessageType } from "../../enums/MessageType.js";
import { generateBaseId } from "../../utils/generateBaseId.js";
import { isAttackActive } from "../base/isAttackActive.js";
import { coveringZones, LiveZoneWriter, type CellRow, type LiveRedis } from "../maproom/live/liveZones.js";
import { LEADERBOARD_PATTERN, saveKeys } from "../privacy/accountRedisKeys.js";

/**
 * Gives a banned player's Map Room 2 outposts back to the wild monsters
 * (owner, 29 Nov 2026), for `scripts/release-banned-outposts.ts`.
 *
 * A released outpost becomes exactly what an untouched wild camp is: no row
 * at all. Its save and its map cell are deleted, as "Move to a random spot"
 * (`controllers/maproom/v2/randomMove.ts`) and leaving a world
 * (`services/maproom/v2/leaveWorld.ts`) give outposts back, and the map
 * draws a fresh camp there again from the world's seed (`getarea`'s
 * `generatedPayload`, `cells/wildMonsterCell.ts`): same tribe, same level by
 * place, the same base id `generateBaseId(world, x, y)` an outpost taken from
 * a camp already carries, full health, for anyone to attack and take over.
 * Its buildings and the monsters living on it go with it.
 *
 * With it, in one transaction per player (the player's row, then the main
 * yard, then each outpost locked, the order the game's own routes take):
 * - invitations to move onto those outposts are void (`voidOutpostInvites`);
 * - the player's names and pins on them go (`bym.outpost_label`);
 * - the main yard's `outposts` list and its `buildingresources` keep only the
 *   outposts still held (the autobank's clock `t` stays); everything else on
 *   the main yard, the home cell and the account are left alone;
 * - a world named after the player for holding its centre cell 0,0
 *   (`takeoverCell.ts`) is called "New World" again, its name at creation.
 *
 * An outpost being attacked, or whose attacker won it and may still take it
 * over (`takeover-grant`), is skipped and reported; running again later
 * releases it. Nothing runs twice: a second run finds nothing to release.
 *
 * After the commit, Redis: the released saves' attack and takeover keys, the
 * player's and their alliance's fog of war caches, the leaderboard caches,
 * the worlds list when a name changed, and the live map's zone versions
 * around each cell, so open maps ask for those cells again.
 *
 * It imports nothing that imports `server.ts`, so a script can run it while
 * the game is up. The names it copies from modules that do (the invitation
 * states, the live map keys) are checked against them by
 * `releaseOutposts.test.ts`.
 */

/** The invitation states this writes (`services/mail/inviteRules.ts` `InviteState`). */
export const INVITE_REQUESTED = "requested";
export const INVITE_VOID = "void";

/** A world's name before anyone holds its centre cell (`services/maproom/v2/joinOrCreateWorld.ts`). */
export const NEW_WORLD_NAME = "New World";

/** The worlds list cache (`services/maproom/knownWorlds.ts`). */
export const WORLDS_CACHE_KEY = "availableWorlds";

/** An attack's landing parked for a retry (`services/base/finaliseAttack.ts` `landingDeferredKey`). */
export const landingDeferredKey = (basesaveid: number): string => `attack-landing-deferred:${basesaveid}`;

/** The alliance sight's rebuild keys (`services/maproom/sight/sightService.ts`). */
export { allianceSightBuildKey } from "../maproom/sight/sightCacheKeys.js";
export { allianceSightLockKey } from "../maproom/sight/sightCacheKeys.js";

/** The part of Bun's `RedisClient` this needs. */
export type ReleaseRedis = LiveRedis;

/** The refusal when an account must not be touched. */
export class ReleaseRefused extends Error {}

export interface BannedAccount {
  userid: number;
  username: string;
  banUntil: Date | null;
  allianceId: number | null;
}

/** One outpost of the player's: its save, its cell, or both. */
export interface OutpostRef {
  baseid: string;
  basesaveid: number | null;
  cellid: number | null;
  world: string | null;
  x: number | null;
  y: number | null;
}

export interface SkippedOutpost extends OutpostRef {
  reason: string;
}

/** What releasing one player's outposts does, or did. */
export interface ReleasePlan {
  account: BannedAccount;
  /** Their main yard; null when they have none. */
  main: { basesaveid: number; worldid: string | null; listed: number } | null;
  /** The outposts that go back to the wild monsters. */
  released: OutpostRef[];
  /** Outposts left as they are this time, with why. */
  skipped: SkippedOutpost[];
  /** Rows per step, e.g. `"outpost saves (deleted)": 96`. */
  rows: Record<string, number>;
  /** Worlds named after them that are called "New World" again. */
  worldRenames: { world: string; from: string }[];
  /** Things worth a look before applying; none of them stops the release. */
  notes: string[];
  /** Redis keys that exist and are (or would be) deleted. */
  redisKeys: string[];
  /** Live map zones whose version is (or would be) raised. */
  liveZones: number;
}

type Sql = <R = Record<string, unknown>>(query: string, params?: unknown[]) => Promise<R[]>;

const sqlOf =
  (em: EntityManager): Sql =>
  (query, params = []) =>
    em.execute(query, params);

const marks = (count: number): string => Array.from({ length: count }, () => "?").join(", ");

const asDate = (raw: unknown): Date | null => {
  if (raw === null || raw === undefined) return null;
  const date = raw instanceof Date ? raw : new Date(String(raw));
  return Number.isNaN(date.getTime()) ? null : date;
};

/**
 * The player, if banned now. A ban for some days that has run out still
 * reads `banned` until their next sign-in (`services/admin/moderation.ts`),
 * so it does not count.
 *
 * @throws {ReleaseRefused} When there is no such player or they are not banned now.
 */
export const readBannedAccount = async (
  sql: Sql,
  userid: number,
  now: Date,
  { lock = false }: { lock?: boolean } = {},
): Promise<BannedAccount> => {
  const [row] = await sql<{ userid: number; username: string; banned: boolean; ban_until: unknown; alliance_id: number | null }>(
    `SELECT userid, username, banned, ban_until, alliance_id FROM bym."user" WHERE userid = ?${lock ? " FOR UPDATE" : ""}`,
    [userid],
  );
  if (!row) throw new ReleaseRefused(`No account has user id ${userid}`);
  const banUntil = asDate(row.ban_until);
  if (!row.banned) throw new ReleaseRefused(`User id ${userid} (${row.username}) is not banned: their outposts stay`);
  if (banUntil && banUntil <= now) {
    throw new ReleaseRefused(`User id ${userid} (${row.username}): their ban ended ${banUntil.toISOString()}, so it no longer counts`);
  }
  return {
    userid: Number(row.userid),
    username: row.username,
    banUntil,
    allianceId: row.alliance_id === null ? null : Number(row.alliance_id),
  };
};

interface MainRow {
  basesaveid: number;
  worldid: string | null;
  outposts: unknown;
  buildingresources: unknown;
}

interface OutpostSaveRow {
  basesaveid: number;
  baseid: string;
  userid: number;
  saveuserid: number;
  mapversion: number;
  worldid: string | null;
  attackid: number;
  attacks: unknown;
}

interface CellDbRow {
  cellid: number;
  baseid: string;
  x: number;
  y: number;
  world_id: string;
}

const parseJson = <T>(raw: unknown, fallback: T): T => {
  if (raw === null || raw === undefined) return fallback;
  if (typeof raw === "string") {
    try {
      return JSON.parse(raw) as T;
    } catch {
      return fallback;
    }
  }
  return raw as T;
};

type ListEntry = [number, number, string];

/** Everything about the player's outposts, read (and locked, inside a transaction). */
const gather = async (sql: Sql, redis: ReleaseRedis, account: BannedAccount, lock: boolean) => {
  const u = account.userid;
  const forUpdate = lock ? " FOR UPDATE" : "";

  const [main] = await sql<MainRow>(
    `SELECT basesaveid, worldid, outposts, buildingresources FROM bym.save WHERE userid = ? AND type = ? ORDER BY basesaveid LIMIT 1${forUpdate}`,
    [u, BaseType.MAIN],
  );
  const saves = await sql<OutpostSaveRow>(
    `SELECT basesaveid, baseid, userid, saveuserid, mapversion, worldid, attackid, attacks
       FROM bym.save WHERE type = ? AND (userid = ? OR saveuserid = ?) ORDER BY basesaveid${forUpdate}`,
    [BaseType.OUTPOST, u, u],
  );
  const cells = await sql<CellDbRow>(
    `SELECT cellid, baseid, x, y, world_id FROM bym.world_map_cell
      WHERE uid = ? AND map_version = ? AND base_type = ? ORDER BY cellid${forUpdate}`,
    [u, MapRoomVersion.V2, MapRoomCell.OUTPOST],
  );
  // Cells of theirs this does not touch: their home, and anything that is not a Map Room 2 outpost.
  const [others] = await sql<{ n: number }>(
    `SELECT count(*)::int AS n FROM bym.world_map_cell
      WHERE uid = ? AND NOT (map_version = ? AND base_type IN (?, ?))`,
    [u, MapRoomVersion.V2, MapRoomCell.HOMECELL, MapRoomCell.OUTPOST],
  );

  const notes: string[] = [];
  const cellByBaseid = new Map(cells.map((cell) => [String(cell.baseid), cell]));
  const released: OutpostRef[] = [];
  const skipped: SkippedOutpost[] = [];
  const seen = new Set<string>();

  for (const save of saves) {
    const baseid = String(save.baseid);
    seen.add(baseid);
    const cell = cellByBaseid.get(baseid) ?? null;
    const ref: OutpostRef = {
      baseid,
      basesaveid: Number(save.basesaveid),
      cellid: cell ? Number(cell.cellid) : null,
      world: cell?.world_id ?? save.worldid ?? null,
      x: cell ? Number(cell.x) : null,
      y: cell ? Number(cell.y) : null,
    };
    if (Number(save.userid) !== u || Number(save.saveuserid) !== u) {
      skipped.push({ ...ref, reason: `owner fields disagree (userid ${save.userid}, saveuserid ${save.saveuserid})` });
      continue;
    }
    if (Number(save.mapversion) !== MapRoomVersion.V2) {
      skipped.push({ ...ref, reason: `a Map Room ${save.mapversion} outpost, which this does not handle` });
      continue;
    }
    const attacks = parseJson<{ starttime?: number }[]>(save.attacks, []);
    if (isAttackActive({ attackid: Number(save.attackid ?? 0), attacks } as never)) {
      skipped.push({ ...ref, reason: "under attack now" });
      continue;
    }
    const id = String(save.basesaveid);
    if (Number(await redis.send("EXISTS", [`attack-session:${id}`])) > 0) {
      skipped.push({ ...ref, reason: "an attack on it is still open" });
      continue;
    }
    if (Number(await redis.send("EXISTS", [`takeover-grant:${id}`])) > 0) {
      skipped.push({ ...ref, reason: "its attacker may still take it over (10 minutes)" });
      continue;
    }
    if (!cell) notes.push(`outpost save ${id} (base ${baseid}) has no Map Room 2 cell of theirs: only the save goes`);
    released.push(ref);
  }
  for (const cell of cells) {
    const baseid = String(cell.baseid);
    if (seen.has(baseid)) continue;
    notes.push(`cell ${cell.x},${cell.y} (base ${baseid}) is theirs with no outpost save: only the cell goes`);
    released.push({ baseid, basesaveid: null, cellid: Number(cell.cellid), world: cell.world_id, x: Number(cell.x), y: Number(cell.y) });
  }

  for (const ref of released) {
    if (ref.world && ref.x !== null && ref.y !== null && generateBaseId(ref.world, ref.x, ref.y) !== ref.baseid) {
      notes.push(`base ${ref.baseid} at ${ref.x},${ref.y} is not the camp id the map gives that cell (${generateBaseId(ref.world, ref.x, ref.y)})`);
    }
  }
  if (Number(others?.n ?? 0) > 0) notes.push(`${others!.n} other map cells of theirs (not Map Room 2 outposts) are left alone`);

  const list = main ? parseJson<ListEntry[]>(main.outposts, []) : [];
  const resources = main ? parseJson<Record<string, unknown>>(main.buildingresources, {}) : {};
  const held = new Set(skipped.map((ref) => ref.baseid));
  const listed = new Set(list.map((entry) => String(entry[2])));
  for (const entry of list) {
    const baseid = String(entry[2]);
    if (!seen.has(baseid) && !cellByBaseid.has(baseid)) notes.push(`their outposts list names ${entry[0]},${entry[1]} (base ${baseid}), which they do not hold: dropped from the list`);
  }
  for (const ref of released) {
    if (!listed.has(ref.baseid)) notes.push(`base ${ref.baseid} is not in their outposts list`);
  }

  const keptList = list.filter((entry) => held.has(String(entry[2])));
  const keptResources = Object.fromEntries(
    Object.entries(resources).filter(([key]) => !key.startsWith("b") || held.has(key.slice(1))),
  );
  const mainChanges =
    main !== undefined &&
    (keptList.length !== list.length || Object.keys(keptResources).length !== Object.keys(resources).length);

  return { main: main ?? null, list, keptList, keptResources, mainChanges, released, skipped, notes };
};

/** Released cells at the centre of a world named after the player. */
const renamedWorlds = async (sql: Sql, account: BannedAccount, released: OutpostRef[]) => {
  const centres = [...new Set(released.filter((ref) => ref.x === 0 && ref.y === 0 && ref.world).map((ref) => ref.world!))];
  const renames: { world: string; from: string }[] = [];
  for (const world of centres) {
    const [row] = await sql<{ name: string }>(`SELECT name FROM bym.world WHERE uuid = ? AND name = ?`, [world, `${account.username} Server`]);
    if (row) renames.push({ world, from: row.name });
  }
  return renames;
};

const count = async (sql: Sql, query: string, params: unknown[]) => {
  const [row] = await sql<{ n: number }>(query, params);
  return Number(row?.n ?? 0);
};

/** Every key matching a pattern, by SCAN. */
const scanKeys = async (redis: ReleaseRedis, pattern: string): Promise<string[]> => {
  const keys = new Set<string>();
  let cursor = "0";
  do {
    const [next, batch] = (await redis.send("SCAN", [cursor, "MATCH", pattern, "COUNT", "500"])) as [string, string[]];
    for (const key of batch) keys.add(key);
    cursor = String(next);
  } while (cursor !== "0");
  return [...keys];
};

/** The Redis keys the release drops, of those that exist now. */
const redisKeysFor = async (redis: ReleaseRedis, account: BannedAccount, released: OutpostRef[], renamed: boolean) => {
  const exact = [
    ...released.flatMap((ref) => (ref.basesaveid === null ? [] : [...saveKeys(ref.basesaveid), landingDeferredKey(ref.basesaveid)])),
    `sight:${account.userid}`,
    ...(account.allianceId !== null
      ? allianceSightInvalidationKeys(account.allianceId)
      : []),
    ...(renamed ? [WORLDS_CACHE_KEY] : []),
  ];
  const existing: string[] = [];
  for (const key of exact) if (Number(await redis.send("EXISTS", [key])) > 0) existing.push(key);
  existing.push(...(await scanKeys(redis, LEADERBOARD_PATTERN)));
  return [...new Set(existing)];
};

/** Each released cell's 3x3 block (its neighbours' `nb` counts follow it), by world. */
const cellBlocks = (released: OutpostRef[]): Map<string, [number, number][]> => {
  const byWorld = new Map<string, [number, number][]>();
  for (const ref of released) {
    if (!ref.world || ref.x === null || ref.y === null) continue;
    const list = byWorld.get(ref.world) ?? [];
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) list.push([ref.x + dx, ref.y + dy]);
    byWorld.set(ref.world, list);
  }
  return byWorld;
};

/** How many live map zones the released cells sit in. */
const zoneCount = (released: OutpostRef[]): number => {
  const zones = new Set<string>();
  for (const [world, coords] of cellBlocks(released)) {
    for (const [x, y] of coords) for (const id of coveringZones(x, y)) zones.add(`${world}:${id}`);
  }
  return zones.size;
};

const stepRows = (
  plan: { released: OutpostRef[]; mainChanges: boolean },
  counts: { invites: number; labels: number; renames: number },
): Record<string, number> => ({
  "invitations to move onto them (made void)": counts.invites,
  "outpost names and pins (deleted)": counts.labels,
  "outpost saves (deleted)": plan.released.filter((ref) => ref.basesaveid !== null).length,
  "Map Room 2 outpost cells (deleted, wild camps again)": plan.released.filter((ref) => ref.cellid !== null).length,
  "main yard outposts list and income entries (updated)": plan.mainChanges ? 1 : 0,
  'worlds named after them (called "New World" again)': counts.renames,
});

const baseidsOf = (released: OutpostRef[]) => [...new Set(released.map((ref) => ref.baseid))];

/**
 * What releasing the player's outposts would do, touching nothing (the
 * script's dry run).
 *
 * @throws {ReleaseRefused} When the player is not banned now.
 */
export const planRelease = async (em: EntityManager, redis: ReleaseRedis, userid: number, now: Date): Promise<ReleasePlan> => {
  const sql = sqlOf(em.fork());
  const account = await readBannedAccount(sql, userid, now);
  const found = await gather(sql, redis, account, false);
  const baseids = baseidsOf(found.released);

  const invites = baseids.length
    ? await count(
        sql,
        `SELECT count(*)::int AS n FROM bym.message WHERE messagetype = ? AND migratestate = ? AND baseid IN (${marks(baseids.length)})`,
        [MessageType.MIGRATE_REQUEST, INVITE_REQUESTED, ...baseids],
      )
    : 0;
  const labels = baseids.length
    ? await count(sql, `SELECT count(*)::int AS n FROM bym.outpost_label WHERE userid = ? AND baseid IN (${marks(baseids.length)})`, [
        account.userid,
        ...baseids,
      ])
    : 0;
  const worldRenames = await renamedWorlds(sql, account, found.released);

  return {
    account,
    main: found.main ? { basesaveid: Number(found.main.basesaveid), worldid: found.main.worldid, listed: found.list.length } : null,
    released: found.released,
    skipped: found.skipped,
    rows: stepRows(found, { invites, labels, renames: worldRenames.length }),
    worldRenames,
    notes: found.notes,
    redisKeys: await redisKeysFor(redis, account, found.released, worldRenames.length > 0),
    liveZones: zoneCount(found.released),
  };
};

/**
 * Releases the player's outposts: the database in one transaction, then
 * Redis and the live map.
 *
 * @param warn - Where a live map failure is told; it never undoes the release.
 * @returns {Promise<ReleasePlan>} What was done, counted as it ran.
 * @throws {ReleaseRefused} When the player is not banned now.
 */
export const applyRelease = async (
  em: EntityManager,
  redis: ReleaseRedis,
  userid: number,
  now: Date,
  warn: (message: string) => void = () => {},
): Promise<ReleasePlan> => {
  const done = await em.fork().transactional(async (tx) => {
    const sql = sqlOf(tx);
    const account = await readBannedAccount(sql, userid, now, { lock: true });
    const found = await gather(sql, redis, account, true);
    const baseids = baseidsOf(found.released);
    const saveIds = found.released.flatMap((ref) => (ref.basesaveid === null ? [] : [ref.basesaveid]));
    const cellIds = found.released.flatMap((ref) => (ref.cellid === null ? [] : [ref.cellid]));

    let invites = 0;
    let labels = 0;
    if (baseids.length) {
      invites = (
        await sql(
          `UPDATE bym.message SET migratestate = ? WHERE messagetype = ? AND migratestate = ? AND baseid IN (${marks(baseids.length)}) RETURNING 1`,
          [INVITE_VOID, MessageType.MIGRATE_REQUEST, INVITE_REQUESTED, ...baseids],
        )
      ).length;
      labels = (
        await sql(`DELETE FROM bym.outpost_label WHERE userid = ? AND baseid IN (${marks(baseids.length)}) RETURNING 1`, [
          account.userid,
          ...baseids,
        ])
      ).length;
    }
    // The saves first, as `randomMove.ts` does: whatever the save -> cell foreign key does on delete.
    if (saveIds.length) {
      await sql(`DELETE FROM bym.save WHERE type = ? AND basesaveid IN (${marks(saveIds.length)})`, [BaseType.OUTPOST, ...saveIds]);
    }
    if (cellIds.length) {
      await sql(
        `DELETE FROM bym.world_map_cell WHERE uid = ? AND map_version = ? AND base_type = ? AND cellid IN (${marks(cellIds.length)})`,
        [account.userid, MapRoomVersion.V2, MapRoomCell.OUTPOST, ...cellIds],
      );
    }
    if (found.main && found.mainChanges) {
      await sql(`UPDATE bym.save SET outposts = ?::jsonb, buildingresources = ?::jsonb WHERE basesaveid = ? AND type = ?`, [
        JSON.stringify(found.keptList),
        JSON.stringify(found.keptResources),
        found.main.basesaveid,
        BaseType.MAIN,
      ]);
    }
    const worldRenames = await renamedWorlds(sql, account, found.released);
    for (const rename of worldRenames) {
      await sql(`UPDATE bym.world SET name = ? WHERE uuid = ? AND name = ?`, [NEW_WORLD_NAME, rename.world, rename.from]);
    }

    return { account, found, invites, labels, worldRenames };
  });

  const { account, found, invites, labels, worldRenames } = done;

  // Redis, once the database has let go of them.
  const redisKeys = await redisKeysFor(redis, account, found.released, worldRenames.length > 0);
  if (account.allianceId !== null) redisKeys.push(...allianceSightInvalidationKeys(account.allianceId));
  if (redisKeys.length) await redis.send("DEL", redisKeys);

  // The live map: open maps ask for those zones again, and the player's and their alliance's sight.
  const blocks = cellBlocks(found.released);
  if (blocks.size || account.allianceId !== null) {
    const writer = new LiveZoneWriter({
      redis,
      query: (query, params) => em.fork().execute<CellRow[]>(query, params),
      warn,
    });
    for (const [world, coords] of blocks) writer.cells(world, coords);
    writer.sightUsers([account.userid]);
    if (account.allianceId !== null) writer.sightAlliances([account.allianceId]);
    await writer.flush();
  }

  return {
    account,
    main: found.main ? { basesaveid: Number(found.main.basesaveid), worldid: found.main.worldid, listed: found.list.length } : null,
    released: found.released,
    skipped: found.skipped,
    rows: stepRows(found, { invites, labels, renames: worldRenames.length }),
    worldRenames,
    notes: found.notes,
    redisKeys,
    liveZones: zoneCount(found.released),
  };
};

/**
 * What the database does to a save pointing at a deleted cell
 * (`save_cell_cellid_foreign`), for the dry run's preflight: null when the
 * key is not there.
 */
export const saveCellForeignKey = async (em: EntityManager): Promise<string | null> => {
  const [row] = await sqlOf(em.fork())<{ def: string }>(
    `SELECT pg_get_constraintdef(oid) AS def FROM pg_constraint
      WHERE conrelid = 'bym.save'::regclass AND contype = 'f' AND conname = 'save_cell_cellid_foreign'`,
  );
  return row?.def ?? null;
};
