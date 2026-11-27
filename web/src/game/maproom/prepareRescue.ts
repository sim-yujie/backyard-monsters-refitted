/**
 * The rescue for a device where Map Room 2's "Preparing map" never ends (bug report 72, 26 Nov 2026:
 * an Android tablet stuck at 33% on every open).
 *
 * The likely cause (not proven on the device): its programs compile so slowly, or never finish, that
 * the page stops drawing meanwhile, so the card stands still and the stall guard, which ran only with
 * the frames, could not end it. Nothing throws, so nothing was reported either.
 *
 * So, as safe mode does for the yard (`safeMode.ts`), each open whose loading card shows leaves a
 * mark in this browser, taken back when the full look comes in, or when the player leaves while the
 * card was still moving (an ordinary leave, not a hang). A page that froze or was closed meanwhile
 * leaves its mark; {@link UNFINISHED_LIMIT} of them in a row, or one card the stall guard had to
 * end, and the map opens at Low on this device from then on (the player's own Quality stays for the
 * yard). Low worked on the reporter's tablet every time (Adreno 610: 6 of 6 opens in ~4 s, while all
 * 8 on Medium never finished). Picking a Quality in Settings clears it (`quality.ts` setQuality), so
 * the player can try again.
 *
 * With site data blocked, or anything unreadable kept, it is off.
 */

/** Where it is kept: `{"unfinished":<n>,"low":true}`. */
export const PREPARE_RESCUE_KEY = "bymr.mr2PrepareRescue";
/** Opens in a row whose loading card never finished before the map stays at Low here. */
export const UNFINISHED_LIMIT = 2;
/**
 * A card that moved within this long before the player left was an ordinary leave. Above the
 * longest ordinary wait at one percent (the look's art, up to ~15.5 s, `MapRenderer.ts` ART_WAIT_MS).
 */
export const MOVING_MS = 20_000;

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;

interface Kept {
  readonly unfinished: number;
  readonly low: boolean;
}

const NOTHING: Kept = { unfinished: 0, low: false };

const browserStore = (): Store | null => {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
};

/** What is kept; null when nothing can be read or kept (the rescue is then off). */
const read = (store: Store | null): Kept | null => {
  if (!store) return null;
  try {
    const raw = store.getItem(PREPARE_RESCUE_KEY);
    if (raw === null) return NOTHING;
    const kept = JSON.parse(raw) as { unfinished?: unknown; low?: unknown } | null;
    const count = kept?.unfinished;
    if (typeof count !== "number" || !Number.isInteger(count) || count < 0) return null;
    return { unfinished: count, low: kept?.low === true };
  } catch {
    return null;
  }
};

const write = (store: Store | null, kept: Kept): void => {
  try {
    if (kept.unfinished <= 0 && !kept.low) store?.removeItem(PREPARE_RESCUE_KEY);
    else store?.setItem(PREPARE_RESCUE_KEY, JSON.stringify({ unfinished: Math.max(0, kept.unfinished), low: kept.low }));
  } catch {
    // Site data blocked: the rescue is off.
  }
};

/** Changes what is kept, when it can be read. */
const change = (store: Store | null, next: (kept: Kept) => Kept): void => {
  const kept = read(store);
  if (kept) write(store, next(kept));
};

/** How many opens in a row never finished preparing here (0 when nothing is kept). */
export const unfinishedPrepares = (store: Store | null = browserStore()): number => read(store)?.unfinished ?? 0;

/** Whether the map opens at Low on this device. */
export const lowMapHere = (store: Store | null = browserStore()): boolean => {
  const kept = read(store);
  return kept !== null && (kept.low || kept.unfinished >= UNFINISHED_LIMIT);
};

/** The loading card showed on this open: its mark, until it ends well. */
export const notePrepareShown = (store: Store | null = browserStore()): void =>
  change(store, (kept) => ({ ...kept, unfinished: kept.unfinished + 1 }));

/** The stall guard had to end the card (the page was alive, the look never came): Low from the next open. */
export const notePrepareStalled = (store: Store | null = browserStore()): void => change(store, () => ({ unfinished: 0, low: true }));

/** The full look came in: the marks go; a device already held at Low stays there. */
export const notePrepareFinished = (store: Store | null = browserStore()): void =>
  change(store, (kept) => ({ unfinished: 0, low: kept.low || kept.unfinished >= UNFINISHED_LIMIT }));

/** The player left while the card was still moving: this open's mark goes back. */
export const notePrepareLeft = (store: Store | null = browserStore()): void =>
  change(store, (kept) => ({ ...kept, unfinished: kept.unfinished - 1 }));

/** Forgets it all (the player picked a Quality, so their own level gets another try on the map). */
export const clearPrepareRescue = (store: Store | null = browserStore()): void => {
  try {
    store?.removeItem(PREPARE_RESCUE_KEY);
  } catch {
    // Site data blocked: nothing was kept.
  }
};
