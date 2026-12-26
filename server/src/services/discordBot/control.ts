import { RedisClient } from "bun";

import { logger } from "../../utils/logger.js";

/**
 * Calls `listener` on every message of a Redis channel, on a connection of
 * its own, and each time that connection is made: a message sent while it was
 * away is not lost, because the listener reads the truth again. Answers its stop.
 */
export const listenTo = (redisUrl: string | undefined, channel: string, listener: () => void): (() => void) => {
  const sub = new RedisClient(redisUrl);
  let subscribed = false;
  let stopped = false;
  const subscribe = async (): Promise<void> => {
    // After a drop: one listener, never two.
    if (subscribed) await sub.unsubscribe(channel).catch(() => undefined);
    await sub.subscribe(channel, listener);
    subscribed = true;
    listener();
  };
  sub.onconnect = () => {
    if (!stopped) subscribe().catch((error) => logger.warn(`Discord bot: not listening for the switch: ${error}`));
  };
  sub.connect().catch((error) => logger.warn(`Discord bot: not listening for the switch: ${error}`));
  return () => {
    stopped = true;
    sub.close();
  };
};
