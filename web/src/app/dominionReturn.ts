/**
 * Where a reload should land: a player inside Monster Dominion goes back there
 * instead of staying in the main yard. The note lives as long as the tab and
 * goes when the player leaves the event or signs out. The main yard loads
 * first, since sound and the season's state come with it.
 */
export type DominionPlace = "practice" | { readonly startsAt: number };

const KEY = "bymr.dominion";

const store = (): Storage | null => {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
};

export const keepDominionPlace = (place: DominionPlace | null): void => {
  try {
    if (place === null) store()?.removeItem(KEY);
    else store()?.setItem(KEY, JSON.stringify(place));
  } catch {
    // Without storage a reload opens the main yard.
  }
};

/** Read the note once per page; it is written again when the event opens. */
export const takeDominionPlace = (): DominionPlace | null => {
  try {
    const raw = store()?.getItem(KEY);
    if (!raw) return null;
    keepDominionPlace(null);
    const place = JSON.parse(raw) as unknown;
    if (place === "practice") return place;
    const startsAt = place && typeof place === "object" ? (place as { startsAt?: unknown }).startsAt : undefined;
    return typeof startsAt === "number" ? { startsAt } : null;
  } catch {
    return null;
  }
};
