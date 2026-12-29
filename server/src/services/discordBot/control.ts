import { RedisClient } from "bun";

import { logger } from "../../utils/logger.js";

/**
 * Calls `listener` on every message of a Redis channel, on a connection of
 * its own, and each time that connection is made: a message sent while it was
 * away is not lost, because the listener (then called with no message) reads
 * the truth again. Answers its stop.
 */
export const listenTo = (redisUrl: string | undefined, channel: string, listener: (message?: string) => void): (() => void) => {
  const sub = new RedisClient(redisUrl);
  let subscribed = false;
  let stopped = false;
  const subscribe = async (): Promise<void> => {
    // After a drop: one listener, never two.
    if (subscribed) await sub.unsubscribe(channel).catch(() => undefined);
    await sub.subscribe(channel, (message) => listener(message));
    subscribed = true;
    listener();
  };
  sub.onconnect = () => {
    if (!stopped) subscribe().catch((error) => logger.warn(`Not listening on ${channel}: ${error}`));
  };
  sub.connect().catch((error) => logger.warn(`Not listening on ${channel}: ${error}`));
  return () => {
    stopped = true;
    sub.close();
  };
};
