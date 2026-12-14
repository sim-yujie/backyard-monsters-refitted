import type { WaveCardSpot } from "@/game/waves/waveFeed";
import type { EventsPanelOptions, EventsPanelView } from "@/ui/events/EventsPanel";
import { tickEventsPage } from "@/ui/events/EventsPanel";

/**
 * The Events tab's link to the events plugin (`game/yard/plugins/events.ts`,
 * beta 12): the plugin keeps reading the list, claiming and ticking as it did
 * for the Events page, and publishes here what the page used to get, so the
 * tab's posters and big view draw the same data and call the same actions.
 *
 * - {@link setEventsSource}: the plugin's view and actions while it is mounted.
 * - {@link eventsChanged}: the plugin's data moved (a read, a claim, the wave
 *   feed); the board redraws its Events tab.
 * - {@link tickEventsBoard}: the plugin's one-second tick; the board's
 *   countdowns move on without a redraw.
 * - {@link requestEventsBoard}: the plugin asks the board to show the Events
 *   tab (a tier reached, Brukkarg War's "View event"), where it used to open
 *   its page.
 */

export interface EventsSource {
  /** What the Events page would show now. */
  view(): EventsPanelView;
  /** The page's actions: claims, check-in, Map Room 2, crystals, the clear pick. */
  readonly options: EventsPanelOptions;
  /** Reads the list again (one read at a time). */
  load(): Promise<void>;
}

/** Where the board should land when the plugin asks for it. */
export type EventsBoardRequest = { readonly kind: "claim" } | { readonly kind: "wave"; readonly spot: WaveCardSpot };

let source: EventsSource | null = null;
const listeners = new Set<() => void>();
let requestHandler: ((request: EventsBoardRequest) => boolean) | null = null;
let closer: (() => void) | null = null;
/** The roots the tick moves on: the open board's Events tab and its big view. */
const tickRoots = new Set<ParentNode>();

export const setEventsSource = (next: EventsSource | null): void => {
  source = next;
  eventsChanged();
};

export const eventsSource = (): EventsSource | null => source;

/** Calls `listener` when the events data changes; returns the call that stops it. */
export const onEventsChange = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export const eventsChanged = (): void => {
  for (const listener of [...listeners]) listener();
};

/** The board's Events tab answers {@link requestEventsBoard}; null when it is gone. */
export const setEventsBoardHandler = (handler: ((request: EventsBoardRequest) => boolean) | null): void => {
  requestHandler = handler;
};

/** Asks the board to show the Events tab; false when no board took it (the caller falls back to its page). */
export const requestEventsBoard = (request: EventsBoardRequest): boolean => requestHandler?.(request) ?? false;

/** How the plugin closes the board before it opens another window (Map Room 2, Abilities, the build menu). */
export const setEventsBoardCloser = (close: (() => void) | null): void => {
  closer = close;
};

export const closeEventsBoard = (): void => closer?.();

/** Adds a root for the tick; returns the call that removes it. */
export const tickRoot = (root: ParentNode): (() => void) => {
  tickRoots.add(root);
  return () => tickRoots.delete(root);
};

/** The plugin's tick: every countdown under the board's roots moves to `now`. */
export const tickEventsBoard = (now: number): void => {
  for (const root of tickRoots) {
    if (root instanceof Node && !root.isConnected) {
      tickRoots.delete(root);
      continue;
    }
    tickEventsPage(root, now);
  }
};

/** Forgets everything, for tests. */
export const resetEventsSource = (): void => {
  source = null;
  listeners.clear();
  requestHandler = null;
  closer = null;
  tickRoots.clear();
};
