import { allianceSightInvalidationKeys } from "../maproom/sight/sightCacheKeys.js";
import type { EntityManager } from "@mikro-orm/postgresql";

import { BaseType } from "../../enums/Base.js";
import { EnumYardType } from "../../enums/EnumYardType.js";
import { MapRoomVersion } from "../../enums/MapRoom.js";
import { AllianceRole } from "../../enums/Alliance.js";
import { EMPTY_PIN_SET } from "../alliance/emptyPin.js";
import { Save } from "../../database/models/save.model.js";
import { WorldMapCell } from "../../database/models/worldmapcell.model.js";
import { markCellRows, type CellRowLike } from "../maproom/live/liveMarks.js";
import { getDefenderCoords } from "../maproom/v3/getDefenderCoords.js";
import {
  attackLogCachePattern,
  BOT_CHECK_LOG_KEY,
  CHAT_HISTORY_PATTERN,
  CHAT_IGNORE_PATTERN,
  LEADERBOARD_PATTERN,
  PLAY_COUNT_PATTERNS,
  playerKeyPatterns,
  playerKeys,
  saveKeys,
} from "./accountRedisKeys.js";

/**
 * Deletes one player's account for good, on request (the Privacy Policy,
 * section 5; `scripts/delete-account.ts`).
 *
 * Gone: the login and email, every save (main yard, outposts, inferno), the
 * player's Map Room land, mail no one else will read (the game's notices to
 * them, mail with bots or with players already deleted, and threads the other
 * player had blocked), truces, alliance chat and invites, notifications,
 * the replays of attacks on them, attack plans, neighbour lists, their
 * profile (bio and photo) and the reports of their photo, their
 * friendships, friend requests and friend helps both ways (their friends' `friendcount`
 * drops by one), the anti-cheat report and every Redis key of theirs, including login sessions,
 * so they are logged out. Their lines are taken out of world chat history, the
 * dashboard's chat log and automatic chat flags, and the fair-play log.
 *
 * Kept, without their name: other players' battle records and defence replays
 * show {@link DELETED_PLAYER_NAME} in their place, and so does a base's "last
 * attacked by". Other players keep their mail threads with them: a thread is
 * one shared copy, so only the deleted side goes (its truce is cleared), and
 * `getmessagetargets` names a partner with no account
 * {@link DELETED_PLAYER_NAME}. The daily clean-up removes that mail when it
 * is old enough. Kept as they are: chat reports, which hold a user id but no
 * name and go with the daily clean-up after `CHAT_REPORT_RETENTION_DAYS`.
 *
 * The row that says a Discord account was paid for connecting stays with only
 * a keyed scramble of its id, so a new account is not paid for it again.
 *
 * Fame they gave (beta 13) stays with the players they gave it to, with
 * nothing left that says who gave it; fame they received goes.
 *
 * An alliance they lead passes to another member (the longest-standing by
 * user id); one they are alone in is disbanded.
 *
 * Every database change runs in one transaction; the Redis clean-up runs
 * after it commits. A chat connection already open stays open until it drops,
 * but nothing it sends can reach an account that no longer exists.
 */

/** What other players see in place of a deleted player's name. */
export const DELETED_PLAYER_NAME = "Deleted player";

/** The part of Bun's `RedisClient` this needs: raw commands. */
export interface CommandRedis {
  send(command: string, args: string[]): Promise<unknown>;
}

/** The account to delete. */
export interface AccountRow {
  userid: number;
  username: string;
  email: string;
  alliance_id: number | null;
  alliance_role: string | null;
}

/** What deleting an account removes or changes: rows per step, then Redis. */
export interface DeletionPlan {
  account: AccountRow;
  /** Rows per step, in the order they run, e.g. `"mail messages": 12`. */
  rows: Record<string, number>;
  /** What happens to their alliance, in words; null when they have none. */
  alliance: string | null;
  redis: {
    /** Keys that exist and would be deleted. */
    keys: string[];
    /** Their lines in world chat history. */
    chatLines: number;
    /** Their rows in the fair-play log. */
    botCheckRows: number;
    /** Other players' chat ignore lists that name them. */
    ignoreLists: number;
    /** The dashboard's daily play lists that name them. */
    playLists: number;
  };
}

type Sql = <R = Record<string, unknown>>(query: string, params?: unknown[]) => Promise<R[]>;

