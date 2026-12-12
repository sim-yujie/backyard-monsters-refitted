import { devLookId } from "./devOverrides";
import type { YardLookTake } from "./lookTake";
import { DEFAULT_TAKE_ID, takeById, YARD_LOOK_TAKES } from "./takes";
import { lookChoice, onLookChoice } from "./yardChoice";

/**
 * The look take on show: a development build's `?yardlook=<id>` when that
 * take exists, else the player's Look pick (Settings, or the dev chip:
 * `yardChoice.ts`), else {@link DEFAULT_TAKE_ID}.
 */
export const pickTake = (asked: string | null = devLookId() ?? lookChoice()): YardLookTake =>
  (asked !== null ? takeById(asked) : null) ?? takeById(DEFAULT_TAKE_ID) ?? YARD_LOOK_TAKES[0]!;

let chosen: YardLookTake | null = null;
let pinned = false;
const listeners = new Set<(take: YardLookTake) => void>();

// A new Look pick swaps the take live, with no reload.
onLookChoice(() => {
  if (pinned) return;
  const next = pickTake();
  if (next === chosen) return;
  chosen = next;
  for (const listener of listeners) listener(next);
});

/** The take this page shows. */
export const activeTake = (): YardLookTake => (chosen ??= pickTake());

/** Hears the take change (a Look pick); returns the unsubscribe. */
export const onActiveTake = (listener: (take: YardLookTake) => void): (() => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

/** Pins a take for tests (null: pick again). */
export const setActiveTakeForTests = (take: YardLookTake | null): void => {
  chosen = take;
  pinned = take !== null;
};
