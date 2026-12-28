import { setSystemTime } from "bun:test";

/** The clock no test has moved. */
const realNow = () => performance.timeOrigin + performance.now();

/**
 * Runs `send` at the moment an attack begun now has been played to `tick`: the
 * server takes no checkpoint of more battle than the clock allows
 * (`checkpointAhead`). The clock is put back after, wherever it stood.
 */
export const afterPlaying = async <T>(tick: number, send: () => Promise<T>): Promise<T> => {
  const before = Date.now();
  const moved = Math.abs(before - realNow()) > 1_000;
  setSystemTime(new Date(before + Math.ceil(tick / 80) * 1_000));
  try {
    return await send();
  } finally {
    if (moved) setSystemTime(new Date(before));
    else setSystemTime();
  }
};
