/**
 * Settings comes back after its own reload (owner, 11 Dec 2026): a Style,
 * Music or Monster detail change reloads the game (`app/settingsReload.ts`),
 * and a player changing several settings would otherwise reopen Settings and
 * find the tab again after each one.
 *
 * So just before that reload fires, if Settings is still open, the page keeps
 * a one-shot note in session storage: the tab, how far its box was scrolled
 * and the row that changed ({@link keepSettingsPlace}). The next page takes
 * the note as it starts ({@link loadSettingsPlace}), so a later refresh by
 * hand never finds it, and the own yard, once drawn, opens Settings there
 * ({@link takeSettingsPlace}). A note older than a minute is dropped, and
 * Settings closed by the time the reload fires (it waited for a fight or the
 * Yard Planner) leaves none: the player has moved on.
 */

/**
 * Where Settings was: its tab, its scroll box's offset, and the control that
 * changed (an element id) with how far below the box's top it showed. The
 * row's spot wins over the offset: the new Style can make the tab taller or
 * shorter above it.
 */
export interface SettingsPlace {
  readonly tab: string;
  readonly scroll: number;
  readonly row: string | null;
  readonly rowTop: number | null;
}

const PLACE_KEY = "bymr.settingsPlace";
/** A note older than this when the next page starts is dropped (the reload never came, or came much later). */
export const SETTINGS_PLACE_MAX_AGE_MS = 60_000;
/** Settings reopens only if the own yard is drawn within this long of the page's start (not after a later sign-in). */
export const SETTINGS_PLACE_READY_MS = 180_000;

type PlaceStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

const sessionStore = (): PlaceStorage | null => {
  try {
    return typeof window === "undefined" ? null : window.sessionStorage;
  } catch {
    return null;
  }
};

/** The open Settings windows, each saying where it is (null once it is gone). */
const openWindows = new Set<() => SettingsPlace | null>();
/** The note this page started with, until the own yard takes it. */
let loaded: { place: SettingsPlace; at: number } | null = null;

/** Settings is open: `where` says where it is now. Returns the call for its close. */
export const settingsOpenAt = (where: () => SettingsPlace | null): (() => void) => {
  openWindows.add(where);
  return () => {
    openWindows.delete(where);
  };
};

/** Where the open Settings is, or null when none is open. */
export const openSettingsPlace = (): SettingsPlace | null => {
  for (const where of openWindows) {
    try {
      const place = where();
      if (place) return place;
    } catch {
      // A window half torn down is not open.
    }
  }
  return null;
};

/** The reload fires now: keeps where Settings is, if it is open, for the next page. Never throws. */
export const keepSettingsPlace = (store: PlaceStorage | null = sessionStore(), now: number = Date.now()): boolean => {
  const place = openSettingsPlace();
  if (!place || !store) return false;
  try {
    store.setItem(PLACE_KEY, JSON.stringify({ ...place, at: now }));
    return true;
  } catch {
    return false;
  }
};

const isPlace = (value: unknown): value is SettingsPlace & { at: number } => {
  if (typeof value !== "object" || value === null) return false;
  const note = value as Record<string, unknown>;
  return (
    typeof note["tab"] === "string" &&
    typeof note["scroll"] === "number" &&
    Number.isFinite(note["scroll"]) &&
    (note["row"] === null || typeof note["row"] === "string") &&
    (note["rowTop"] === null || (typeof note["rowTop"] === "number" && Number.isFinite(note["rowTop"]))) &&
    typeof note["at"] === "number"
  );
};

/**
 * The page starts: takes the note out of storage (it is used once, whatever
 * comes of it) and keeps it for the own yard if it is fresh.
 */
export const loadSettingsPlace = (store: PlaceStorage | null = sessionStore(), now: number = Date.now()): void => {
  loaded = null;
  if (!store) return;
  let raw: string | null;
  try {
    raw = store.getItem(PLACE_KEY);
    if (raw === null) return;
    store.removeItem(PLACE_KEY);
  } catch {
    return;
  }
  let note: unknown;
  try {
    note = JSON.parse(raw);
  } catch {
    return;
  }
  if (!isPlace(note)) return;
  const age = now - note.at;
  if (age < 0 || age > SETTINGS_PLACE_MAX_AGE_MS) return;
  loaded = {
    place: { tab: note.tab, scroll: Math.max(0, note.scroll), row: note.row, rowTop: note.rowTop },
    at: now,
  };
};

/** The own yard is drawn: where Settings should open again, once; null when it should not. */
export const takeSettingsPlace = (now: number = Date.now()): SettingsPlace | null => {
  const note = loaded;
  loaded = null;
  if (!note || now - note.at > SETTINGS_PLACE_READY_MS) return null;
  return note.place;
};

/** Forgets every open window and any note (tests). */
export const resetSettingsReopenForTests = (): void => {
  openWindows.clear();
  loaded = null;
};