const sqlOf =
  (em: EntityManager): Sql =>
  (query, params = []) =>
    em.execute(query, params);

/** The thrown error when an account cannot be found or must not be deleted here. */
export class AccountDeletionRefused extends Error {}

/**
 * Finds the account to delete. `id:123` and `name:Bob` say which is meant;
 * anything else is tried as both, and refused if it names two accounts.
 *
 * @param {string} who - A user id or username, as typed.
 * @returns {Promise<AccountRow>} The account.
 * @throws {AccountDeletionRefused} When there is none, two match, or it is a bot.
 */
export const findAccount = async (em: EntityManager, who: string): Promise<AccountRow> => {
  const sql = sqlOf(em.fork());
  const text = who.trim();
  const columns = `userid, username, email, alliance_id, alliance_role`;

  const byId = async (raw: string) =>
    /^\d+$/.test(raw) ? sql<AccountRow>(`SELECT ${columns} FROM bym."user" WHERE userid = ?`, [Number(raw)]) : [];
  const byName = (raw: string) =>
    sql<AccountRow>(`SELECT ${columns} FROM bym."user" WHERE lower(username) = lower(?)`, [raw]);

  let found: AccountRow[];
  if (text.startsWith("id:")) found = await byId(text.slice(3));
  else if (text.startsWith("name:")) found = await byName(text.slice(5));
  else {
    const [ids, names] = await Promise.all([byId(text), byName(text)]);
    const unique = new Map([...ids, ...names].map((row) => [Number(row.userid), row]));
    found = [...unique.values()];
    if (found.length > 1) {
      throw new AccountDeletionRefused(
        `"${text}" is both user id ${ids[0]!.userid} and the username of user id ${names[0]!.userid}: say id:${text} or name:${text}`
      );
    }
  }

  const account = found[0];
  if (!account) throw new AccountDeletionRefused(`No account matches "${text}"`);

  const [bot] = await sql(`SELECT 1 FROM bym.bot WHERE userid = ?`, [account.userid]);
  if (bot) throw new AccountDeletionRefused(`User id ${account.userid} is a (retired) bot account, which this script does not delete`);

  return { ...account, userid: Number(account.userid), alliance_id: account.alliance_id === null ? null : Number(account.alliance_id) };
};

/** One table's rows that go, as a WHERE clause on it. */
interface DeleteStep {
  label: string;
  table: string;
  where: string;
  params: unknown[];
}

/** Rows in other players' data that are changed, not deleted. */
interface UpdateStep {
  label: string;
  table: string;
  set: string;
  setParams: unknown[];
  where: string;
  params: unknown[];
}

/**
 * Whether thread `t`'s other side, seen from player `u`, will still read it: a
 * player with an account, not a bot, who has not blocked `u`. The game's
 * notices (userid 0) and a player already deleted have no account. Takes
 * `[u, u, u]`.
 */
const someoneElseReads = (t: string) =>
  `EXISTS (SELECT 1 FROM bym."user" o
     WHERE o.userid = CASE WHEN ${t}.userid = ? THEN ${t}.targetid ELSE ${t}.userid END
       AND o.userid <> ?
       AND NOT EXISTS (SELECT 1 FROM bym.bot b WHERE b.userid = o.userid)
       AND NOT coalesce(o.blocked_users, '[]'::jsonb) @> jsonb_build_array(?::int))`;

/** The account's threads no one else will read, which go. Takes `[u, u, u, u, u]`. */
const unreadThreads = (t: string) => `(${t}.userid = ? OR ${t}.targetid = ?) AND NOT ${someoneElseReads(t)}`;

