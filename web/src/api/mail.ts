import type { MovePayment } from "@/game/maproom/rules/movePrice";
import { ApiError, get, getAuthToken, NetworkError, post } from "./http";
import type { ApiEnvelope } from "./types";

/**
 * The mailbox routes (`docs/server-api.md`, "Mail"), as the Flash client left
 * them: the thread list, one thread, send, and block. The web mailbox screen
 * (#193) is their only caller.
 *
 * - `GET  /api/:apiVersion/player/getmessagethreads`: each thread's last
 *   message, keyed by `threadid`, `userid` rewritten to the other party.
 * - `GET  /api/:apiVersion/player/getmessagetargets`: the names of everyone
 *   the player has a thread with; the game's own notices are `userid` 0.
 * - `POST /api/:apiVersion/player/getmessagethread { threadid }`: a thread's
 *   messages, oldest first. Reading it marks it read on the server.
 * - `POST /api/:apiVersion/player/sendmessage`: `threadid` 0 starts a thread.
 *   Its `type` also proposes, accepts or rejects a truce in a thread (#203),
 *   and invites a player to move onto one of the player's outposts (`baseid`)
 *   or withdraws that invitation (#205).
 * - `POST /api/:apiVersion/player/requesttruce { baseid, message }`: proposes a
 *   truce to a base's owner, from the map, in a new thread (#203).
 * - `POST /api/:apiVersion/player/reportmessagethread { threadid, reason }`: blocks
 *   the thread's other player; their threads disappear from the list.
 * - `POST /base/migratetofriend { threadid, shiny?, price }`: accepts the
 *   thread's invitation to move (#205), at the server's price; `shiny` "1" pays
 *   in Shiny, `price` is the one the player was shown, and a higher one is refused.
 * - `POST /base/rejectmigratetofriend { threadid }`: declines it (#205).
 * - `GET  /api/:apiVersion/player/mailstatus`: the unread count and the newest
 *   unread message, for the live mail pop-up (owner, beta 7), and whether the
 *   player is a moderator.
 * - `POST /api/:apiVersion/player/mail/findplayer { player }`: a moderator
 *   finds any player to write to by name or account number; 403 for anyone else.
 */

const THREADS_PATH = "/api/:apiVersion/player/getmessagethreads";
const TARGETS_PATH = "/api/:apiVersion/player/getmessagetargets";
const THREAD_PATH = "/api/:apiVersion/player/getmessagethread";
const SEND_PATH = "/api/:apiVersion/player/sendmessage";
const BLOCK_PATH = "/api/:apiVersion/player/reportmessagethread";
const TRUCE_PATH = "/api/:apiVersion/player/requesttruce";
const ACCEPT_INVITE_PATH = "/base/migratetofriend";
const DECLINE_INVITE_PATH = "/base/rejectmigratetofriend";
const STATUS_PATH = "/api/:apiVersion/player/mailstatus";
const FIND_PLAYER_PATH = "/api/:apiVersion/player/mail/findplayer";

/** One message as the server sends it (`message.model.ts`'s `@FrontendKey` fields). */
export interface MailMessage {
  readonly threadid: number;
  /** Unix seconds. */
  readonly updatetime: number;
  /** The sender; in the thread list, the other party instead. */
  readonly userid: number;
  readonly targetid: number;
  /** `message`, `trucerequest`, `truceaccept`, `trucereject`, or a notice kind. */
  readonly messagetype: string;
  /** 1 while unread by the player. */
  readonly unread?: number;
  readonly subject: string;
  readonly message: string | null;
  /** In the thread list only: how many messages the thread holds. */
  readonly messagecount?: number;
  readonly trucestate?: string | null;
  /**
   * In the thread list only (#203): when the thread's truce ends, unix
   * seconds. An accepted truce's expiry, or when a waiting request lapses.
   */
  readonly truceexpire?: number | null;
  /** A notice's cell, `[x, y]` (#187), or an invitation's outpost (#205). */
  readonly coords?: readonly number[] | null;
  readonly baseid?: string | null;
  /**
   * An invitation to move (#205): on its `migraterequest` message, and on the
   * thread list for the thread's latest. `requested`, `accepted`, `rejected`,
   * `revoked`, `expired` (unanswered for 7 days) or `void` (the outpost
   * changed hands).
   */
  readonly migratestate?: string | null;
  /**
   * An invitation to move: how the one who invited pays their share,
   * "resources" or "shiny". Null on one sent before both players paid.
   */
  readonly hostpayment?: string | null;
  /** When that invitation lapses unanswered, unix seconds (#205). */
  readonly migrateexpire?: number | null;
  /**
   * On a Map Room 2 "attacked your yard" notice (#361): the defence it is
   * about, whose replay its Watch opens (#363). Null on everything else.
   */
  readonly replayid?: number | null;
  /**
   * On the game's attack and takeover notices: the player who did it, for the
   * notice's Add friend (friends WP11, #378). Null on everything else.
   */
  readonly byuserid?: number | null;
  /**
   * On the game's attack notices since 28 Oct: the damage the yard was left
   * at and the loot taken, `{ damage, loot: { r1..r4 } }` (less-text job 3).
   * Null on everything else and on older notices.
   */
  readonly attackstats?: unknown;
  /**
   * On an `allianceinvite` message (alliances, beta 7): the invite it
   * delivers, answered with `/alliance/changeinvitestatus`. Null on everything else.
   */
  readonly allianceinviteid?: number | null;
  /** On an `allianceinvite` message: where that invite stands now, and its alliance. */
  readonly allianceinvite?: MailAllianceInviteFields | null;
}

