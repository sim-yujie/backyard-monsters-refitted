import ormConfig from "../../mikro-orm.config.js";
import { listenForNotices, type PgNotices } from "../../utils/pgNotices.js";

/** The channel the dashboard's triggers notify on (`20270212_AddDashboardNotices`). */
export const DESK_NOTICE_CHANNEL = "bym_desk";

/** Hears the dashboard's notices on a connection of its own. */
export const deskNotices = ({ notice, listening, lost }: { notice: (topic: string) => void; listening: () => void; lost: () => void }, name = "Dashboard notices"): PgNotices =>
  listenForNotices({
    config: {
      host: ormConfig.host,
      port: ormConfig.port,
      user: ormConfig.user,
      password: typeof ormConfig.password === "string" ? ormConfig.password : undefined,
      database: ormConfig.dbName,
    },
    channel: DESK_NOTICE_CHANNEL,
    name,
    onNotice: notice,
    onListening: listening,
    onLost: lost,
  });