const deleteSteps = (u: number): DeleteStep[] => [
  {
    label: "mail messages (in threads no one else will read)",
    table: "message",
    // Also any of theirs whose thread is already gone.
    where: `threadid IN (SELECT t.threadid FROM bym.thread t WHERE ${unreadThreads("t")})
      OR ((userid = ? OR targetid = ?) AND threadid NOT IN (SELECT threadid FROM bym.thread))`,
    params: [u, u, u, u, u, u, u],
  },
  { label: "mail threads (no one else will read)", table: "thread", where: unreadThreads("thread"), params: [u, u, u, u, u] },
  { label: "truces", table: "truce", where: `initiator_userid = ? OR recipient_userid = ?`, params: [u, u] },
  { label: "alliance chat messages", table: "alliance_message", where: `user_id = ?`, params: [u] },
  { label: "chat log lines", table: "chat_log", where: `userid = ?`, params: [u] },
  { label: "automatic chat flags", table: "chat_flag", where: `userid = ?`, params: [u] },
  { label: "chat lines moderators removed", table: "chat_line_removal", where: `userid = ?`, params: [u] },
  { label: "alliance invites", table: "alliance_invite", where: `user_id = ?`, params: [u] },
  { label: "notifications", table: "notification", where: `userid = ?`, params: [u] },
  { label: "defence replays of attacks on them", table: "defence_replay", where: `defender_userid = ?`, params: [u] },
  { label: "Baiter test invites (both ways)", table: "baiter_invite", where: `inviter_userid = ? OR tester_userid = ?`, params: [u, u] },
  { label: "friend tests of their yard", table: "baiter_test", where: `inviter_userid = ?`, params: [u] },
  { label: "attack plans", table: "attack_plan", where: `userid = ?`, params: [u] },
  { label: "the dashboard's monster counts of their attacks", table: "monster_usage", where: `attacker_userid = ?`, params: [u] },
  { label: "the dashboard's Suspicious play counts (requests, actions, hours)", table: "play_day", where: `userid = ?`, params: [u] },
  { label: "the dashboard's Suspicious play sign-in marks (hashed networks)", table: "play_link", where: `userid = ?`, params: [u] },
  { label: "the dashboard's daily empire snapshots", table: "empire_snapshot", where: `userid = ?`, params: [u] },
  { label: "the dashboard's mouse counts (clicks, taps)", table: "play_mouse", where: `userid = ?`, params: [u] },
  { label: "the dashboard's player watches of them, with their feeds", table: "player_watch", where: `userid = ?`, params: [u] },
  { label: "Map Room 1 neighbour lists", table: "maproom", where: `userid = ?`, params: [u] },
  { label: "inferno neighbour lists", table: "maproom_inferno", where: `userid = ?`, params: [u] },
  { label: "anti-cheat report", table: "report", where: `userid = ?`, params: [u] },
  { label: "bot jobs aimed at them", table: "bot_job", where: `target_userid = ?`, params: [u] },
  { label: "friendships (both ways)", table: "friend", where: `userid = ? OR friend_userid = ?`, params: [u, u] },
  { label: "friend requests (sent and received)", table: "friend_request", where: `from_userid = ? OR to_userid = ?`, params: [u, u] },
  { label: "friend helps (given and received)", table: "friend_help", where: `helper_userid = ? OR owner_userid = ?`, params: [u, u] },
  { label: "friend gifts (sent and received)", table: "friend_gift", where: `from_userid = ? OR to_userid = ?`, params: [u, u] },
  { label: "event progress (calendars, collections)", table: "event_progress", where: `userid = ?`, params: [u] },
  { label: "event coins (balance)", table: "event_coins", where: `userid = ?`, params: [u] },
  { label: "event coins (history)", table: "event_coin_log", where: `userid = ?`, params: [u] },
  { label: "Brukkarg War bonus yards", table: "event_yard_bonus", where: `userid = ?`, params: [u] },
  { label: "Inferno progress", table: "inferno_progress", where: `userid = ?`, params: [u] },
  { label: "Shiny the game team gave them", table: "shiny_award", where: `userid = ?`, params: [u] },
  { label: "repairs the game team made for them", table: "player_repair", where: `userid = ?`, params: [u] },
  { label: "bug reports they sent", table: "bug_report", where: `userid = ?`, params: [u] },
  { label: "the dashboard's error senders (name and address)", table: "app_error_reporter", where: `userid = ?`, params: [u] },
  { label: "announcements they pressed \"Got it\" on", table: "announcement_dismissal", where: `userid = ?`, params: [u] },
  { label: "announcement gifts they claimed", table: "announcement_claim", where: `userid = ?`, params: [u] },
  { label: "achievement counts from before beta 13", table: "achievement_past", where: `userid = ?`, params: [u] },
  { label: "titles earned", table: "player_title", where: `userid = ?`, params: [u] },
  { label: "event wins (winner titles)", table: "event_winner", where: `userid = ?`, params: [u] },
  { label: "fame received", table: "fame", where: `receiver_userid = ?`, params: [u] },
  { label: "Radio Tower settings", table: "radio_tower", where: `userid = ?`, params: [u] },
  { label: "Radio Tower alerts waiting", table: "radio_alert", where: `userid = ?`, params: [u] },
  { label: "banners owned", table: "player_banner", where: `userid = ?`, params: [u] },
  { label: "profile (bio and photo)", table: "player_profile", where: `userid = ?`, params: [u] },
  { label: "outpost names and pins", table: "outpost_label", where: `userid = ?`, params: [u] },
  { label: "blueprints they pasted", table: "blueprint_received", where: `userid = ?`, params: [u] },
  // Other players' lists lose these codes with them (ON DELETE CASCADE).
  { label: "blueprints they shared", table: "blueprint_share", where: `userid = ?`, params: [u] },
  { label: "reports of their profile photo", table: "photo_report", where: `reported_id = ?`, params: [u] },
  { label: "map cells (home and outposts)", table: "world_map_cell", where: `uid = ?`, params: [u] },
  { label: "account (login and email)", table: `"user"`, where: `userid = ?`, params: [u] },
  { label: "saves (yards, outposts, inferno)", table: "save", where: `userid = ?`, params: [u] },
];

