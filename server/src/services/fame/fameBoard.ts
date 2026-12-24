import type { EntityManager } from "@mikro-orm/postgresql";

import { photoColumn, photoJoin, photoOf } from "../profile/visiblePhoto.js";

/**
 * The monthly "Most helpful" list (beta 13, owner 22 Dec 2026), the
 * Leaderboard's second tab: players by fame received this calendar month
 * (UTC), fresh on the 1st, no prize. A tie goes to whoever reached the number
 * first. Banned players and bots are left out, as on the empire board. Counts
 * only: who gave the fame, and why, is the receiver's alone.
 *
 * LOAD: read when the tab opens, over the month's rows only
 * (`fame_given_at`), at most about four per giver.
 */

export const FAME_BOARD_SIZE = 100;

export interface FameBoardRow {
  readonly rank: number;
  readonly userId: number;
  readonly name: string;
  readonly pic: string | null;
  readonly photo: number | null;
  /** Fame received this month. */
  readonly fame: number;
}

export interface FameBoard {
  /** The month's first moment and the next one's, unix seconds. */
  readonly startsAt: number;
  readonly endsAt: number;
  readonly top: FameBoardRow[];
  /** The caller's own row; null with no fame this month. */
  readonly you: FameBoardRow | null;
}

export const fameBoard = async (em: EntityManager, userid: number, now: Date = new Date()): Promise<FameBoard> => {
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
  const rows = await em.execute<
    { rank: number | string; userid: number | string; username: string; pic_square: string | null; photo: number | string | null; fame: number | string }[]
  >(
    // The latest fame is the one that reached the number.
    `SELECT * FROM (
       SELECT row_number() OVER (ORDER BY f.fame DESC, f.reached, u.userid) AS rank,
              u.userid, u.username, u.pic_square, f.fame, ${photoColumn("p", "u")}
         FROM (SELECT receiver_userid, count(*) AS fame, max(given_at) AS reached
                 FROM bym.fame WHERE given_at >= ? AND given_at < ? GROUP BY receiver_userid) f
         JOIN bym."user" u ON u.userid = f.receiver_userid
         ${photoJoin("p", "u")}
        WHERE u.banned = false AND NOT EXISTS (SELECT 1 FROM bym.bot b WHERE b.userid = u.userid)
     ) ranked WHERE rank <= ? OR userid = ? ORDER BY rank`,
    [start, end, FAME_BOARD_SIZE, userid],
  );
  const board = rows.map((row): FameBoardRow => ({
    rank: Number(row.rank),
    userId: Number(row.userid),
    name: row.username,
    pic: row.pic_square ?? null,
    photo: photoOf(row.photo),
    fame: Number(row.fame),
  }));
  return {
    startsAt: start.getTime() / 1000,
    endsAt: end.getTime() / 1000,
    top: board.filter((row) => row.rank <= FAME_BOARD_SIZE),
    you: board.find((row) => row.userId === userid) ?? null,
  };
};
