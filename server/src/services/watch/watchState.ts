import type { EntityManager } from "@mikro-orm/postgresql";
import { RedisClient } from "bun";

import { logger } from "../../utils/logger.js";
import { readMouseSwitch } from "./mouseCheck.js";
import { loadRunningWatches } from "./watchStore.js";

/**
 * What every game server keeps in memory for player watch and the mouse
 * check: which players are watched (player id to watch id) and whether the
 * mouse check's switch is on. A request then pays one Map lookup when
 * nobody is watched, and no Redis or database call at all.
 *
 * The database holds the truth (`player_watch`, `game_setting`). A change
 * from the dashboard is published on {@link WATCH_CONTROL_CHANNEL}; every
 * server listens on its own Redis subscriber connection and reads the
 * truth again (one small query per change, never on a timer). A subscriber
 * that lost its connection reads it again when it is back, in case a change
 * went by meanwhile.
 */

/** Dashboard changes (a watch started or stopped, the mouse switch moved). */
export const WATCH_CONTROL_CHANNEL = "player-watch:control";
/** The watched players' feed lines, for the dashboards' sockets (`chat/watchGateway.ts`). */
export const WATCH_FEED_CHANNEL = "player-watch:feed";

let running = new Map<number, number>();
let mouseOn = false;

/** The running watch on a player, or undefined: one Map lookup. */
export const watchIdOf = (userid: number): number | undefined => running.get(userid);

/** Whether the mouse check's switch is on (`mouseCheck.ts`). */
export const mouseCheckOn = (): boolean => mouseOn;

/** Sets the state outright (tests). */
export const setWatchState = (watches: ReadonlyMap<number, number>, mouse: boolean): void => {
  running = new Map(watches);
  mouseOn = mouse;
};

/** Reads the running watches and the switch again from the database. */
export const reloadWatchState = async (em: EntityManager): Promise<void> => {
  const [watches, mouse] = await Promise.all([loadRunningWatches(em), readMouseSwitch(em)]);
  running = watches;
  mouseOn = mouse.on;
};

/** Tells every server to read the state again (after a dashboard change). */
export const announceWatchChange = async (publish: (channel: string, message: string) => Promise<unknown>): Promise<void> => {
  await publish(WATCH_CONTROL_CHANNEL, String(Date.now()));
};

/**
 * Starts this server's copy (`server.ts`): reads it now, and again on every
 * control message and every (re)connect of its subscriber. Returns the stop.
 */
export const startWatchState = (em: () => EntityManager, redisUrl: string | undefined): (() => void) => {
  const reload = (): void => {
    reloadWatchState(em()).catch((err) => logger.warn(`Player watch state not read: ${err}`));
  };
  reload();
  const sub = new RedisClient(redisUrl);
  let subscribed = false;
  const subscribe = async (): Promise<void> => {
    // A reconnect starts a fresh subscription (one listener, never two); whatever changed meanwhile is read now.
    if (subscribed) {
      try {
        await sub.unsubscribe(WATCH_CONTROL_CHANNEL);
      } catch {
        // Not in subscriber mode any more after the drop: nothing to undo.
      }
    }
    await sub.subscribe(WATCH_CONTROL_CHANNEL, reload);
    subscribed = true;
  };
  sub.onconnect = () => {
    subscribe().catch((err) => logger.error(`Player watch subscribe failed: ${err}`));
    reload();
  };
  sub.onclose = (err) => logger.warn(`Player watch subscriber disconnected: ${err?.message ?? err}`);
  sub.connect().catch((err) => logger.error(`Player watch subscriber did not connect: ${err}`));
  return () => sub.close();
};