/**
 * Changes made before the deletes, while the rows they read are still there:
 * their friends' `friendcount` drops by them (it always equals the real count).
 */
const beforeDeleteSteps = (u: number): UpdateStep[] => [
  {
    label: "alliance chat pins of their words (taken off)",
    table: "alliance_pin",
    set: EMPTY_PIN_SET,
    setParams: [],
    where: `author_id = ?`,
    params: [u],
  },
  {
    label: "alliance chat pins they put up (kept, their name removed)",
    table: "alliance_pin",
    set: `pinned_by = NULL`,
    setParams: [],
    where: `pinned_by = ?`,
    params: [u],
  },
  {
    label: "other players' notices of fame they gave (name replaced)",
    table: "notification",
    set: `jobs = jsonb_set(jsonb_set(jobs, '{0,username}', to_jsonb(?::text)), '{0,userid}', '0')`,
    setParams: [DELETED_PLAYER_NAME],
    where: `kind = 'friend' AND userid IN (SELECT receiver_userid FROM bym.fame WHERE giver_userid = ?)
      AND jobs->0->>'event' = 'fame' AND jobs->0->>'userid' = (?::int)::text`,
    params: [u, u],
  },
  {
    label: "fame they gave (kept for the other player, giver removed)",
    table: "fame",
    set: `giver_userid = NULL`,
    setParams: [],
    where: `giver_userid = ?`,
    params: [u],
  },
  {
    label: "their friends' friend counts (lowered)",
    table: `"user"`,
    set: `friendcount = (SELECT count(*) FROM bym.friend f WHERE f.userid = "user".userid AND f.friend_userid <> ?)`,
    setParams: [u],
    where: `userid IN (SELECT friend_userid FROM bym.friend WHERE userid = ?)`,
    params: [u],
  },
  {
    label: "the Shiny paid for connecting Discord (player number removed; the scrambled Discord id stays)",
    table: "discord_link_reward",
    set: `userid = NULL`,
    setParams: [],
    where: `userid = ?`,
    params: [u],
  },
  {
    label: "Discord suggestions they posted (their Discord id removed)",
    table: "discord_suggestion",
    set: `author_id = NULL`,
    setParams: [],
    where: `author_id = (SELECT discord_id FROM bym."user" WHERE userid = ?)`,
    params: [u],
  },
  // Before the ticket forgets whose it is. A report's case goes with the report.
  {
    label: "what was worked out about their Discord tickets",
    table: "desk_case",
    set: `ask_state = 'none', why = '', due_at = NULL, answer = NULL, hand_note = '', hand_facts = NULL, hand_words = '', finding = ''`,
    setParams: [],
    where: `ticket_id IN (SELECT channel_id FROM bym.discord_ticket WHERE player_userid = ?)`,
    params: [u],
  },
  {
    label: "Discord tickets of theirs (account number and the finding removed)",
    table: "discord_ticket",
    set: `player_userid = NULL, finding = '', finding_at = NULL`,
    setParams: [],
    where: `player_userid = ?`,
    params: [u],
  },
];