/** What the server adds to an `allianceinvite` message (`services/alliance/inviteMail.ts`). */
export interface MailAllianceInviteFields {
  readonly state: "pending" | "accepted" | "declined" | "closed";
  readonly alliance_id: number | null;
  readonly alliance_name: string | null;
  readonly alliance_image: number | null;
}

/** One name `getmessagetargets` gives, by user id. */
export interface MailTarget {
  readonly first_name: string;
  readonly last_name?: string;
  readonly pic_square?: string | null;
  /** 1 when the player deleted their account: named "Deleted player", and not offered as a recipient. */
  readonly deleted?: number;
  /** 1 when the player is a chat moderator now: their mail shows the light blue Mod badge. */
  readonly mod?: number;
  /** 1 when the player is an admin: their mail shows the green GM badge (the game team, as in chat), never the Mod one. */
  readonly gm?: number;
}

/** The newest unread message, as the live mail pop-up shows it (`/player/mailstatus`). */
export interface LatestMail {
  /** The message's own id: the pop-up shows once per message. */
  readonly id: string;
  readonly threadid: number;
  readonly from: number;
  readonly name: string;
  readonly subject: string;
  /** The message's first words. */
  readonly preview: string;
  /** Unix seconds. */
  readonly time: number;
  /** The sender is a moderator: the light blue Mod badge. */
  readonly mod: boolean;
  /** The sender is an admin: the green GM badge, as chat shows the game team. Never with {@link mod}. */
  readonly gm: boolean;
  /** The game's own notice (an attack, a takeover). */
  readonly notice: boolean;
  /** It says the player was attacked: it opens the attack list, not a conversation (beta 13). */
  readonly attack: boolean;
}

/** What the live mail check gives back. */
export interface MailStatus {
  readonly unread: number;
  /** Unread in the chat's Messages tab: {@link unread} without attack notices (beta 13). */
  readonly messages: number;
  /** The Pepe emojis are switched on (`game/emoji/pepeSwitch.ts`). */
  readonly pepe: boolean;
  readonly latest: LatestMail | null;
  /** The player is a moderator: New message may find any player. */
  readonly mod: boolean;
  /** The player is the game team (an admin): their badge is GM, not Mod. */
  readonly gm?: boolean;
}

interface StatusResponse extends ApiEnvelope {
  unread?: number;
  messages?: unknown;
  pepe?: unknown;
  gm?: unknown;
  latest?: {
    attack?: unknown;
    id?: unknown;
    threadid?: unknown;
    from?: unknown;
    name?: unknown;
    subject?: unknown;
    preview?: unknown;
    time?: unknown;
    mod?: unknown;
    gm?: unknown;
    notice?: unknown;
  } | null;
  mod?: number;
}

interface FindPlayerResponse extends ApiEnvelope {
  player?: { userid?: number; username?: string };
}

/** A player a moderator found, or why not. */
export type FoundPlayer =
  | { readonly ok: true; readonly userid: number; readonly name: string }
  | { readonly ok: false; readonly reason: string };

/** The status route's answer, made safe to show. */
export const statusOf = (response: StatusResponse): MailStatus => {
  const latest = response.latest;
  const id = latest && typeof latest.id === "string" ? latest.id : "";
  const count = (value: unknown): number => Math.max(0, Math.floor(Number(value) || 0));
  return {
    unread: count(response.unread),
    messages: count(response.messages ?? response.unread),
    pepe: Number(response.pepe) === 1,
    latest:
      latest && id
        ? {
            id,
            threadid: Number(latest.threadid) || 0,
            from: Number(latest.from) || 0,
            name: String(latest.name ?? ""),
            subject: String(latest.subject ?? ""),
            preview: String(latest.preview ?? ""),
            time: Number(latest.time) || 0,
            mod: Number(latest.mod) === 1 && Number(latest.gm) !== 1,
            gm: Number(latest.gm) === 1,
            notice: Number(latest.notice) === 1,
            attack: Number(latest.attack) === 1,
          }
        : null,
    mod: Number(response.mod) === 1,
    gm: Number(response.gm) === 1,
  };
};

