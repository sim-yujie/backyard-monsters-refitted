import { createHash, randomBytes } from "node:crypto";

/**
 * One-use tickets for the new dashboard's live line (`chat/deskGateway.ts`).
 * The owner-only route `POST /admin/live/ticket` makes one; the socket trades
 * it in within {@link DESK_TICKET_TTL_SECONDS}. The socket never sees the
 * session token: the ticket names the Redis key that token is kept under and
 * its hash, so the line can tell that the owner signed out.
 */

export const DESK_TICKET_TTL_SECONDS = 60;

export interface DeskTicket {
  readonly admin: number;
  /** The Redis key of the session that asked (`services/auth/sessions.ts`). */
  readonly session: string;
  readonly hash: string;
}

type Send = (command: string, args: string[]) => Promise<unknown>;

const keyOf = (ticket: string): string => `desk:ticket:${ticket}`;

export const tokenHash = (token: string): string => createHash("sha256").update(token).digest("base64url");

export const mintDeskTicket = async (send: Send, admin: number, session: string, token: string): Promise<string> => {
  const ticket = randomBytes(18).toString("base64url");
  const value: DeskTicket = { admin, session, hash: tokenHash(token) };
  await send("SET", [keyOf(ticket), JSON.stringify(value), "EX", String(DESK_TICKET_TTL_SECONDS)]);
  return ticket;
};

export const redeemDeskTicket = async (send: Send, ticket: string): Promise<DeskTicket | null> => {
  if (!/^[\w-]{10,64}$/.test(ticket)) return null;
  const raw = await send("GETDEL", [keyOf(ticket)]);
  if (typeof raw !== "string") return null;
  try {
    const { admin, session, hash } = JSON.parse(raw) as Record<string, unknown>;
    return typeof admin === "number" && typeof session === "string" && typeof hash === "string" ? { admin, session, hash } : null;
  } catch {
    return null;
  }
};

/** Whether the session that asked for the ticket is still the one signed in. */
export const sessionStillOn = async (send: Send, { session, hash }: DeskTicket): Promise<boolean> => {
  const token = await send("GET", [session]);
  return typeof token === "string" && tokenHash(token) === hash;
};