const updateSteps = (u: number, username: string): UpdateStep[] => [
  {
    label: `mail threads kept for the other player (shown as "${DELETED_PLAYER_NAME}", truce cleared)`,
    table: "thread",
    set: `truce_id = NULL, trucestate = NULL`,
    setParams: [],
    where: `(thread.userid = ? OR thread.targetid = ?) AND ${someoneElseReads("thread")}`,
    params: [u, u, u, u, u],
  },
  {
    label: "battle records where they attacked (name replaced)",
    table: "attack_logs",
    set: `attacker_username = ?, attacker_pic_square = NULL`,
    setParams: [DELETED_PLAYER_NAME],
    where: `attacker_userid = ?`,
    params: [u],
  },
  {
    label: "the dashboard's monster counts of attacks on them (account number removed)",
    table: "monster_usage",
    set: `defender_userid = NULL`,
    setParams: [],
    where: `defender_userid = ?`,
    params: [u],
  },
  {
    label: "battle records where they defended (name replaced)",
    table: "attack_logs",
    set: `defender_username = ?, defender_pic_square = NULL`,
    setParams: [DELETED_PLAYER_NAME],
    where: `defender_userid = ?`,
    params: [u],
  },
  {
    label: "defence replays where they attacked (name replaced)",
    table: "defence_replay",
    set: `attacker_username = ?, attacker_pic_square = NULL`,
    setParams: [DELETED_PLAYER_NAME],
    where: `attacker_userid = ?`,
    params: [u],
  },
  {
    label: "friend tests they ran of other yards (name replaced)",
    table: "baiter_test",
    set: `tester_username = ?, tester_pic = NULL`,
    setParams: [DELETED_PLAYER_NAME],
    where: `tester_userid = ?`,
    params: [u],
  },
  {
    label: `other bases last attacked by them (name replaced)`,
    table: "save",
    set: `lastattackername = ?`,
    setParams: [DELETED_PLAYER_NAME],
    where: `lastattackername = ? AND userid <> ?`,
    params: [username, u],
  },
  {
    label: "other players' block lists (id removed)",
    table: `"user"`,
    set: `blocked_users = (SELECT coalesce(jsonb_agg(e), '[]'::jsonb) FROM jsonb_array_elements(blocked_users) e WHERE e <> to_jsonb(?::int))`,
    setParams: [u],
    where: `userid <> ? AND blocked_users @> jsonb_build_array(?::int)`,
    params: [u, u],
  },
  {
    label: "the dashboard's error groups (account number removed)",
    table: "app_error",
    set: `userids = array_remove(userids, ?::int)`,
    setParams: [u],
    where: `?::int = ANY(userids)`,
    params: [u],
  },
  {
    label: "the dashboard's bug report changes made by them (account number removed)",
    table: "bug_report_change",
    set: `changed_by = NULL`,
    setParams: [],
    where: `changed_by = ?`,
    params: [u],
  },
  {
    label: "Shiny the dashboard gave from their account (account number removed)",
    table: "shiny_award",
    set: `awarded_by = NULL`,
    setParams: [],
    where: `awarded_by = ?`,
    params: [u],
  },
  {
    label: "repairs the dashboard made from their account (account number removed)",
    table: "player_repair",
    set: `repaired_by = NULL`,
    setParams: [],
    where: `repaired_by = ?`,
    params: [u],
  },
  {
    label: "announcements written from their account (account number removed)",
    table: "announcement",
    set: `created_by = CASE WHEN created_by = ? THEN NULL ELSE created_by END, updated_by = CASE WHEN updated_by = ? THEN NULL ELSE updated_by END`,
    setParams: [u, u],
    where: `created_by = ? OR updated_by = ?`,
    params: [u, u],
  },
];

const count = async (sql: Sql, table: string, where: string, params: unknown[]) => {
  const [row] = await sql<{ n: number }>(`SELECT count(*)::int AS n FROM bym.${table} WHERE ${where}`, params);
  return Number(row?.n ?? 0);
};

/** The account's main save's world, if it is in one. */
const mainWorld = async (sql: Sql, u: number): Promise<string | null> => {
  const [row] = await sql<{ worldid: string | null }>(
    `SELECT worldid FROM bym.save WHERE userid = ? AND type = ? LIMIT 1`,
    [u, BaseType.MAIN]
  );
  return row?.worldid ?? null;
};

