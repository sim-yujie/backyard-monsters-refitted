import type { EntityManager, PostgreSqlDriver } from "@mikro-orm/postgresql";

import { AllianceMessageType } from "../../enums/Alliance.js";
import { EMPTY_PIN_SET } from "./emptyPin.js";
import { lockAlliance, lockMembership } from "./membership.js";
import { AllianceAction, can } from "./permissions.js";

/**
 * The message pinned at the top of an alliance's chat (beta 14; owner,
 * 31 Dec 2026): one at a time, any member's, put there and taken off by the
 * Leader and Officers (`AllianceAction.PIN_MESSAGE`). Taking it off removes the
 * pin only, never the message.
 *
 * `bym.alliance_pin` keeps a copy of the words, so the pin outlives the line in
 * the chat's rolling history. Names are read as they are now. A pin whose
 * author is banned or deleted is not shown.
 */

type Em = EntityManager<PostgreSqlDriver>;

/** The pinned message, as the chat box shows it. */
export interface AlliancePin {
  /** The pinned line's id, as the chat history names it. */
  id: string;
  userId: number;
  displayName: string;
  body: string;
  /** When it was said (ms). */
  ts: number;
  /** Who pinned it; null once their account is deleted. */
  by: string | null;
}

/** What is pinned (null: nothing), and which change it is: the higher `rev` is the newer. */
export interface PinState {
  rev: number;
  pin: AlliancePin | null;
}

/** Why a pin or unpin was turned down: no rank for it, or the message is no longer in the chat. */
export type PinRefusal = "rights" | "gone";

/** `changed`: whether there is news to tell the room. */
export type PinResult = { ok: true; changed: boolean; state: PinState } | { ok: false; reason: PinRefusal };

interface PinRow {
  rev: number;
  message_id: string | null;
  author_id: number | null;
  body: string | null;
  said_at: Date | string | null;
  author: string | null;
  banned: boolean | null;
  by_name: string | null;
}

/** The pin of an alliance's chat as it is now. */
export const readAlliancePin = async (em: Em, allianceId: number): Promise<PinState> => {
  const [row] = await em.execute<PinRow[]>(
    `SELECT p.rev, p.message_id, p.author_id, p.body, a.username AS author, a.banned, b.username AS by_name,
            p.said_at
       FROM bym.alliance_pin p
       LEFT JOIN bym."user" a ON a.userid = p.author_id
       LEFT JOIN bym."user" b ON b.userid = p.pinned_by
      WHERE p.alliance_id = ?`,
    [allianceId]
  );

  if (!row) return { rev: 0, pin: null };
  if (row.message_id === null || row.author_id === null || row.author === null || row.banned) return { rev: row.rev, pin: null };

  return {
    rev: row.rev,
    pin: {
      id: String(row.message_id),
      userId: row.author_id,
      displayName: row.author,
      body: row.body ?? "",
      ts: row.said_at ? new Date(row.said_at).getTime() : 0,
      by: row.by_name,
    },
  };
};

/** Whether a player may pin in this alliance's chat, read from the database. */
export const mayPin = async (em: Em, allianceId: number, userid: number): Promise<boolean> => {
  const [row] = await em.execute<{ alliance_id: number | null; alliance_role: Parameters<typeof can>[0] }[]>(
    `SELECT alliance_id, alliance_role FROM bym."user" WHERE userid = ?`,
    [userid]
  );
  return row?.alliance_id === allianceId && can(row.alliance_role, AllianceAction.PIN_MESSAGE);
};

/**
 * Locks the alliance, then the player, as every membership change does
 * (`membership.ts`), and says whether they may pin: two pins at once take
 * turns, and one racing a demotion or a kick is judged by the rank that is
 * left.
 */
const allowedUnderLock = async (em: Em, allianceId: number, userid: number): Promise<boolean> => {
  if (!(await lockAlliance(em, allianceId))) return false;
  const member = await lockMembership(em, userid);
  return member?.alliance_id === allianceId && can(member.alliance_role, AllianceAction.PIN_MESSAGE);
};

/**
 * Pins a message in place of any other. Only a message a member said, still in
 * this alliance's history: the chat's own lines (joins, alerts) are refused.
 * Pinning what is pinned already changes nothing.
 */
export const pinAllianceMessage = async (em: Em, allianceId: number, userid: number, messageId: number): Promise<PinResult> =>
  await em.transactional(async (tx): Promise<PinResult> => {
    if (!(await allowedUnderLock(tx, allianceId, userid))) return { ok: false, reason: "rights" };

    const before = await readAlliancePin(tx, allianceId);
    if (before.pin?.id === String(messageId)) return { ok: true, changed: false, state: before };

    const pinned = await tx.execute<{ rev: number }[]>(
      `INSERT INTO bym.alliance_pin AS p (alliance_id, message_id, author_id, body, said_at, pinned_by, pinned_at)
       SELECT m.alliance_id, m.id, m.user_id, m.body, m.created_at, ?, now()
         FROM bym.alliance_message m JOIN bym."user" u ON u.userid = m.user_id
        WHERE m.id = ? AND m.alliance_id = ? AND m.message_type = ? AND u.banned IS NOT TRUE
       ON CONFLICT (alliance_id) DO UPDATE SET
         rev = p.rev + 1, message_id = excluded.message_id, author_id = excluded.author_id, body = excluded.body,
         said_at = excluded.said_at, pinned_by = excluded.pinned_by, pinned_at = excluded.pinned_at
       RETURNING rev`,
      [userid, messageId, allianceId, AllianceMessageType.MESSAGE]
    );
    if (pinned.length === 0) return { ok: false, reason: "gone" };

    return { ok: true, changed: true, state: await readAlliancePin(tx, allianceId) };
  });

/**
 * Takes the pin off, if it is still the message named: an unpin that crosses
 * another Officer's new pin leaves the new one.
 */
export const unpinAllianceMessage = async (em: Em, allianceId: number, userid: number, messageId: number): Promise<PinResult> =>
  await em.transactional(async (tx): Promise<PinResult> => {
    if (!(await allowedUnderLock(tx, allianceId, userid))) return { ok: false, reason: "rights" };

    const gone = await tx.execute<{ rev: number }[]>(
      `UPDATE bym.alliance_pin SET ${EMPTY_PIN_SET} WHERE alliance_id = ? AND message_id = ? RETURNING rev`,
      [allianceId, messageId]
    );

    return { ok: true, changed: gone.length > 0, state: await readAlliancePin(tx, allianceId) };
  });

/** A banned player's words come off every pin; the alliances whose pin went, each with its new state. */
export const dropPinsBy = async (em: Em, userid: number): Promise<{ allianceId: number; state: PinState }[]> => {
  const rows = await em.execute<{ alliance_id: number; rev: number }[]>(
    `UPDATE bym.alliance_pin SET ${EMPTY_PIN_SET} WHERE author_id = ? RETURNING alliance_id, rev`,
    [userid]
  );
  return rows.map(({ alliance_id, rev }) => ({ allianceId: alliance_id, state: { rev, pin: null } }));
};
