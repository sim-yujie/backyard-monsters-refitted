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
 * A step below Low (patch 9.3): the same tablet's browser later lost its graphics at Low too. So a
 * card that stalls, or whose graphics are lost, while the map is AT Low (the player's own Low or the
 * rescue's), or {@link UNFINISHED_LIMIT} opens in a row at Low that never finished, and the map opens
 * with its plain tiles here, without the painted look. Picking a Quality clears that too.
 *
 * With site data blocked, or anything unreadable kept, it is off.
 */

/** Where it is kept: `{"unfinished":<n>,"low":true,"unfinishedLow":<n>,"plain":true}`. */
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
  /** Opens in a row above Low whose card never finished. */
  readonly unfinished: number;
  readonly low: boolean;
  /** Opens in a row at Low whose card never finished (patch 9.3). */
  readonly unfinishedLow: number;
  /** The map opens with its plain tiles here (patch 9.3). */
  readonly plain: boolean;
}

const NOTHING: Kept = { unfinished: 0, low: false, unfinishedLow: 0, plain: false };

const isCount = (value: unknown): value is number => typeof value === "number" && Number.isInteger(value) && value >= 0;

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
    const kept = JSON.parse(raw) as { unfinished?: unknown; low?: unknown; unfinishedLow?: unknown; plain?: unknown } | null;
    const count = kept?.unfinished;
    // 9.2 kept no count at Low: none is none.
    const atLow = kept?.unfinishedLow ?? 0;
    if (!isCount(count) || !isCount(atLow)) return null;
    return { unfinished: count, low: kept?.low === true, unfinishedLow: atLow, plain: kept?.plain === true };
  } catch {
    return null;
  }
};

const write = (store: Store | null, kept: Kept): void => {
  try {
    if (kept.unfinished <= 0 && !kept.low && kept.unfinishedLow <= 0 && !kept.plain) store?.removeItem(PREPARE_RESCUE_KEY);
    else
      store?.setItem(
        PREPARE_RESCUE_KEY,
        JSON.stringify({
          unfinished: Math.max(0, kept.unfinished),
          low: kept.low,
          ...(kept.unfinishedLow > 0 ? { unfinishedLow: kept.unfinishedLow } : {}),
          ...(kept.plain ? { plain: true } : {}),
        }),
      );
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
  return kept !== null && (kept.low || kept.plain || kept.unfinished >= UNFINISHED_LIMIT);
};

/** Whether the map opens with its plain tiles (no painted look) on this device: its loading failed at Low too. */
export const plainMapHere = (store: Store | null = browserStore()): boolean => {
  const kept = read(store);
  return kept !== null && (kept.plain || kept.unfinishedLow >= UNFINISHED_LIMIT);
};

/**
 * The loading card showed on this open: its mark, until it ends well. `atLow`: the map opened at Low
 * (the player's own, or held there), where the next step down is the plain tiles.
 */
export const notePrepareShown = (store: Store | null = browserStore(), atLow = false): void =>
  change(store, (kept) => (atLow ? { ...kept, unfinishedLow: kept.unfinishedLow + 1 } : { ...kept, unfinished: kept.unfinished + 1 }));

/**
 * The card had to be ended (it stood still with the page alive, or the graphics were lost while it
 * showed): Low from the next open, or the plain tiles when it was at Low already.
 */
export const notePrepareStalled = (store: Store | null = browserStore(), atLow = false): void =>
  change(store, (kept) => ({ unfinished: 0, low: true, unfinishedLow: 0, plain: kept.plain || atLow }));

/** The full look came in: the marks go; a device already held at Low (or plain) stays there. */
export const notePrepareFinished = (store: Store | null = browserStore()): void =>
  change(store, (kept) => ({
    unfinished: 0,
    low: kept.low || kept.unfinished >= UNFINISHED_LIMIT,
    unfinishedLow: 0,
    plain: kept.plain || kept.unfinishedLow >= UNFINISHED_LIMIT,
  }));

/** The player left while the card was still moving (or the tab was hidden when it ended): this open's mark goes back. */
export const notePrepareLeft = (store: Store | null = browserStore(), atLow = false): void =>
  change(store, (kept) => (atLow ? { ...kept, unfinishedLow: kept.unfinishedLow - 1 } : { ...kept, unfinished: kept.unfinished - 1 }));

/** Forgets it all (the player picked a Quality, so their own level gets another try on the map). */
export const clearPrepareRescue = (store: Store | null = browserStore()): void => {
  try {
    store?.removeItem(PREPARE_RESCUE_KEY);
  } catch {
    // Site data blocked: nothing was kept.
  }
};
