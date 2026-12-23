import type { EntityManager } from "@mikro-orm/postgresql";

import { Message } from "../../database/models/message.model.js";
import { Thread } from "../../database/models/thread.model.js";
import { Truce } from "../../database/models/truce.model.js";
import { MessageType } from "../../enums/MessageType.js";
import { FilterFrontendKeys } from "../../utils/FrontendKey.js";
import { allianceInviteFields } from "../alliance/inviteMail.js";
import { cardOf, CARD_COLUMNS, CARD_JOIN, placeholders, type CardRow } from "../friends/friendViews.js";
import { ATTACK_NOTICE_TYPES } from "../maproom/v2/outpostNotices.js";
import { DELETED_PLAYER_NAME } from "../privacy/deleteAccount.js";
import { findInviteOutposts, inviteFields, inviteViewer } from "./inviteRules.js";
import { previewText } from "./mailStatus.js";
import { isGameTeamSender, moderatorsAmong } from "./modMail.js";
import { onlinePlayers } from "../user/online.js";
import { seenStepOf, type SeenStep } from "../user/seenStep.js";
import { isServerSender, SUPPORT_SENDER, SUPPORT_SENDER_NAME, SYSTEM_SENDER, SYSTEM_SENDER_NAME } from "./systemSender.js";
import { TRUCE_REQUEST_LIFETIME, truceEndsAt } from "./truceTimes.js";

/**
 * The chat's Messages tab (beta 13): one conversation per player, made of
 * every mail thread the two have, oldest thread and newest alike. The threads
 * stay as they are (an older game page still reads them, and a truce or an
 * invitation belongs to its own thread), so nothing is moved or copied.
 *
 * - The game team (`SUPPORT_SENDER`) has a conversation per thread: an answer
 *   must go to the bug report it is about.
 * - The game's own notices (`SYSTEM_SENDER`) are one conversation, without
 *   the attack notices: those are on the Notice Board (`attackNotices.ts`).
 * - Every read starts from `me`, the signed-in player, on every row: nobody's
 *   messages can be named by an id from the page. Another two players'
 *   conversation reads as an empty one.
 * - A blocked player's conversation is not listed or counted, as the mailbox
 *   left it out (blocks of moderators and admins never hide theirs; the
 *   caller passes `blocksIgnoringStaff`).
 */

/** The most conversations a list holds, the newest. */
export const CONVERSATION_LIMIT = 200;
/** Messages in one read of a conversation; older ones by `before`. */
export const CONVERSATION_PAGE = 60;

/** Who a conversation is with. */
export interface ConversationWith {
  /** Their account number; {@link SYSTEM_SENDER} or {@link SUPPORT_SENDER} for the game's. */
  userid: number;
  /** The game team's thread; 0 with anyone else. */
  thread: number;
  name: string;
  /** Their critter, and their visible photo's upload number (null for the critter). */
  pic: string | null;
  photo: number | null;
  level: number | null;
  /** Their account is gone: nothing can be sent. */
  deleted: 0 | 1;
  /** On the moderators list, or an admin (never both). */
  mod: 0 | 1;
  gm: 0 | 1;
  /** How recently they were about, as the Friends list shows it; null when they hide it, or for the game's own. */
  seen: SeenStep | null;
}

export interface ConversationRow extends ConversationWith {
  /** The last message: its first line, its kind, whether the player sent it, unix seconds. */
  last: string;
  lasttype: string;
  mine: 0 | 1;
  time: number;
  unread: number;
  /** The last message is a truce request or an alliance invite nobody has answered yet. */
  waiting: 0 | 1;
  /** An alliance invite: the alliance's name. */
  alliance: string | null;
}

const attackTypes = [...ATTACK_NOTICE_TYPES];
const NOT_ATTACK = `m.messagetype NOT IN (${placeholders(attackTypes)})`;
/** The other party of a message of the player's (one bound value). */
const OTHER = "CASE WHEN m.userid = ? THEN m.targetid ELSE m.userid END";
/** Unread by the player (two bound values). */
const UNREAD = "((m.userid = ? AND m.user_unread = 1) OR (m.targetid = ? AND m.target_unread = 1))";

