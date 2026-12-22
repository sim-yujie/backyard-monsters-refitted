import { getSession } from "@/api/auth";
import { MAX_BOOKMARK_NAME_LENGTH, type Bookmark } from "@/api/bookmarks";
import type { PracticeView } from "@/api/dominionTypes";
import { browserStorage } from "@/game/yard/planner/draft";

export const MAX_EVENT_BOOKMARKS = 10;

/**
 * The event map's own bookmarks, kept in this browser for this account. One
 * entry each for practice and the season; a new season or game starts empty.
 */
export function mapBookmarks({ startsAt, size }: Pick<PracticeView, "startsAt" | "size">, practice: boolean) {
  const key = `bymr.dominion.bookmarks.${getSession()?.userId ?? 0}.${practice ? "practice" : "season"}`;
  const inside = (at: unknown) => Number.isSafeInteger(at) && (at as number) >= 0 && (at as number) < size;
  return {
    read(): Bookmark[] {
      try {
        const saved = JSON.parse(browserStorage()?.getItem(key) ?? "null") as { startsAt?: unknown; bookmarks?: unknown } | null;
        if (saved?.startsAt !== startsAt || !Array.isArray(saved.bookmarks)) return [];
        return (saved.bookmarks as (Partial<Bookmark> | null)[])
          .filter((one): one is Bookmark => inside(one?.x) && inside(one?.y) && typeof one?.name === "string")
          .slice(0, MAX_EVENT_BOOKMARKS)
          .map(({ x, y, name }) => ({ x, y, name: name.slice(0, MAX_BOOKMARK_NAME_LENGTH) }));
      } catch {
        return [];
      }
    },
    write(bookmarks: readonly Bookmark[]): void {
      try {
        browserStorage()?.setItem(key, JSON.stringify({ startsAt, bookmarks }));
      } catch {
        // Full or blocked storage: the bookmarks last until the map closes.
      }
    },
  };
}