interface ThreadsResponse extends ApiEnvelope {
  threads?: Record<string, MailMessage>;
}

interface TargetsResponse extends ApiEnvelope {
  targets?: Record<string, MailTarget>;
}

interface ThreadResponse extends ApiEnvelope {
  thread?: Record<string, MailMessage>;
}

interface SendResponse extends ApiEnvelope {
  threadid?: number;
}

/** What a send gives back: the thread it went into, or why it did not go. */
export type SendResult =
  | { readonly ok: true; readonly threadid: number }
  | { readonly ok: false; readonly reason: string; readonly price?: number };

/**
 * What a send is: a message, a truce proposed or answered in a thread (#203),
 * or an invitation to move sent or withdrawn (#205).
 */
export type MailSendType =
  | "message"
  | "trucerequest"
  | "truceaccept"
  | "trucereject"
  | "migraterequest"
  | "migraterevoke";

/** A new message or a reply. */
export interface Outgoing {
  /** 0 starts a new thread. */
  readonly threadid: number;
  /** The recipient. In a reply the server takes it from the thread. */
  readonly targetid: number;
  readonly subject: string;
  readonly message: string;
  /** "message" unless it is a truce's (#203) or an invitation's (#205). */
  readonly type?: MailSendType;
  /** An invitation's outpost (#205). */
  readonly baseid?: string;
  /** An invitation: how the one inviting pays their share. */
  readonly hostpayment?: MovePayment;
  /** An invitation: the share the one inviting was shown, paid that way. */
  readonly hostprice?: number;
}

/** An invitation's answer: the main yard's new cell once accepted, or why it did not go, with the new price if it changed. */
export type InviteAnswer =
  | { readonly ok: true; readonly coords: readonly [number, number] | null }
  | { readonly ok: false; readonly reason: string; readonly price?: number };

interface AcceptInviteResponse extends ApiEnvelope {
  coords?: [number, number];
}

/** Everything the mailbox asks the server, as one object a test can replace. */
export interface MailApi {
  threads(): Promise<MailMessage[]>;
  targets(): Promise<Record<string, MailTarget>>;
  thread(threadid: number): Promise<MailMessage[]>;
  send(outgoing: Outgoing): Promise<SendResult>;
  /** Proposes a truce to a base's owner, in a new thread (#203). */
  requestTruce(baseid: string, message: string): Promise<SendResult>;
  block(threadid: number): Promise<void>;
  /** Accepts the thread's invitation to move, at the price shown: the main yard moves onto the outpost (#205). */
  acceptInvite(threadid: number, payment: MovePayment, price: number): Promise<InviteAnswer>;
  /** Declines the thread's invitation to move (#205). */
  declineInvite(threadid: number): Promise<InviteAnswer>;
  /** The unread count, the newest unread message and whether the player is a moderator. Absent in older test fakes. */
  status?(): Promise<MailStatus>;
  /** A moderator finds any player to write to, by name or account number. Absent in older test fakes. */
  findPlayer?(text: string): Promise<FoundPlayer>;
}

/** An object keyed by position ("0", "1", …) as a list in that order. */
const inOrder = <T>(record: Record<string, T> | undefined): T[] =>
  Object.entries(record ?? {})
    .sort(([one], [other]) => Number(one) - Number(other))
    .map(([, value]) => value);

/**
 * Why a send did not go, in words: the server's own soft refusal
 * (`{ error: 1, message }`, "Cannot send message to this user"), else a
 * plain one.
 */
export const sendRefusal = (caught: unknown): string => {
  if (caught instanceof NetworkError) return "Could not reach the server. Try again.";
  if (caught instanceof ApiError) {
    const body = caught.body as { message?: unknown } | undefined;
    if (typeof body?.message === "string" && body.message) return body.message;
    // A truce or an invitation refused for a reason the server words (#203, #205): one already waiting, say.
    if (caught.serverStatus === 409 && caught.message) return caught.message;
    return "The message was not sent. That player cannot be written to.";
  }
  return "The message was not sent.";
};

/** The new price a soft refusal carries (`{ error: 1, price }`), to spread into its answer. */
const newPrice = (caught: unknown): { price?: number } => {
  const price = caught instanceof ApiError ? (caught.body as { price?: unknown } | undefined)?.price : undefined;
  return typeof price === "number" ? { price } : {};
};

/** Why a block did not go: the server's words (too many reports, #323), else a plain one. */
export const blockRefusal = (caught: unknown): string => {
  const body = caught instanceof ApiError ? (caught.body as { message?: unknown } | undefined) : undefined;
  return typeof body?.message === "string" && body.message ? body.message : "Could not block that player. Try again.";
};