/** Names, faces and badges for `ids`, the game's own senders and deleted accounts included. */
const describe = async (em: EntityManager, ids: readonly number[], now: number): Promise<Map<number, Omit<ConversationWith, "thread">>> => {
  const players = [...new Set(ids.filter((id) => !isServerSender(id)))];
  const found = new Map<number, Omit<ConversationWith, "thread">>();
  const nobody = { pic: null, photo: null, level: null, deleted: 0, mod: 0, gm: 0, seen: null } as const;
  found.set(SYSTEM_SENDER, { userid: SYSTEM_SENDER, name: SYSTEM_SENDER_NAME, ...nobody });
  found.set(SUPPORT_SENDER, { userid: SUPPORT_SENDER, name: SUPPORT_SENDER_NAME, ...nobody });
  if (players.length === 0) return found;
  const [rows, mods, online] = await Promise.all([
    em.execute<(CardRow & { hide_online: boolean; last_seen_at: Date | string | null })[]>(`SELECT ${CARD_COLUMNS}, u.hide_online, u.last_seen_at FROM ${CARD_JOIN} WHERE u.userid IN (${placeholders(players)})`, players),
    moderatorsAmong(em, players),
    onlinePlayers(players, now),
  ]);
  for (const row of rows) {
    const { username, ...card } = cardOf(row);
    const gm = isGameTeamSender(card.userid);
    const lastSeen = row.last_seen_at ? Math.floor(new Date(row.last_seen_at).getTime() / 1000) : null;
    found.set(card.userid, {
      ...card,
      name: username,
      deleted: 0,
      mod: mods.has(card.userid) && !gm ? 1 : 0,
      gm: gm ? 1 : 0,
      seen: seenStepOf(!!row.hide_online, online.has(card.userid), lastSeen, now),
    });
  }
  for (const id of players) {
    if (!found.has(id)) found.set(id, { userid: id, name: DELETED_PLAYER_NAME, ...nobody, deleted: 1 });
  }
  return found;
};

/** The player's conversations, the newest first. */
export const listConversations = async (
  em: EntityManager,
  me: number,
  blocked: readonly number[],
  now: number,
): Promise<ConversationRow[]> => {
  const rows = await em.execute<
    {
      other: number | string;
      thread: number | string;
      sender: number | string;
      message: string | null;
      messagetype: string;
      updatetime: number | string;
      unread: number | string;
      waiting: number | string;
      alliance: string | null;
    }[]
  >(
    `WITH mine AS (
       SELECT m.userid AS sender, m.message, m.messagetype, m.updatetime, m.created_at, m.id, m.threadid,
              m.allianceinviteid,
              ${OTHER} AS other, CASE WHEN ${UNREAD} THEN 1 ELSE 0 END AS unread
         FROM bym.message m
        WHERE (m.userid = ? OR m.targetid = ?) AND ${NOT_ATTACK}
     ), split AS (
       SELECT mine.*, CASE WHEN other = ${SUPPORT_SENDER} THEN threadid ELSE 0 END AS thread FROM mine
     ), ranked AS (
       SELECT split.*, sum(unread) OVER (PARTITION BY other, thread) AS unread_all,
              row_number() OVER (PARTITION BY other, thread ORDER BY created_at DESC, id DESC) AS place
         FROM split
     )
     SELECT ranked.other, ranked.thread, ranked.sender, ranked.message, ranked.messagetype, ranked.updatetime,
            ranked.unread_all AS unread, a.name AS alliance,
            CASE WHEN (t.status = 'requested' AND t.created_at > to_timestamp(?)) OR i.status = 'pending' THEN 1 ELSE 0 END AS waiting
       FROM ranked
       LEFT JOIN bym.thread h ON ranked.messagetype = 'trucerequest' AND h.threadid = ranked.threadid
       LEFT JOIN bym.truce t ON t.id = h.truce_id
       LEFT JOIN bym.alliance_invite i ON ranked.messagetype = 'allianceinvite' AND i.id = ranked.allianceinviteid
       LEFT JOIN bym.alliance a ON a.id = i.alliance_id
      WHERE place = 1 ${blocked.length ? `AND ranked.other NOT IN (${placeholders(blocked)})` : ""}
      ORDER BY ranked.created_at DESC, ranked.id DESC
      LIMIT ${CONVERSATION_LIMIT}`,
    [me, me, me, me, me, ...attackTypes, now - TRUCE_REQUEST_LIFETIME, ...blocked],
  );
  const people = await describe(em, rows.map((row) => Number(row.other)), now);
  return rows.map((row) => ({
    ...people.get(Number(row.other))!,
    thread: Number(row.thread),
    last: previewText(row.message),
    lasttype: row.messagetype,
    mine: Number(row.sender) === me ? 1 : 0,
    time: Number(row.updatetime) || 0,
    unread: Number(row.unread),
    waiting: Number(row.waiting) === 1 ? 1 : 0,
    alliance: row.alliance ?? null,
  }));
};