/**
 * Map Room 3 fortifications other players captured around the account's home
 * cell: they go with it, as when a player leaves a world
 * (`services/maproom/v2/leaveWorld.ts`).
 */
const capturedDefenders = async (tx: EntityManager, u: number, worldid: string | null) => {
  if (!worldid) return { cells: 0, baseids: [] as string[], ownerUids: [] as number[], coords: [] as [number, number][] };

  const homeCell = await tx.findOne(WorldMapCell, {
    uid: u,
    world: worldid,
    map_version: MapRoomVersion.V3,
    base_type: EnumYardType.PLAYER,
  });
  if (!homeCell) return { cells: 0, baseids: [], ownerUids: [], coords: [] };

  const coords = getDefenderCoords(homeCell.x, homeCell.y);
  const atDefenderSpots = { $or: coords.map(([x, y]) => ({ x, y })) };
  const fortifications = await tx.find(WorldMapCell, {
    $and: [atDefenderSpots, { world: worldid }, { map_version: MapRoomVersion.V3 }, { base_type: EnumYardType.FORTIFICATION }],
  });
  const foreign = fortifications.filter((cell) => cell.uid !== u && cell.uid > 0);
  return {
    cells: fortifications.length,
    baseids: foreign.map((cell) => cell.baseid),
    ownerUids: [...new Set(foreign.map((cell) => cell.uid))],
    coords,
  };
};

/** What happens to the account's alliance, and the member who takes over a led one. */
const allianceOutcome = async (sql: Sql, account: AccountRow) => {
  if (account.alliance_id === null) return { text: null, disband: false, successor: null as { userid: number; username: string } | null };

  // Locked like every other membership change (`services/alliance/membership.ts`), so a member
  // leaving or being promoted at the same moment cannot make the successor chosen here stale.
  const [alliance] = await sql<{ name: string }>(`SELECT name FROM bym.alliance WHERE id = ? FOR UPDATE`, [account.alliance_id]);
  const name = alliance?.name ?? `#${account.alliance_id}`;
  const [next] = await sql<{ userid: number; username: string }>(
    // An Officer takes over before a Member (design v5 §6).
    `SELECT userid, username FROM bym."user" WHERE alliance_id = ? AND userid <> ?
      ORDER BY (alliance_role = ?) DESC, alliance_joined_at ASC NULLS LAST, userid LIMIT 1`,
    [account.alliance_id, account.userid, AllianceRole.OFFICER]
  );

  if (!next) return { text: `alliance "${name}" is disbanded (no other members)`, disband: true, successor: null };
  if (account.alliance_role === AllianceRole.LEADER) {
    const successor = { userid: Number(next.userid), username: next.username };
    return { text: `leadership of "${name}" passes to ${successor.username} (#${successor.userid})`, disband: false, successor };
  }
  return { text: `leaves alliance "${name}"`, disband: false, successor: null };
};

/** Every key matching a pattern, by SCAN. */
const scanKeys = async (redis: CommandRedis, pattern: string): Promise<string[]> => {
  const keys = new Set<string>();
  let cursor = "0";
  do {
    const [next, batch] = (await redis.send("SCAN", [cursor, "MATCH", pattern, "COUNT", "500"])) as [string, string[]];
    for (const key of batch) keys.add(key);
    cursor = String(next);
  } while (cursor !== "0");
  return [...keys];
};

const listEntries = async (redis: CommandRedis, key: string) => (await redis.send("LRANGE", [key, "0", "-1"])) as string[];

/** Raw list entries whose JSON `field` is the account's id. */
const entriesFor = (entries: string[], field: string, u: number) =>
  entries.filter((raw) => {
    try {
      return Number((JSON.parse(raw) as Record<string, unknown>)[field]) === u;
    } catch {
      return false;
    }
  });

