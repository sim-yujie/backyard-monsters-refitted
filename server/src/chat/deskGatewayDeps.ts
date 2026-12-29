import { isAdminUser } from "../config/AdminConfig.js";
import { redis } from "../server.js";
import { deskNotices } from "../services/desk/deskNotices.js";
import { sayLooking } from "../services/desk/deskLook.js";
import { redeemDeskTicket, sessionStillOn } from "../services/desk/deskTicket.js";
import { logger } from "../utils/logger.js";
import type { DeskGatewayDeps } from "./deskGateway.js";

const send = (command: string, args: string[]): Promise<unknown> => redis.send(command, args);

/** What the live line uses on a real server (`deskGateway.ts`). */
export const deskGatewayDeps = (): DeskGatewayDeps => ({
  redeem: (ticket) => redeemDeskTicket(send, ticket),
  allowed: async (ticket) => isAdminUser(ticket.admin) && (await sessionStillOn(send, ticket)),
  listen: (hears) => deskNotices(hears),
  looking: (userid) => void sayLooking((channel, message) => redis.publish(channel, message), userid).catch(() => undefined),
  warn: (message) => logger.warn(message),
});
