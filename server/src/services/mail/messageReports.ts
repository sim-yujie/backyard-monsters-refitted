import type { EntityManager } from "@mikro-orm/postgresql";

import type { HistoryEntry } from "../../chat/chatProtocol.js";
import { AllianceMessageType } from "../../enums/Alliance.js";
import { MessageType } from "../../enums/MessageType.js";
import { SNAPSHOT_AFTER, SNAPSHOT_BEFORE } from "../admin/chatCases.js";
import { recordChatReport, type ChatReportResult } from "../chat/chatReports.js";
import { placeholders } from "../friends/friendViews.js";
import { isServerSender } from "./systemSender.js";

/**
 * A report of one private message (owner, beta 13), kept and shown to the
 * staff exactly as a report of a world chat line is (`chatReports.ts`,
 * `admin/chatCases.ts`): the message, and the few lines around it the chat's
 * reports keep ({@link SNAPSHOT_BEFORE} before, {@link SNAPSHOT_AFTER} after),
 * copied when it was reported. Nothing else of the conversation is stored or
 * shown, and later messages never join the copy: the "room" is a key the chat
 * log does not know.
 *
 * Who may report what is read from the message itself, never from the page:
 * only somebody it was written to, so only one of the two players, and only
 * the other one's message. The page sends the message's id and nothing else;
 * the words, the time and the sender are the server's own.
 */

/** What a player writes to another. The game's notices and an alliance invite's set words are not theirs. */
const WRITTEN: readonly string[] = [
  MessageType.MESSAGE,
  MessageType.TRUCE_REQUEST,
  MessageType.TRUCE_ACCEPT,
  MessageType.TRUCE_REJECT,
  MessageType.MIGRATE_REQUEST,
  MessageType.MIGRATE_REVOKE,
];

/** The longest message there is (`SendMessageSchema`): a report keeps it whole. */
const MAX_TEXT = 580;

/** The report list's "room" of two players' messages; the same whoever reports. */
export const messageChannel = (one: number, other: number): string => `mail:${Math.min(one, other)}-${Math.max(one, other)}`;

export interface MessageReport extends ChatReportResult {
  reported: number;
  channel: string;
  text: string;
}

interface Row {
  id: string;
  userid: number;
  username: string | null;
  message: string | null;
  created_at: Date | string;
}

/** Reports message `id` for `me`; null when it is not a message another player wrote to them. */
export const reportMessage = async (em: EntityManager, me: number, id: string): Promise<MessageReport | null> => {
  const [found] = await em.execute<{ userid: number; message: string | null; created_at: Date | string }[]>(
    `SELECT userid, message, created_at FROM bym.message
      WHERE id = ? AND targetid = ? AND userid <> ? AND messagetype IN (${placeholders([...WRITTEN])})`,
    [id, me, me, ...WRITTEN],
  );
  if (!found || !found.message || isServerSender(Number(found.userid))) return null;
  const reported = Number(found.userid);

  const near = (side: "<=" | ">", order: string, limit: number) =>
    `(SELECT m.id, m.userid, u.username, m.message, m.created_at
        FROM bym.message m LEFT JOIN bym."user" u ON u.userid = m.userid
       WHERE ((m.userid = ? AND m.targetid = ?) OR (m.userid = ? AND m.targetid = ?))
         AND m.messagetype IN (${placeholders([...WRITTEN])}) AND m.message <> ''
         AND (m.created_at, m.id) ${side} (SELECT created_at, id FROM bym.message WHERE id = ?)
       ORDER BY m.created_at ${order}, m.id ${order} LIMIT ${limit})`;
  const bound = [me, reported, reported, me, ...WRITTEN, id];
  const rows = await em.execute<Row[]>(
    `${near("<=", "DESC", SNAPSHOT_BEFORE + 1)} UNION ALL ${near(">", "ASC", SNAPSHOT_AFTER)} ORDER BY created_at, id`,
    [...bound, ...bound],
  );
  const lines = rows.map(
    (row): HistoryEntry => ({
      userId: Number(row.userid),
      displayName: row.username ?? `#${row.userid}`,
      picSquare: null,
      allianceImage: null,
      body: row.message ?? "",
      messageType: AllianceMessageType.MESSAGE,
      ts: new Date(row.created_at).getTime(),
    }),
  );

  const channel = messageChannel(me, reported);
  const ts = new Date(found.created_at).getTime();
  const result = await recordChatReport(em, { reporter: me, reported, channel, message: found.message, ts }, lines, MAX_TEXT);
  return { ...result, reported, channel, text: found.message };
};
