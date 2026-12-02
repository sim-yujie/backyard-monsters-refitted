/**
 * LOCAL TEST GAME ONLY: which look Krampus's Ice Shards wear (owner, 2 Dec 2026 grilling: four "juicy ice
 * spikes" trials, picked between in the dev Champion Arena). "today" is the Glacier Volley every player has; A to D
 * are the trials (`spikesFx.ts`). A production build never reads the address or the store: it always answers
 * "today", so no player sees or downloads a trial.
 *
 * Picked with the dev buttons (`ui/attack/SpikePicker.ts`) or `?krampusspikes=a|b|c|d|today` (films). A pick takes
 * effect on Krampus's next shot, no reload. It lasts for the page only (as the Arena's own picks do), so a reload
 * is back on Today unless the address asks for a trial: a trial never lingers in the dev game's raids unseen.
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

const isOption = (value: string | null | undefined): value is SpikeOption =>
  value !== null && value !== undefined && (SPIKE_OPTIONS as readonly string[]).includes(value);

/** `?krampusspikes=...` in an address, or null. */
export const spikeOptionFrom = (search: string): SpikeOption | null => {
  const value = new URLSearchParams(search).get("krampusspikes")?.toLowerCase();
  return isOption(value) ? value : null;
};

let chosen: SpikeOption | null = null;
const listeners = new Set<(option: SpikeOption) => void>();

/** The look Krampus's next Ice Shards shot wears: "today" in a production build. */
export function spikeOption(): SpikeOption {
  if (!import.meta.env.DEV) return "today";
  if (chosen === null) {
    const search = typeof window === "undefined" ? "" : window.location.search;
    chosen = spikeOptionFrom(search) ?? "today";
  }
  return chosen;
}

/** Picks a look (dev only; a production build ignores it). */
export function setSpikeOption(option: SpikeOption): void {
  if (!import.meta.env.DEV || !isOption(option)) return;
  chosen = option;
  for (const listener of listeners) listener(option);
}

/** Called on every pick; returns the way to stop. */
export function onSpikeOption(listener: (option: SpikeOption) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** For tests: forget the pick (the address is read again). */
export function resetSpikeOption(): void {
  chosen = null;
  listeners.clear();
}