/** The Redis side: what exists for the account now. */
const redisFootprint = async (redis: CommandRedis, account: AccountRow, basesaveids: number[], others: number[]) => {
  const exact = [
    ...playerKeys(account.userid, account.email),
    ...basesaveids.flatMap(saveKeys),
    ...(account.alliance_id !== null ? allianceSightInvalidationKeys(account.alliance_id) : []),
    // Players they fought: their battle log cache shows the name, and their sight reveals the bases.
    ...others.map((other) => `sight:${other}`),
  ];
  const existing: string[] = [];
  for (const key of exact) if (Number(await redis.send("EXISTS", [key])) > 0) existing.push(key);

  const patterns = [...playerKeyPatterns(account.userid), ...others.map(attackLogCachePattern), LEADERBOARD_PATTERN];
  for (const pattern of patterns) existing.push(...(await scanKeys(redis, pattern)));

  const chat: { key: string; lines: string[] }[] = [];
  for (const key of await scanKeys(redis, CHAT_HISTORY_PATTERN)) {
    const lines = entriesFor(await listEntries(redis, key), "userId", account.userid);
    if (lines.length) chat.push({ key, lines });
  }

  const botCheckRows = entriesFor(await listEntries(redis, BOT_CHECK_LOG_KEY), "userid", account.userid);

  const ignoreLists: string[] = [];
  for (const key of await scanKeys(redis, CHAT_IGNORE_PATTERN)) {
    if (key === `chat-ignore:${account.userid}`) continue;
    if (Number(await redis.send("SISMEMBER", [key, String(account.userid)])) === 1) ignoreLists.push(key);
  }

  const playLists: string[] = [];
  for (const pattern of PLAY_COUNT_PATTERNS) {
    for (const key of await scanKeys(redis, pattern)) {
      if (Number(await redis.send("SISMEMBER", [key, String(account.userid)])) === 1) playLists.push(key);
    }
  }

  return { keys: [...new Set(existing)], chat, botCheckRows, ignoreLists, playLists };
};

/** The other players in the account's battle records. */
const opponents = async (sql: Sql, u: number): Promise<number[]> => {
  const rows = await sql<{ other: number }>(
    `SELECT DISTINCT CASE WHEN attacker_userid = ? THEN defender_userid ELSE attacker_userid END AS other
       FROM bym.attack_logs WHERE attacker_userid = ? OR defender_userid = ?`,
    [u, u, u]
  );
  return rows.map((row) => Number(row.other)).filter((other) => other > 0 && other !== u);
};

const saveIds = async (sql: Sql, u: number): Promise<number[]> =>
  (await sql<{ basesaveid: number }>(`SELECT basesaveid FROM bym.save WHERE userid = ?`, [u])).map((row) =>
    Number(row.basesaveid)
  );

/**
 * Lists what deleting the account would remove and change, touching nothing
 * (the script's `--dry-run`).
 *
 * @returns {Promise<DeletionPlan>} The plan.
 */
export const planAccountDeletion = async (
  em: EntityManager,
  redis: CommandRedis,
  account: AccountRow
): Promise<DeletionPlan> => {
  const tx = em.fork();
  const sql = sqlOf(tx);
  const u = account.userid;
  const rows: Record<string, number> = {};

  const alliance = await allianceOutcome(sql, account);
  const worldid = await mainWorld(sql, u);
  const defenders = await capturedDefenders(tx, u, worldid);
  if (defenders.cells) rows["captured Map Room 3 defender cells"] = defenders.cells;

  for (const step of beforeDeleteSteps(u)) rows[step.label] = await count(sql, step.table, step.where, step.params);
  for (const step of deleteSteps(u)) rows[step.label] = await count(sql, step.table, step.where, step.params);
  if (defenders.baseids.length) rows["saves of captured defenders (other players')"] = defenders.baseids.length;
  for (const step of updateSteps(u, account.username)) rows[step.label] = await count(sql, step.table, step.where, step.params);

  const footprint = await redisFootprint(redis, account, await saveIds(sql, u), await opponents(sql, u));
  return {
    account,
    rows,
    alliance: alliance.text,
    redis: {
      keys: footprint.keys,
      chatLines: footprint.chat.reduce((sum, { lines }) => sum + lines.length, 0),
      botCheckRows: footprint.botCheckRows.length,
      ignoreLists: footprint.ignoreLists.length,
      playLists: footprint.playLists.length,
    },
  };
};

/**
 * Deletes the account: the database in one transaction, then Redis.
 *
 * @returns {Promise<DeletionPlan>} What was removed and changed, counted as it ran.
 */