/** Why an answer to an invitation did not go: the server's words, else a plain one (#205). */
const answerRefusal = (caught: unknown): string => {
  if (caught instanceof NetworkError) return "Could not reach the server. Try again.";
  if (caught instanceof ApiError) {
    const body = caught.body as { message?: unknown } | undefined;
    if (typeof body?.message === "string" && body.message) return body.message;
    if (caught.message) return caught.message;
  }
  return "The invitation could not be answered. Try again.";
};

/** The first mail check already answers the Reports door's role question for this session. */
let mailRoleToken: string | null | undefined;
let firstMailRole: Promise<boolean | undefined> | undefined;
export const mailRoleForSession = (): Promise<boolean | undefined> | undefined =>
  mailRoleToken === getAuthToken() ? firstMailRole : undefined;

export const mailApi: MailApi = {
  status: async () => {
    const token = getAuthToken();
    if (mailRoleToken !== token) {
      mailRoleToken = token;
      firstMailRole = undefined;
    }
    const answer = get<StatusResponse>(STATUS_PATH);
    firstMailRole ??= answer.then((response) =>
      response.mod === 0 || response.mod === 1 ? response.mod === 1 : undefined,
    ).catch(() => undefined);
    return statusOf(await answer);
  },
  findPlayer: async (text) => {
    try {
      const response = await post<FindPlayerResponse>(FIND_PLAYER_PATH, { player: text });
      const userid = Number(response.player?.userid);
      if (!Number.isSafeInteger(userid) || userid <= 0) return { ok: false, reason: "No player has that name or number." };
      return { ok: true, userid, name: String(response.player?.username ?? `Player ${userid}`) };
    } catch (caught) {
      if (caught instanceof NetworkError) return { ok: false, reason: "Could not reach the server. Try again." };
      const body = caught instanceof ApiError ? (caught.body as { message?: unknown } | undefined) : undefined;
      return {
        ok: false,
        reason: typeof body?.message === "string" && body.message ? body.message : "No player has that name or number.",
      };
    }
  },
  threads: async () => Object.values((await get<ThreadsResponse>(THREADS_PATH)).threads ?? {}),
  targets: async () => (await get<TargetsResponse>(TARGETS_PATH)).targets ?? {},
  thread: async (threadid) =>
    inOrder((await post<ThreadResponse>(THREAD_PATH, { threadid: String(threadid) })).thread),
  send: async (outgoing) => {
    try {
      const response = await post<SendResponse>(SEND_PATH, {
        threadid: String(outgoing.threadid),
        targetid: String(outgoing.targetid),
        subject: outgoing.subject,
        message: outgoing.message,
        type: outgoing.type ?? "message",
        ...(outgoing.baseid !== undefined && { baseid: outgoing.baseid }),
        ...(outgoing.hostpayment !== undefined && { hostpayment: outgoing.hostpayment }),
        ...(outgoing.hostprice !== undefined && { hostprice: String(outgoing.hostprice) }),
        // Required by the route's schema and never read (`docs/server-api.md`).
        targetbaseid: "0",
      });
      return { ok: true, threadid: Number(response.threadid ?? outgoing.threadid) };
    } catch (caught) {
      return { ok: false, reason: sendRefusal(caught), ...newPrice(caught) };
    }
  },
  requestTruce: async (baseid, message) => {
    try {
      const response = await post<SendResponse>(TRUCE_PATH, { baseid, message });
      return { ok: true, threadid: Number(response.threadid ?? 0) };
    } catch (caught) {
      return { ok: false, reason: sendRefusal(caught) };
    }
  },
  block: async (threadid) => {
    // The route requires a reason and stores none; Flash sent "block".
    await post(BLOCK_PATH, { threadid: String(threadid), reason: "block" });
  },
  acceptInvite: async (threadid, payment, price) => {
    try {
      const response = await post<AcceptInviteResponse>(ACCEPT_INVITE_PATH, {
        threadid: String(threadid),
        shiny: payment === "shiny" ? "1" : undefined,
        // What the player was shown: the server charges its own price, and refuses if that is higher.
        price: String(price),
      });
      const [x, y] = response.coords ?? [];
      return { ok: true, coords: Number.isInteger(x) && Number.isInteger(y) ? [x!, y!] : null };
    } catch (caught) {
      return { ok: false, reason: answerRefusal(caught), ...newPrice(caught) };
    }
  },
  declineInvite: async (threadid) => {
    try {
      await post(DECLINE_INVITE_PATH, { threadid: String(threadid) });
      return { ok: true, coords: null };
    } catch (caught) {
      return { ok: false, reason: answerRefusal(caught) };
    }
  },
};
