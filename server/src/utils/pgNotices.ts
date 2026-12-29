import pg from "pg";

import { logger } from "./logger.js";

/**
 * Hears one of the database's notice channels (Postgres `LISTEN`) on a
 * connection of its own: a pooled one would be handed to other queries.
 *
 * Notices sent while it is not connected are lost, so `onListening` runs after
 * every (re)connect's `LISTEN`, for the owner to read what it may have missed.
 * A lost connection is tried again after a short wait that doubles up to
 * {@link MAX_RETRY_MS}: a reconnect, not a poll of the data.
 */

const FIRST_RETRY_MS = 500;
const MAX_RETRY_MS = 30_000;

export interface PgNoticesOptions {
  /** The connection, the same database the ORM uses. */
  readonly config: pg.ClientConfig;
  /** A plain lower-case name: it goes into the `LISTEN` as it is. */
  readonly channel: string;
  /** Names the connection in the database and in the log ("Sight notices"). */
  readonly name: string;
  readonly onNotice: (payload: string) => void;
  /** After each (re)connect, once `LISTEN` is in place. */
  readonly onListening?: () => void;
  /** Notices may be missed from now until the next `onListening`. */
  readonly onLost?: () => void;
}

/** The listener, for stopping it. */
export interface PgNotices {
  /** Whether `LISTEN` is in place right now. */
  readonly listening: () => boolean;
  /** Stops listening and closes the connection; no reconnect after. */
  stop(): Promise<void>;
}

/** Starts listening. Never throws: a database that cannot be reached is tried again. */
export const listenForNotices = ({ config, channel, name, onNotice, onListening, onLost }: PgNoticesOptions): PgNotices => {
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
    const was = listening;
    listening = false;
    if (was) logger.warn(`${name}: connection lost, reconnecting`, { error });
    current.removeAllListeners();
    // A closed client can still emit 'error' later; keep one listener so it is not unhandled.
    current.on("error", () => undefined);
    void current.end().catch(() => undefined);
    if (was) onLost?.();
    retry();
  };

  const connect = async () => {
    if (stopped) return;
    const current = new pg.Client({ ...config, keepAlive: true, application_name: `bym-${name.toLowerCase().replaceAll(" ", "-")}` });
    client = current;
    current.on("error", (error) => lost(current, error));
    current.on("end", () => lost(current));
    current.on("notification", (message) => {
      if (message.channel !== channel || !message.payload) return;
      try {
        onNotice(message.payload);
      } catch (error) {
        logger.warn(`${name}: notice not applied`, { payload: message.payload, error });
      }
    });
    try {
      await current.connect();
      await current.query(`LISTEN ${channel}`);
    } catch (error) {
      if (!stopped) logger.warn(`${name}: cannot listen yet, trying again`, { error });
      lost(current, error);
      return;
    }
    if (client !== current || stopped) return;
    listening = true;
    retryMs = FIRST_RETRY_MS;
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