export const deleteAccount = async (
  em: EntityManager,
  redis: CommandRedis,
  account: AccountRow
): Promise<DeletionPlan> => {
  const u = account.userid;
  const rows: Record<string, number> = {};

  // Read before the rows they come from go.
  const before = sqlOf(em.fork());
  const basesaveids = await saveIds(before, u);
  const others = await opponents(before, u);
  // The live map (beta 9): their cells, marked once the rows are gone.
  const cells = (await before(`SELECT x, y, world_id AS world FROM bym.world_map_cell WHERE uid = ? AND map_version = 2`, [u])) as CellRowLike[];

  const allianceText = await em.fork().transactional(async (tx) => {
    const sql = sqlOf(tx);
    const alliance = await allianceOutcome(sql, account);

    if (account.alliance_id !== null) {
      if (alliance.disband) {
        // Cascades to its invites, powerups, relationships and chat.
        await sql(`DELETE FROM bym.alliance WHERE id = ?`, [account.alliance_id]);
      } else if (alliance.successor) {
        await sql(`UPDATE bym."user" SET alliance_role = ? WHERE userid = ?`, [AllianceRole.LEADER, alliance.successor.userid]);
        await sql(`UPDATE bym.alliance SET leader_userid = ?, leader_name = ? WHERE id = ?`, [
          alliance.successor.userid,
          alliance.successor.username,
          account.alliance_id,
        ]);
      }
    }

    const worldid = await mainWorld(sql, u);
    if (worldid) await sql(`UPDATE bym.world SET player_count = GREATEST(player_count - 1, 0) WHERE uuid = ?`, [worldid]);

    const defenders = await capturedDefenders(tx, u, worldid);
    if (defenders.baseids.length) {
      for (const owner of defenders.ownerUids) {
        const ownerSave = await tx.findOne(Save, { userid: owner, type: BaseType.MAIN });
        if (!ownerSave) continue;
        ownerSave.outposts = ownerSave.outposts.filter((outpost) => !defenders.baseids.includes(outpost[2]));
        tx.persist(ownerSave);
      }
      await tx.flush();
      rows["saves of captured defenders (other players')"] = await tx.nativeDelete(Save, {
        baseid: { $in: defenders.baseids },
      });
    }
    if (defenders.coords.length) {
      rows["captured Map Room 3 defender cells"] = await tx.nativeDelete(WorldMapCell, {
        $and: [
          { $or: defenders.coords.map(([x, y]) => ({ x, y })) },
          { world: worldid! },
          { map_version: MapRoomVersion.V3 },
          { base_type: EnumYardType.FORTIFICATION },
        ],
      });
    }

    for (const step of beforeDeleteSteps(u)) {
      const changed = await sql(
        `UPDATE bym.${step.table} SET ${step.set} WHERE ${step.where} RETURNING 1`,
        [...step.setParams, ...step.params]
      );
      rows[step.label] = changed.length;
    }
    for (const step of deleteSteps(u)) {
      const gone = await sql(`DELETE FROM bym.${step.table} WHERE ${step.where} RETURNING 1`, step.params);
      rows[step.label] = gone.length;
    }
    for (const step of updateSteps(u, account.username)) {
      const changed = await sql(
        `UPDATE bym.${step.table} SET ${step.set} WHERE ${step.where} RETURNING 1`,
        [...step.setParams, ...step.params]
      );
      rows[step.label] = changed.length;
    }

    return alliance.text;
  });
  markCellRows(cells);

  // Redis, once the database has let go of the account.
  const footprint = await redisFootprint(redis, account, basesaveids, others);
  if (account.alliance_id !== null) footprint.keys.push(...allianceSightInvalidationKeys(account.alliance_id));
  if (footprint.keys.length) await redis.send("DEL", footprint.keys);
  for (const { key, lines } of footprint.chat) {
    for (const line of new Set(lines)) await redis.send("LREM", [key, "0", line]);
  }
  for (const row of new Set(footprint.botCheckRows)) await redis.send("LREM", [BOT_CHECK_LOG_KEY, "0", row]);
  for (const key of [...footprint.ignoreLists, ...footprint.playLists]) await redis.send("SREM", [key, String(u)]);

  return {
    account,
    rows,
    alliance: allianceText,
    redis: {
      keys: footprint.keys,
      chatLines: footprint.chat.reduce((sum, { lines }) => sum + lines.length, 0),
      botCheckRows: footprint.botCheckRows.length,
      ignoreLists: footprint.ignoreLists.length,
      playLists: footprint.playLists.length,
    },
  };
};
