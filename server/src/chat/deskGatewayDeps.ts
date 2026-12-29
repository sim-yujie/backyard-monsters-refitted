import { isAdminUser } from "../config/AdminConfig.js";
import ormConfig from "../mikro-orm.config.js";
import { redis } from "../server.js";
import { sayLooking } from "../services/desk/deskLook.js";
import { redeemDeskTicket, sessionStillOn } from "../services/desk/deskTicket.js";
import { logger } from "../utils/logger.js";
import { listenForNotices } from "../utils/pgNotices.js";
import type { DeskGatewayDeps } from "./deskGateway.js";

/** The channel the dashboard's triggers notify on (`20270212_AddDashboardNotices`). */
export const DESK_NOTICE_CHANNEL = "bym_desk";

const send = (command: string, args: string[]): Promise<unknown> => redis.send(command, args);

/** What the live line uses on a real server (`deskGateway.ts`). */
export const deskGatewayDeps = (): DeskGatewayDeps => ({
  redeem: (ticket) => redeemDeskTicket(send, ticket),
  allowed: async (ticket) => isAdminUser(ticket.admin) && (await sessionStillOn(send, ticket)),
  listen: ({ notice, listening, lost }) =>
    listenForNotices({
      config: {
        host: ormConfig.host,
        port: ormConfig.port,
        user: ormConfig.user,
        password: typeof ormConfig.password === "string" ? ormConfig.password : undefined,
        database: ormConfig.dbName,
      },
      channel: DESK_NOTICE_CHANNEL,
      name: "Dashboard notices",
      onNotice: notice,
      onListening: listening,
      onLost: lost,
    }),
  looking: (userid) => void sayLooking((channel, message) => redis.publish(channel, message), userid).catch(() => undefined),
  warn: (message) => logger.warn(message),
});
