import { randomBytes } from "node:crypto";

/**
 * One-use tickets for player watch's socket (`chat/watchGateway.ts`): the
 * owner-only API route makes one for a watched player; the socket trades it
 * in within {@link TICKET_TTL_SECONDS}. The socket never sees a session token.
 */

export const TICKET_TTL_SECONDS = 60;

export const ticketKey = (ticket: string): string => `player-watch:ticket:${ticket}`;

type Send = (command: string, args: string[]) => Promise<unknown>;

export const mintWatchTicket = async (send: Send, admin: number, userid: number): Promise<string> => {
  const ticket = randomBytes(18).toString("base64url");
  await send("SET", [ticketKey(ticket), JSON.stringify({ admin, userid }), "EX", String(TICKET_TTL_SECONDS)]);
  return ticket;
};

export const redeemWatchTicket = async (send: Send, ticket: string): Promise<{ admin: number; userid: number } | null> => {
  if (!/^[\w-]{10,64}$/.test(ticket)) return null;
  const raw = await send("GETDEL", [ticketKey(ticket)]);
  if (typeof raw !== "string") return null;
  try {
    const parsed = JSON.parse(raw) as { admin?: unknown; userid?: unknown };
    return typeof parsed.admin === "number" && typeof parsed.userid === "number" ? { admin: parsed.admin, userid: parsed.userid } : null;
  } catch {
    return null;
  }
};
