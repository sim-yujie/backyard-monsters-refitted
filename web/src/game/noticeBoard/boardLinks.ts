/**
 * Ways out of the Notice Board into the game's older windows, set by the
 * plugins that own them, so a poster can open them without importing the
 * plugin: the Events page (`plugins/events.ts`, the placeholder Events tab's
 * button until the Events posters land). The Quests window it also led to is
 * gone (owner, 15 Dec 2026): its quests are on Today.
 */

export type BoardLink = "eventsPage";

const links = new Map<BoardLink, () => void>();

/** Sets (or with null, clears) a way out. */
export const setBoardLink = (link: BoardLink, run: (() => void) | null): void => {
  if (run) links.set(link, run);
  else links.delete(link);
};

/** The way out, if its owner is mounted. */
export const boardLink = (link: BoardLink): (() => void) | null => links.get(link) ?? null;

/** The new player's starter checklist as the Events plugin keeps it (`ui/events/starterChecklist.ts`). */
export interface StarterChecklistFeed {
  /**
   * The steps with the yard's own facts on top, or null when the yard shows
   * no card (all done, over, or Bob's guide running).
   */
  steps(): readonly { readonly id: string; readonly done: boolean }[] | null;
  /** Unfolds the yard's card and brings it forward (the board's "First steps" line, owner 15 Dec 2026). */
  open(): void;
}

let checklist: StarterChecklistFeed | null = null;

/** Set by the Events plugin while it is mounted, for the Today tab's "First steps" line. */
export const setStarterChecklistFeed = (feed: StarterChecklistFeed | null): void => {
  checklist = feed;
};

export const starterChecklistFeed = (): StarterChecklistFeed | null => checklist;
