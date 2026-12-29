import { listenTo } from "../discordBot/control.js";

/**
 * Which player's page the owner has open, so that player's own actions (and
 * an attack on their yard) reach the page at once.
 *
 * The chat server that holds the dashboard's socket says so on
 * {@link LOOK_CHANNEL}, again with every ping of that socket; every game
 * server keeps it in memory until {@link LOOK_MS} after the last word. For
 * everybody else a request costs one look at a Map that is nearly always
 * empty. A noted action is said on {@link LOOKED_CHANNEL}, at most once in
 * {@link QUIET_MS} for one player, the last one always.
 */

export const LOOK_CHANNEL = "desk:look";
export const LOOKED_CHANNEL = "desk:looked";

/** Longer than two pings of the dashboard's socket (45 s). */
export const LOOK_MS = 120_000;
const QUIET_MS = 2_000;

type Publish = (channel: string, message: string) => Promise<unknown>;

const looked = new Map<number, number>();
const pending = new Set<number>();
let publish: Publish | null = null;

export const sayLooking = (send: Publish, userid: number): Promise<unknown> => send(LOOK_CHANNEL, String(userid));

/** A word from {@link LOOK_CHANNEL}. */
export const hearLooking = (message: string, now = Date.now()): void => {
  const userid = Number(message);
  if (!Number.isSafeInteger(userid) || userid < 1) return;
  for (const [other, until] of looked) if (until <= now) looked.delete(other);
  looked.set(userid, now + LOOK_MS);
};

/** Something this player did, or that was done to their yard. Never throws, never waited on. */
export const noteLooked = (userid: number, now = Date.now()): void => {
  if (looked.size === 0 || pending.has(userid)) return;
  const until = looked.get(userid);
  if (until === undefined || until <= now || !publish) return;
  const send = publish;
  pending.add(userid);
  setTimeout(() => {
    pending.delete(userid);
    send(LOOKED_CHANNEL, String(userid)).catch(() => undefined);
  }, QUIET_MS).unref?.();
};

/** Starts this server's copy (`server.ts`); answers its stop. */
export const startDeskLook = (redisUrl: string | undefined, send: Publish): (() => void) => {
  publish = send;
  const stop = listenTo(redisUrl, LOOK_CHANNEL, (message) => {
    if (message !== undefined) hearLooking(message);
  });
  return () => {
    publish = null;
    looked.clear();
    stop();
  };
};

/** Tests. */
export const resetDeskLook = (send: Publish | null = null): void => {
  looked.clear();
  pending.clear();
  publish = send;
};
