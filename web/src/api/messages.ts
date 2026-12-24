import { get, post } from "./http";
import type { MailMessage } from "./mail";
import { seenStepFrom, type SeenStep } from "./seen";
import type { ApiEnvelope } from "./types";

/**
 * The chat's Messages tab and the Notice Board's attack list (beta 13;
 * `server/src/controllers/mail/conversations.ts`). All are about the
 * signed-in player. Sending, truces and invitations stay with `mail.ts`.
 */

const LIST_PATH = "/api/:apiVersion/player/conversations";
const ONE_PATH = "/api/:apiVersion/player/conversation";
const REPORT_PATH = "/api/:apiVersion/player/reportmessage";
const ATTACKS_PATH = "/api/:apiVersion/player/attacks";

/** Who a conversation is with: 0 the game's notices, -1 the game team (one conversation per `thread`). */
export interface Person {
  readonly userid: number;
  readonly thread: number;
  readonly name: string;
  readonly pic: string | null;
  readonly photo: number | null;
  readonly level: number | null;
  readonly deleted: boolean;
  readonly mod: boolean;
  readonly gm: boolean;
  readonly seen: SeenStep | null;
}

export interface ConversationRow extends Person {
  /** The last message's first line, its kind, and whether the player sent it. */
  readonly last: string;
  readonly lastType: string;
  readonly mine: boolean;
  readonly time: number;
  readonly unread: number;
  /** The last message is a truce request or an alliance invite nobody has answered yet. */
  readonly waiting?: boolean;
  /** An alliance invite: the alliance's name. */
  readonly alliance?: string | null;
}

/** A message as the mail routes send it, with its place in its thread. */
export interface ConversationMessage extends MailMessage {
  readonly id: string;
  /** The first of its thread. */
  readonly first?: number;
  /** On a request: its thread's latest, the one an answer goes to. */
  readonly current?: number;
}

export interface Conversation {
  readonly with: Person;
  /** The player's own face, for their lines. */
  readonly me: Pick<Person, "pic" | "photo">;
  readonly messages: readonly ConversationMessage[];
  readonly more: boolean;
  readonly replyThread: number;
  readonly truceThread: number;
  readonly blocked: boolean;
  readonly answerable: boolean;
}

/** Where the player can hit back at an attacker (`services/mail/attackNotices.ts`). */
export type Revenge =
  | { readonly map: "mr2"; readonly cell: readonly [number, number] }
  | { readonly map: "mr1" | "inferno"; readonly baseid: string };

export interface AttackRow {
  readonly id: string;
  readonly type: string;
  readonly time: number;
  readonly subject: string;
  readonly text: string;
  readonly stats: unknown;
  readonly cell: readonly [number, number] | null;
  readonly attacker: {
    readonly userid: number;
    readonly name: string;
    readonly pic: string | null;
    readonly photo: number | null;
    readonly level: number;
  } | null;
  readonly replay: number | null;
  readonly revenge: Revenge | null;
}

type Raw = Record<string, unknown>;

const personOf = (raw: Raw): Person => ({
  userid: Number(raw["userid"]) || 0,
  thread: Number(raw["thread"]) || 0,
  name: String(raw["name"] ?? ""),
  pic: typeof raw["pic"] === "string" ? raw["pic"] : null,
  photo: raw["photo"] == null ? null : Number(raw["photo"]),
  level: raw["level"] == null ? null : Number(raw["level"]),
  deleted: Number(raw["deleted"]) === 1,
  mod: Number(raw["mod"]) === 1,
  gm: Number(raw["gm"]) === 1,
  seen: seenStepFrom(raw["seen"]),
});

export interface MessagesApi {
  list(): Promise<ConversationRow[]>;
  /** The newest messages, which marks the conversation read; or the ones before `before`. Null: nobody there. */
  open(userid: number, thread: number, before?: string): Promise<Conversation>;
  /** Reports one message the other player wrote, by its id; the server reads the rest. */
  report(id: string): Promise<void>;
  attacks(): Promise<AttackRow[]>;
}

export const messagesApi: MessagesApi = {
  list: async () => {
    const { conversations } = await get<ApiEnvelope & { conversations?: Raw[] }>(LIST_PATH);
    return (conversations ?? []).map((raw) => ({
      ...personOf(raw),
      last: String(raw["last"] ?? ""),
      lastType: String(raw["lasttype"] ?? "message"),
      mine: Number(raw["mine"]) === 1,
      time: Number(raw["time"]) || 0,
      unread: Math.max(0, Number(raw["unread"]) || 0),
      waiting: Number(raw["waiting"]) === 1,
      alliance: raw["alliance"] ? String(raw["alliance"]) : null,
    }));
  },
  open: async (userid, thread, before) => {
    const { conversation } = await post<ApiEnvelope & { conversation: Raw }>(ONE_PATH, {
      with: String(userid),
      ...(thread > 0 && { thread: String(thread) }),
      ...(before && { before }),
    });
    return {
      with: personOf(conversation["with"] as Raw),
      me: personOf((conversation["me"] ?? {}) as Raw),
      messages: (conversation["messages"] as ConversationMessage[] | undefined) ?? [],
      more: Number(conversation["more"]) === 1,
      replyThread: Number(conversation["replythread"]) || 0,
      truceThread: Number(conversation["trucethread"]) || 0,
      blocked: Number(conversation["blocked"]) === 1,
      answerable: Number(conversation["answerable"]) === 1,
    };
  },
  report: async (id) => {
    await post<ApiEnvelope>(REPORT_PATH, { message: id });
  },
  attacks: async () => (await get<ApiEnvelope & { attacks?: AttackRow[] }>(ATTACKS_PATH)).attacks ?? [],
};