/** How many messages of the player's are unread in the Messages tab: attack notices and blocked players left out. */
export const unreadInMessages = async (em: EntityManager, me: number, blocked: readonly number[]): Promise<number> => {
  const [row] = await em.execute<{ unread: number | string }[]>(
    `SELECT count(*) AS unread FROM bym.message m
      WHERE ${UNREAD} AND ${NOT_ATTACK}
        ${blocked.length ? `AND ${OTHER} NOT IN (${placeholders(blocked)})` : ""}`,
    [me, me, ...attackTypes, ...(blocked.length ? [me, ...blocked] : [])],
  );
  return Number(row?.unread ?? 0);
};

/** One message as the mail routes send it, with what a conversation adds. */
export type ConversationMessage = Record<string, unknown> & {
  id: string;
  /** The first message of its thread, whose subject is shown. */
  first: 0 | 1;
  /** On a truce request or an invitation to move: it is its thread's latest, the one an answer goes to. */
  current: 0 | 1;
};

export interface Conversation {
  with: ConversationWith;
  /** The player's own face, for their lines. */
  me: Pick<ConversationWith, "pic" | "photo">;
  /** Oldest first. */
  messages: ConversationMessage[];
  /** There are older ones: ask again with `before` the first message's id. */
  more: 0 | 1;
  /** The thread a plain message goes to: their newest, 0 to start one. */
  replythread: number;
  /** The thread a new truce request goes to: their newest that never had one, 0 to start one. */
  trucethread: number;
}

/** Which conversation: the other player, and with the game team the thread. */
export interface ConversationKey {
  userid: number;
  thread: number;
  /** Older than this message. */
  before?: string;
}

/**
 * One conversation of `me`'s. The first page marks everything in it read.
 * With a player never written to, it is empty: a first message can be sent.
 * Null when `key` names nobody (no such account and no messages).
 */
