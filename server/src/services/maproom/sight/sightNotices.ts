import pg from "pg";

import { logger } from "../../../utils/logger.js";
import { forgetAllAllianceSights, noteMemberChanged, noteMembershipChanged } from "./allianceSight.js";

/**
 * Hears the database's notices of Map Room 2 sight changes (server lag fix,
 * 15 Dec 2026) and turns each into the mark a write path would have made
 * (`allianceSight.ts`): the safety net behind the explicit marks, so a write
 * that announces nothing (a forgotten path, `nativeUpdate`, hand-run SQL)
 * still reaches the alliance's union the moment it commits.
 *
 * The triggers and their notices: migration `20261226_AddSightNotices`.
 * Listens on a connection of its own (a pooled one would be handed to other
 * queries). Notices sent while it is not connected are lost, so every
 * (re)connect, once `LISTEN` is in place, has every alliance read whole at its
 * next look (`forgetAllAllianceSights`); until then the explicit marks still
 * apply. A lost connection is tried again after a short wait that doubles up
 * to {@link MAX_RETRY_MS}: a reconnect, not a poll of the data.
 */

/** The channel the triggers notify on. */
export const SIGHT_CHANNEL = "bym_sight";

const FIRST_RETRY_MS = 500;
const MAX_RETRY_MS = 30_000;

/**
 * One notice, as the triggers send it: `y:<alliance>:<userid>:<baseid>` (that
 * member's sight, and that yard's Flinger) or `m:<alliance>` (the member
 * list). Anything else is ignored.
 */
export const applySightNotice = (payload: string): void => {
  const [kind, alliance, userid, ...rest] = payload.split(":");
  const allianceId = Number(alliance);
  if (!Number.isSafeInteger(allianceId) || allianceId <= 0) return;
  if (kind === "m") {
    noteMembershipChanged(allianceId);
    return;
  }
  const member = Number(userid);
  if (kind !== "y" || !Number.isSafeInteger(member)) return;
  const baseid = rest.join(":");
  noteMemberChanged(allianceId, member, baseid ? { yards: [baseid] } : "all");
};

/** The listener, for stopping it. */
export interface SightNotices {
  /** Whether `LISTEN` is in place right now. */
  readonly listening: () => boolean;
  /** Stops listening and closes the connection; no reconnect after. */
  stop(): Promise<void>;
}

/**
 * Starts listening (see the file comment). Never throws: a database that
 * cannot be reached is tried again, and the explicit marks work meanwhile.
 *
 * @param config - The connection, the same database the ORM uses.
 * @param onListening - Called after each (re)connect's `LISTEN` (tests).
 */
export const startSightNotices = (config: pg.ClientConfig, onListening?: () => void): SightNotices => {
  let client: pg.Client | undefined;
  let stopped = false;
  let listening = false;
  let retryMs = FIRST_RETRY_MS;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const retry = () => {
    if (stopped || timer) return;
    timer = setTimeout(() => {
      timer = undefined;
      void connect();
    }, retryMs);
    retryMs = Math.min(retryMs * 2, MAX_RETRY_MS);
  };

  const lost = (current: pg.Client, error?: unknown) => {
    if (client !== current) return;
    client = undefined;
    if (listening) logger.warn("Sight notices: connection lost, reconnecting", { error });
    listening = false;
    current.removeAllListeners();
    // A closed client can still emit 'error' later; keep one listener so it is not unhandled.
    current.on("error", () => undefined);
    void current.end().catch(() => undefined);
    retry();
  };

  const connect = async () => {
    if (stopped) return;
    const current = new pg.Client({ ...config, keepAlive: true, application_name: "bym-sight-notices" });
    client = current;
    current.on("error", (error) => lost(current, error));
    current.on("end", () => lost(current));
    current.on("notification", (message) => {
      if (message.channel !== SIGHT_CHANNEL || !message.payload) return;
      try {
        applySightNotice(message.payload);
      } catch (error) {
        logger.warn("Sight notice not applied", { payload: message.payload, error });
      }
    });
    try {
      await current.connect();
      await current.query(`LISTEN ${SIGHT_CHANNEL}`);
    } catch (error) {
      logger.warn("Sight notices: cannot listen yet, trying again", { error });
      lost(current, error);
      return;
    }
    if (client !== current || stopped) return;
    listening = true;
    retryMs = FIRST_RETRY_MS;
    // Anything sent before LISTEN was missed: every alliance is read whole at its next look.
    forgetAllAllianceSights();
    onListening?.();
  };

  void connect();

  return {
    listening: () => listening,
    async stop() {
      stopped = true;
      if (timer) clearTimeout(timer);
      const current = client;
      client = undefined;
      listening = false;
      if (current) {
        current.removeAllListeners();
        current.on("error", () => undefined);
        await current.end().catch(() => undefined);
      }
    },
  };
};
