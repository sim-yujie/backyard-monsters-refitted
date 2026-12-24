import type { ConversationMessage, ConversationRow, Person } from "@/api/messages";
import { allianceInviteOf, dayText, threadItems, type MailItem } from "@/game/mail/mailbox";
import type { ThreadTruce } from "@/game/mail/mailbox";
import { SUPPORT_SENDER, SYSTEM_SENDER } from "@/game/mail/mailbox";

/**
 * What the Messages tab says (beta 13), worked out from what the server sent.
 * Pure; `ui/messages/MessagesPane.ts` draws it.
 */

/** A message ready to draw: the mail's own reading of it, and what the conversation adds. */
export interface Line extends MailItem {
  readonly id: string;
  readonly threadid: number;
  readonly subject: string;
  readonly first: boolean;
  /** Its thread's latest request: the one that can be answered. */
  readonly current: boolean;
  /** On a truce request that is current, where it stands. */
  readonly truce: ThreadTruce | null;
}

export const linesOf = (messages: readonly ConversationMessage[], myId: number): Line[] => {
  const items = threadItems(messages, myId);
  return messages.map((message, at) => ({
    ...items[at]!,
    id: message.id,
    threadid: Number(message.threadid),
    subject: message.subject ?? "",
    first: Number(message.first) === 1,
    current: Number(message.current) === 1,
    allianceInvite: allianceInviteOf(message),
    truce:
      message.messagetype === "trucerequest" && message.trucestate
        ? { status: message.trucestate, until: Number(message.truceexpire) > 0 ? Number(message.truceexpire) : null }
        : null,
  }));
};

/** The list's words for a last message that is a request or an answer to one, rather than its text. */
const KINDS: Readonly<Record<string, string>> = {
  trucerequest: "Truce request",
  truceaccept: "Truce accepted",
  trucereject: "Truce turned down",
  migraterequest: "Invitation to move",
  migraterevoke: "Invitation withdrawn",
  allianceinvite: "Alliance invite",
};

export const lastLine = (row: Pick<ConversationRow, "last" | "lastType" | "mine" | "waiting" | "alliance">): string => {
  const kind = KINDS[row.lastType];
  if (kind && row.lastType === "allianceinvite" && row.alliance) return `${row.mine ? "You: " : ""}${kind}: ${row.alliance}`;
  if (kind && row.waiting) return row.mine ? `You: ${kind}, no answer yet` : `${kind}: waiting for you`;
  return `${row.mine ? "You: " : ""}${kind ?? row.last}`;
};

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** The list's short time: "now", "4 min", "3 h", then the day of the week, then the date. */
export const shortTime = (time: number, now: number): string => {
  const ago = Math.max(0, now - time);
  if (ago < 60) return "now";
  if (ago < 3_600) return `${Math.floor(ago / 60)} min`;
  if (ago < 86_400) return `${Math.floor(ago / 3_600)} h`;
  if (ago < 6 * 86_400) return DAYS[new Date(time * 1000).getDay()]!;
  return dayText(time);
};

/** "10:02" on the player's own clock. */
export const clockText = (time: number): string => {
  const date = new Date(time * 1000);
  return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
};

/** The words between two days' messages: "Today", "Yesterday", "12 Sep", with the year once it is another. */
export const dayLabel = (time: number, now: number): string => {
  const start = (at: number): number => new Date(at * 1000).setHours(0, 0, 0, 0);
  const days = Math.round((start(now) - start(time)) / 86_400_000);
  if (days <= 0) return "Today";
  if (days === 1) return "Yesterday";
  const year = new Date(time * 1000).getFullYear();
  return year === new Date(now * 1000).getFullYear() ? dayText(time) : `${dayText(time)} ${year}`;
};

/** A player, not the game's notices or the game team. */
export const isPlayer = (person: Pick<Person, "userid">): boolean =>
  person.userid !== SYSTEM_SENDER && person.userid !== SUPPORT_SENDER;
