/**
 * Ways out of the Notice Board into the game's older windows, set by the
 * plugins that own them, so a poster can open them without importing the
 * plugin: the Events page (`plugins/events.ts`, the placeholder Events tab's
 * button until the Events posters land) and the Quests window
 * (`plugins/quests.ts`, Today's "All quests").
 */

export type BoardLink = "eventsPage" | "questsWindow";

const links = new Map<BoardLink, () => void>();

/** Sets (or with null, clears) a way out. */
export const setBoardLink = (link: BoardLink, run: (() => void) | null): void => {
  if (run) links.set(link, run);
  else links.delete(link);
};

/** The way out, if its owner is mounted. */
export const boardLink = (link: BoardLink): (() => void) | null => links.get(link) ?? null;
