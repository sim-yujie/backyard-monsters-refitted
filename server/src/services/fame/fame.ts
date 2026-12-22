import type { EntityManager } from "@mikro-orm/postgresql";

import { ALL_BANNERS } from "../../game-data/banners.js";
import {
  FAME_BANNER,
  FAME_BANNER_AT,
  FAME_MIN_LEVEL,
  FAME_REASONS,
  FAME_SAME_PLAYER_DAYS,
  type FameReason,
} from "../../game-data/fame.js";
import { weekEndsAt, weekOf } from "../alliance/allianceProgress.js";
import { grantBanner } from "../banners/banners.js";
import { notifyFriend } from "../friends/friendNotifications.js";
import { blockedIdsOf } from "../friends/friendRules.js";
import { playerLevel } from "../profile/playerLevel.js";

/**
 * Giving fame (beta 13, owner 22 Dec 2026; the numbers and reasons are in
 * `game-data/fame.ts`, the table in `20270122_CreateFame.ts`).
 *
 * One fame a week, not saved up; the week starts on Monday 00:00 UTC, as the
 * alliance goals' does (`weekOf`). The giver must be level 20 or more. Never
 * to oneself, to a player given fame in the last 4 weeks, when either player
 * blocked the other, or to an account that plays from the same place
 * ({@link samePlace}). It cannot be taken back.
 *
 * WHO KNOWS: the receiver alone learns who gave it and why, in one bell
 * notice. Everything else here answers with totals only; never add a giver or
 * a reason to an answer another player can read.
 */

const DAY_MS = 86_400_000;
const secondsOf = (at: Date): number => Math.floor(at.getTime() / 1000);

/**
 * Why a player cannot give fame now. `unavailable` covers a block on either
 * side, so it never says who blocked whom.
 */
export type FameRefusal = "self" | "notFound" | "unavailable" | "lowLevel" | "samePlace" | "recently" | "usedThisWeek";

/** Whether the viewer can give a player fame now; if not, why, and when that ends (unix seconds). */
export type FameGive =
  | { readonly can: true }
  | { readonly can: false; readonly reason: FameRefusal; readonly nextAt?: number };

const no = (reason: FameRefusal, nextAt?: number): FameGive => ({ can: false, reason, ...(nextAt !== undefined && { nextAt }) });

interface UserRow {
  userid: number | string;
  banned: boolean;
  blocked_users: unknown;
  bot: boolean;
}

/**
 * Which of `others` signed in on the same UTC day as `giver`, from the same
 * network with the same browser agent (owner, 23 Dec 2026: refuse those, a
 * family at home included). Read from the hashed sign-in marks (`play_link`),
 * which are kept 7 days; the hashes change daily, so only the same day matches.
 */
const samePlace = async (em: EntityManager, giver: number, others: readonly number[]): Promise<Set<number>> => {
  const rows = await em.execute<{ userid: number | string }[]>(
    `SELECT DISTINCT o.userid FROM bym.play_link g
       JOIN bym.play_link o ON o.day = g.day AND o.net = g.net AND o.dev = g.dev
      WHERE g.userid = ? AND o.userid = ANY(?::int[])`,
    [giver, `{${others.join(",")}}`],
  );
  return new Set(rows.map((row) => Number(row.userid)));
};

