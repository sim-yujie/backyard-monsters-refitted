import { yardClockConfig } from "../config/YardClockConfig.js";

type Switch = keyof typeof yardClockConfig;

/** Sets the yard clock's switches to exactly `on` (the rest off) and gives what puts them back. */
export const setClockSwitches = (...on: Switch[]): (() => void) => {
  const before = { ...yardClockConfig };
  for (const name of Object.keys(yardClockConfig) as Switch[]) yardClockConfig[name] = on.includes(name);
  return () => void Object.assign(yardClockConfig, before);
};

/** Runs `run` with exactly the switches `on`. */
export const withClock = async <T>(on: readonly Switch[], run: () => T | Promise<T>): Promise<T> => {
  const restore = setClockSwitches(...on);
  try {
    return await run();
  } finally {
    restore();
  }
};
