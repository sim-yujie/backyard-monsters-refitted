import { devLookId, onDevPick } from "./devOverrides";
import type { YardLookTake } from "./lookTake";
import { DEFAULT_TAKE_ID, takeById, YARD_LOOK_TAKES } from "./takes";

/**
 * The look take on show: in a development build the dev pick's take
 * (`?yardlook=<id>` or the dev picker) when that take exists, else
 * {@link DEFAULT_TAKE_ID}. A production build always shows the default.
 */
export const pickTake = (asked: string | null = devLookId()): YardLookTake =>
  (asked !== null ? takeById(asked) : null) ?? takeById(DEFAULT_TAKE_ID) ?? YARD_LOOK_TAKES[0]!;

let chosen: YardLookTake | null = null;
let pinned = false;
const listeners = new Set<(take: YardLookTake) => void>();

if (import.meta.env.DEV) {
  // The dev picker swaps the take live (owner's look pick, 5 Dec 2026).
  onDevPick(() => {
    if (pinned) return;
    const next = pickTake();
    if (next === chosen) return;
    chosen = next;
    for (const listener of listeners) listener(next);
  });
}

/** The take this page shows. */
export const activeTake = (): YardLookTake => (chosen ??= pickTake());

/** Hears the take change (development build: the dev picker); returns the unsubscribe. */
export const onActiveTake = (listener: (take: YardLookTake) => void): (() => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

/** Pins a take for tests (null: pick again). */
export const setActiveTakeForTests = (take: YardLookTake | null): void => {
  chosen = take;
  pinned = take !== null;
};