export const readConversation = async (
  em: EntityManager,
  me: number,
  key: ConversationKey,
  now: number,
): Promise<Conversation | null> => {
  const team = key.userid === SUPPORT_SENDER;
  if (key.userid === me || (team && !(key.thread > 0))) return null;
  const pair = `((m.userid = ? AND m.targetid = ?) OR (m.userid = ? AND m.targetid = ?))${team ? " AND m.threadid = ?" : ""} AND ${NOT_ATTACK}`;
  const bound = [me, key.userid, key.userid, me, ...(team ? [key.thread] : []), ...attackTypes];

  const found = await em.execute<{ id: string; first: boolean; current: boolean }[]>(
    `WITH mine AS (
       SELECT m.id, m.created_at,
              row_number() OVER (PARTITION BY m.threadid ORDER BY m.created_at, m.id) = 1 AS first,
              row_number() OVER (PARTITION BY m.threadid, m.messagetype ORDER BY m.created_at DESC, m.id DESC) = 1 AS current
         FROM bym.message m WHERE ${pair}
     )
     SELECT id, first, current FROM mine
      ${key.before ? "WHERE (created_at, id) < (SELECT created_at, id FROM mine WHERE id = ?)" : ""}
      ORDER BY created_at DESC, id DESC
      LIMIT ${CONVERSATION_PAGE + 1}`,
    [...bound, ...(key.before ? [key.before] : [])],
  );
  const people = await describe(em, [key.userid, me], now);
  const person = people.get(key.userid)!;
  const mine = people.get(me)!;
  if (found.length === 0 && (person.deleted || isServerSender(key.userid))) return null;

  if (!key.before) {
    await em.execute(
      `UPDATE bym.message m
          SET user_unread = CASE WHEN m.userid = ? THEN 0 ELSE m.user_unread END,
              target_unread = CASE WHEN m.targetid = ? THEN 0 ELSE m.target_unread END
        WHERE ${pair} AND ${UNREAD}`,
      [me, me, ...bound, me, me],
    );
  }

  const page = found.slice(0, CONVERSATION_PAGE).reverse();
  const threads = isServerSender(key.userid)
    ? []
    : await em.find(
        Thread,
        { $or: [{ userid: me, targetid: key.userid }, { userid: key.userid, targetid: me }] },
        { orderBy: { threadid: "DESC" }, populate: ["lastMessage"] },
      );
  // Newest by what was said last in it, not by when it was started.
  threads.sort((a, b) => (Number(b.lastMessage?.updatetime) || 0) - (Number(a.lastMessage?.updatetime) || 0) || b.threadid - a.threadid);

  return {
    with: { ...person, thread: team ? key.thread : 0 },
    me: { pic: mine.pic, photo: mine.photo },
    messages: await messagesOf(em, me, page, threads, now),
    more: found.length > CONVERSATION_PAGE ? 1 : 0,
    replythread: team ? key.thread : (threads[0]?.threadid ?? 0),
    trucethread: threads.find((thread) => !thread.trucestate)?.threadid ?? 0,
  };
};

/** The page's messages in order, each with its truce, invitation or alliance invite as it stands now. */
const messagesOf = async (
  em: EntityManager,
  me: number,
  page: readonly { id: string; first: boolean; current: boolean }[],
  threads: readonly Thread[],
  now: number,
): Promise<ConversationMessage[]> => {
  if (page.length === 0) return [];
  const rows = await em.find(Message, { id: { $in: page.map((row) => row.id) } }, { refresh: true });
  const byId = new Map(rows.map((row) => [row.id, row]));
  const threadsById = new Map(threads.map((thread) => [thread.threadid, thread]));
  const truceIds = threads.flatMap((thread) => (thread.truce_id ? [thread.truce_id] : []));
  const [truces, outposts, alliances, viewer] = await Promise.all([
    truceIds.length ? em.find(Truce, { id: { $in: truceIds } }) : [],
    findInviteOutposts(em, rows.filter((row) => row.messagetype === MessageType.MIGRATE_REQUEST).map((row) => row.baseid)),
    allianceInviteFields(em, rows.map((row) => row.allianceinviteid)),
    inviteViewer(em, me),
  ]);
  const trucesById = new Map(truces.map((truce) => [truce.id, truce]));

  return page.flatMap(({ id, first, current }, index) => {
    const message = byId.get(id);
    if (!message) return [];
    message.selectUnread(me);
    message.messageid = String(index);
    const thread = threadsById.get(message.threadid);
    const truce = thread?.truce_id ? trucesById.get(thread.truce_id) : undefined;
    return [
      {
        ...FilterFrontendKeys(message),
        reportid: "0",
        id,
        first: first ? 1 : 0,
        current: current ? 1 : 0,
        ...(message.messagetype === MessageType.TRUCE_REQUEST && {
          trucestate: current ? (thread?.trucestate ?? null) : null,
          truceexpire: current && truce ? truceEndsAt(truce) : null,
        }),
        ...(message.messagetype === MessageType.MIGRATE_REQUEST && inviteFields(message, outposts, now, viewer)),
        ...(message.allianceinviteid != null && alliances.get(message.allianceinviteid)),
      },
    ];
  });
};
