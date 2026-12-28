import { randomBytes } from "node:crypto";

import { yardClockConfig } from "../../../config/YardClockConfig.js";
import type { Save } from "../../../database/models/save.model.js";
import { redis } from "../../../server.js";
import { logger } from "../../../utils/logger.js";
import { masksFor } from "../../base/viewMask.js";
import { markOf, marksOf } from "./visitorYard.js";

/**
 * A visit's way to the live yard (`chat/yardGateway.ts`): the load that shows
 * a player someone else's yard also hands them a one-use ticket for its
 * changes. So who may watch a yard is decided where who may look at it is,
 * and the socket never sees a session token.
 */

const TICKET_SECONDS = 60;

const keyOf = (ticket: string): string => `yard-live:ticket:${ticket}`;

export interface YardTicket {
  viewer: number;
  yard: number;
  /** The yard as the load sent it (`markOf`): a visit whose yard changed before it signed in is sent it again. */
  mark: string;
}

/** What a visit's load carries besides the yard: where to hear its changes, or nothing (switched off, or not a visit). */
export const yardLive = async (
  save: Pick<Save, "basesaveid" | "type" | "userid">,
  viewer: number,
  sent: Pick<Partial<Save>, "buildingdata" | "buildinghealthdata">
): Promise<{ yardlive?: { server: string; ticket: string } }> => {
  const server = process.env.CHAT_WS_HOST;
  if (!yardClockConfig.push || !yardClockConfig.visits || !server || !masksFor(save, viewer)) return {};
  try {
    const ticket = randomBytes(18).toString("base64url");
    const mark = markOf(marksOf({ buildings: sent.buildingdata ?? {}, health: sent.buildinghealthdata ?? {} }));
    await redis.setex(keyOf(ticket), TICKET_SECONDS, JSON.stringify({ viewer, yard: save.basesaveid, mark } satisfies YardTicket));
    return { yardlive: { server, ticket } };
  } catch (err) {
    // The visit is worth more than its live changes.
    logger.warn(`No live yard for this visit: ${err}`);
    return {};
  }
};

/** Takes a ticket, once; null when it is unknown, used or too old, or live visits are off on this server, whoever gave it out. */
export const redeemYardTicket = async (ticket: string): Promise<YardTicket | null> => {
  if (!yardClockConfig.push || !yardClockConfig.visits || !/^[\w-]{10,64}$/.test(ticket)) return null;
  const raw = await redis.send("GETDEL", [keyOf(ticket)]);
  if (typeof raw !== "string") return null;
  const { viewer, yard, mark } = JSON.parse(raw) as Partial<YardTicket>;
  return typeof viewer === "number" && typeof yard === "number" && typeof mark === "string" ? { viewer, yard, mark } : null;
};
