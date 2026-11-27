/**
 * The rescue for a device where Map Room 2's "Preparing map" never ends (bug report 72, 26 Nov 2026:
 * an Android tablet stuck at 33% on every open).
 *
 * On such a device the painted look's programs take so long to compile, or never finish, that the
 * page stops drawing while they compile: the loading card stands still, and the stall guard, which
 * runs with the frames, cannot help. Nothing throws, so nothing was reported either.
 *
 * So, as safe mode does for the yard (`safeMode.ts`), each open whose loading card shows leaves a
 * mark in this browser, taken back when the full look comes in, or when the player leaves while the
 * card was still moving (an ordinary leave, not a hang). A card that stood still, a page that froze
 * or was closed meanwhile, leaves its mark. {@link UNFINISHED_LIMIT} of them in a row, and the map
 * opens with its plain tiles on this device from then on, without the painted look. Picking a
 * Quality in Settings clears it (`quality.ts` setQuality), so the player can try again.
 *
 * With site data blocked, or anything unreadable kept, it is off.
 */

/** Where it is kept: `{"unfinished":<n>}`. */
export const PREPARE_RESCUE_KEY = "bymr.mr2PrepareRescue";
/** Opens in a row whose loading card never finished before the map stays plain here. */
export const UNFINISHED_LIMIT = 2;
/** A card that moved within this long before the player left was an ordinary leave. */
export const MOVING_MS = 10_000;

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;

const browserStore = (): Store | null => {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
};

/** The opens in a row whose card never finished; null when nothing can be read or kept. */
const readUnfinished = (store: Store | null): number | null => {
  if (!store) return null;
  try {
    const raw = store.getItem(PREPARE_RESCUE_KEY);
    if (raw === null) return 0;
    const kept = JSON.parse(raw) as { unfinished?: unknown } | null;
    const count = kept?.unfinished;
    return typeof count === "number" && Number.isInteger(count) && count >= 0 ? count : null;
  } catch {
    return null;
  }
};

const write = (store: Store | null, unfinished: number): void => {
  try {
    if (unfinished <= 0) store?.removeItem(PREPARE_RESCUE_KEY);
    else store?.setItem(PREPARE_RESCUE_KEY, JSON.stringify({ unfinished }));
  } catch {
    // Site data blocked: the rescue is off.
  }
};

/** How many opens in a row never finished preparing here (0 when nothing is kept). */
export const unfinishedPrepares = (store: Store | null = browserStore()): number => readUnfinished(store) ?? 0;

/** Whether the map opens plain (no painted look) on this device. */
export const plainMapHere = (store: Store | null = browserStore()): boolean => unfinishedPrepares(store) >= UNFINISHED_LIMIT;

/** The loading card showed on this open: its mark, until it ends well. */
export const notePrepareShown = (store: Store | null = browserStore()): void => {
  const count = readUnfinished(store);
  if (count !== null) write(store, count + 1);
};

/** The full look came in: every mark goes, the device is fine. */
export const notePrepareFinished = (store: Store | null = browserStore()): void => {
  if (readUnfinished(store) !== null) write(store, 0);
};

/** The player left while the card was still moving: this open's mark goes back. */
export const notePrepareLeft = (store: Store | null = browserStore()): void => {
  const count = readUnfinished(store);
  if (count !== null) write(store, count - 1);
};

/** Forgets it all (the player picked a Quality, so the painted look gets another try). */
export const clearPrepareRescue = (store: Store | null = browserStore()): void => {
  write(store, 0);
};