/** Whether `giver` can give each of `receivers` fame now, by player id. */
export const fameGives = async (
  em: EntityManager,
  giver: number,
  receivers: readonly number[],
  now: Date = new Date(),
): Promise<Map<number, FameGive>> => {
  const out = new Map<number, FameGive>();
  const others = [...new Set(receivers)].filter((id) => id !== giver);
  if (receivers.includes(giver)) out.set(giver, no("self"));
  if (others.length === 0) return out;

  const users = await em.execute<UserRow[]>(
    `SELECT u.userid, u.banned, u.blocked_users, EXISTS (SELECT 1 FROM bym.bot b WHERE b.userid = u.userid) AS bot
       FROM bym."user" u WHERE u.userid = ANY(?::int[])`,
    [`{${[giver, ...others].join(",")}}`],
  );
  const byId = new Map(users.map((row) => [Number(row.userid), row]));
  const mine = blockedIdsOf(byId.get(giver)?.blocked_users);
  const level = (await playerLevel(em, giver)) ?? 0;
  // This week's row is always among the last 28 days'.
  const given = await em.execute<{ receiver_userid: number | string; week: string; given_at: Date | string }[]>(
    `SELECT receiver_userid, week::text AS week, given_at FROM bym.fame WHERE giver_userid = ? AND given_at > ?`,
    [giver, new Date(now.getTime() - FAME_SAME_PLAYER_DAYS * DAY_MS)],
  );
  const used = given.some((row) => row.week === weekOf(secondsOf(now)));

  const near = await samePlace(em, giver, others);

  for (const id of others) {
    const user = byId.get(id);
    const last = given.filter((row) => Number(row.receiver_userid) === id).map((row) => new Date(row.given_at).getTime());
    if (!user || user.banned || user.bot) out.set(id, no("notFound"));
    else if (mine.includes(id) || blockedIdsOf(user.blocked_users).includes(giver)) out.set(id, no("unavailable"));
    else if (level < FAME_MIN_LEVEL) out.set(id, no("lowLevel"));
    else if (near.has(id)) out.set(id, no("samePlace"));
    // Before the week: next Monday would be the wrong promise for this player.
    else if (last.length > 0) out.set(id, no("recently", Math.ceil((Math.max(...last) + FAME_SAME_PLAYER_DAYS * DAY_MS) / 1000)));
    else if (used) out.set(id, no("usedThisWeek", weekEndsAt(secondsOf(now))));
    else out.set(id, { can: true });
  }
  return out;
};

/** {@link fameGives} for one player. */
export const fameGive = async (em: EntityManager, giver: number, receiver: number, now: Date = new Date()): Promise<FameGive> =>
  (await fameGives(em, giver, [receiver], now)).get(receiver)!;

/** All the fame a player was ever given. */
export const fameTotal = async (em: EntityManager, userid: number): Promise<number> => {
  const [row] = await em.execute<{ n: number | string }[]>(`SELECT count(*) AS n FROM bym.fame WHERE receiver_userid = ?`, [userid]);
  return Number(row?.n ?? 0);
};

export type GiveFameResult =
  | { readonly outcome: "given"; readonly total: number; readonly give: FameGive }
  | { readonly outcome: "refused"; readonly give: Extract<FameGive, { can: false }> };

/**
 * Gives `receiver` this week's fame. The checks and the row are one
 * transaction, and the row's unique key (giver, week) decides between two
 * requests at once: the later one is refused as `usedThisWeek`. The bell
 * notice is written once it is committed, and never undoes it.
 */
export const giveFame = async (
  em: EntityManager,
  giver: number,
  receiver: number,
  reason: FameReason,
  now: Date = new Date(),
): Promise<GiveFameResult> => {
  const done = await em.transactional(async (tx): Promise<GiveFameResult> => {
    // Fames to one player one at a time, so the 100th is seen by whoever gives it.
    await tx.execute(`SELECT pg_advisory_xact_lock(hashtext('fame'), ?::int)`, [receiver]);
    const give = await fameGive(tx, giver, receiver, now);
    if (!give.can) return { outcome: "refused", give };
    const rows = await tx.execute<{ id: number | string }[]>(
      `INSERT INTO bym.fame (giver_userid, receiver_userid, week, reason, given_at) VALUES (?, ?, ?::date, ?, ?)
       ON CONFLICT (giver_userid, week) DO NOTHING RETURNING id`,
      [giver, receiver, weekOf(secondsOf(now)), reason, now],
    );
    if (!rows[0]) {
      return { outcome: "refused", give: { can: false, reason: "usedThisWeek", nextAt: weekEndsAt(secondsOf(now)) } };
    }
    const total = await fameTotal(tx, receiver);
    // Given even while its painting is not in the game yet (`artPending`), so nobody misses it.
    if (total >= FAME_BANNER_AT) await grantBanner(tx, receiver, FAME_BANNER, now, ALL_BANNERS);
    return { outcome: "given", total, give: await fameGive(tx, giver, receiver, now) };
  });
  if (done.outcome === "given") {
    const [who] = await em.execute<{ username: string }[]>(`SELECT username FROM bym."user" WHERE userid = ?`, [giver]);
    await notifyFriend(em, receiver, { event: "fame", userid: giver, username: who?.username ?? "", reason: FAME_REASONS[reason] }, now);
  }
  return done;
};
