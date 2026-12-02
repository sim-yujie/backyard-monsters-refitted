/**
 * LOCAL TEST GAME ONLY: which look Krampus's Ice Shards wear (owner, 2 Dec 2026 grilling: four "juicy ice
 * spikes" trials, picked between in the dev Champion Arena). "today" is the Glacier Volley every player has; A to D
 * are the trials (`spikesFx.ts`). A production build never reads the address or the store: it always answers
 * "today", so no player sees or downloads a trial.
 *
 * Picked with the dev buttons (`ui/attack/SpikePicker.ts`) or `?krampusspikes=a|b|c|d|today` (films). A pick takes
 * effect on Krampus's next shot, no reload; it is kept in this browser for the next visit.
 */

export type SpikeOption = "today" | "a" | "b" | "c" | "d";

export const SPIKE_OPTIONS: readonly SpikeOption[] = ["today", "a", "b", "c", "d"];

/** Each trial's short name, as the picker shows it. */
export const SPIKE_NAMES: Readonly<Record<SpikeOption, string>> = {
  today: "Today",
  a: "Skewer",
  b: "Fang",
  c: "Lance",
  d: "Scythe",
};

const STORE_KEY = "bymr.dev.krampusSpikes";

const isOption = (value: string | null | undefined): value is SpikeOption =>
  value !== null && value !== undefined && (SPIKE_OPTIONS as readonly string[]).includes(value);

/** `?krampusspikes=...` in an address, or null. */
export const spikeOptionFrom = (search: string): SpikeOption | null => {
  const value = new URLSearchParams(search).get("krampusspikes")?.toLowerCase();
  return isOption(value) ? value : null;
};

let chosen: SpikeOption | null = null;
const listeners = new Set<(option: SpikeOption) => void>();

const stored = (): SpikeOption | null => {
  try {
    const value = window.localStorage.getItem(STORE_KEY);
    return isOption(value) ? value : null;
  } catch {
    return null;
  }
};

/** The look Krampus's next Ice Shards shot wears: "today" in a production build. */
export function spikeOption(): SpikeOption {
  if (!import.meta.env.DEV) return "today";
  if (chosen === null) {
    const search = typeof window === "undefined" ? "" : window.location.search;
    chosen = spikeOptionFrom(search) ?? (typeof window === "undefined" ? null : stored()) ?? "today";
  }
  return chosen;
}

/** Picks a look (dev only; a production build ignores it). */
export function setSpikeOption(option: SpikeOption): void {
  if (!import.meta.env.DEV || !isOption(option)) return;
  chosen = option;
  try {
    window.localStorage.setItem(STORE_KEY, option);
  } catch {
    // a private window: the pick lasts this page only
  }
  for (const listener of listeners) listener(option);
}

/** Called on every pick; returns the way to stop. */
export function onSpikeOption(listener: (option: SpikeOption) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** For tests: forget the pick (the address and store are read again). */
export function resetSpikeOption(): void {
  chosen = null;
  listeners.clear();
}
