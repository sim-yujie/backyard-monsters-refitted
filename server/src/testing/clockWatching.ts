import { startClockWatch, type WatchHour } from "../services/yard/clockWatch.js";

/** Runs `run` with the silent timer comparison on, every call sampled, and gives what it counted. */
export const watchedHour = async (run: () => unknown): Promise<WatchHour> => {
  let hour: WatchHour | undefined;
  const stop = startClockWatch({
    log: { info: (_message, properties) => void (hour = properties as unknown as WatchHour), warn: () => {} },
    random: () => 0,
    elapsed: () => 0,
  });
  try {
    await run();
  } finally {
    stop();
  }
  return hour!;
};
