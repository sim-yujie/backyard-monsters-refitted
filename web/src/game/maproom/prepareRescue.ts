import { LATEST_RELEASE } from "@/data/changelog";

/**
 * The rescue for a device where Map Room 2's "Preparing map" never ends (bug report 72, 26 Nov 2026:
 * an Android tablet stuck at 33% on every open).
 *
 * The likely cause (not proven on the device): its programs compile so slowly, or never finish, that
 * the page stops drawing meanwhile, so the card stands still and the stall guard, which ran only with
 * the frames, could not end it. Nothing throws, so nothing was reported either. The map then opens at
 * Low on that device (the player's own Quality stays for the yard); a device whose loading fails at
 * Low too opens with its plain tiles, without the painted look.
 *
 * **The mark earns itself, and it heals (patch 10.3).** In nine days the live game sent 337 "map held
 * at Low" lines from ~20 devices but saw only 11 real stalls: the old rules wrote a mark the moment
 * the loading card appeared and took it back only when the map closed properly, so a closed tab, a
 * reload, a back button or a phone killing the page each left one, and two of those held the device at
 * Low for ever. Now:
 *
 * - Nothing is written when the card appears. A mark is written only when the stall guard really
 *   fires or a program really fails ({@link notePrepareStalled}); closing a tab costs nothing.
 * - {@link FAIL_LIMIT} such failures in a row hold the map at Low here, not one: a single lost
 *   context is a transient, not a verdict. The same count at Low again steps down to the plain tiles.
 * - An open that finished ({@link notePrepareFinished}) clears the run of failures, and can never
 *   latch anything itself.
 * - What is kept is stamped with the day and the release ({@link LATCH_RELEASE}), and forgotten
 *   after {@link LATCH_MS} or on a new beta, whichever comes first: the player's own level gets
 *   another try.
 *
 * Picking a Quality in Settings also clears it (`quality.ts` setQuality).
 *
 * **What a retry costs in reports.** Every retry that fails again sends two `map-stalled` lines and
 * one `map-low`, so how often a stuck device retries sets how noisy the dashboard is. That is why
 * the stamp is the release and not `GAME_VERSION`: patches go out most days, and stamping those
 * would have every stuck device retrying on every patch day. As it stands a stuck device retries at
 * most once a week, and once more on each new beta. If the dashboard's `map-stalled` count still
 * jumps after this ships, the knob is this file: drop the version term from {@link stale} and leave
 * {@link LATCH_MS} alone, so only the week governs.
 *
 * With site data blocked, or anything unreadable kept, it is off.
 */

/**
 * Where it is kept: `{"fails":<n>,"failsLow":<n>,"low":true,"plain":true,"at":<ms>,"ver":"<release>"}`
 * (`ver` is {@link LATCH_RELEASE}, the beta, not the patch).
 *
 * A new key for patch 10.3: the 9.2/9.3 key held latches earned under the old rules (a closed tab
 * counted as a failure), with no stamp to expire them, so the devices stuck under it would have
 * stayed stuck for ever. {@link OLD_PREPARE_RESCUE_KEY} is removed the first time anything is read.
 */
export const PREPARE_RESCUE_KEY = "bymr.mr2PrepareRescue.2";

/** Patch 9.2/9.3's key, dropped on sight: every latch in it was earned under rules we no longer trust. */
export const OLD_PREPARE_RESCUE_KEY = "bymr.mr2PrepareRescue";

/** Failed opens in a row before the map stays at Low here (and, at Low, before the plain tiles). */
export const FAIL_LIMIT = 2;

/**
 * How long what is kept lives. A latched device tries the player's own level again after this, and a
 * failure older than this no longer counts towards the next one. A week: long enough that a device
 * that really cannot draw the look is not asked again every day, short enough that a bad week on a
 * phone does not follow the player for ever.
 */
export const LATCH_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * The release what is kept is stamped with, and compared against on the next read: a full beta
 * (`2.0.0-beta.10`, the changelog's newest entry — the one whose "What's new" cards pop up), not
 * the patch (`data/gameVersion.ts` `GAME_VERSION`, which moves most days). A new beta is the owner's
 * sense of a release, and it is a real chance that the device's trouble is fixed; a patch is not
 * worth sending every stuck device round the loading card again. Empty with no changelog at all,
 * which simply leaves the week ({@link LATCH_MS}) to govern on its own.
 */
export const LATCH_RELEASE = LATEST_RELEASE?.version ?? "";

/**
 * A card that moved within this long before the player left was an ordinary leave. Above the
 * longest ordinary wait at one percent (the look's art, up to ~15.5 s, `MapRenderer.ts` ART_WAIT_MS).
 */
export const MOVING_MS = 20_000;

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;

interface Kept {
  /** Opens above Low in a row whose preparation really failed. */
  readonly fails: number;
  /** Opens at Low in a row whose preparation really failed. */
  readonly failsLow: number;
  /** The map opens at Low here. */
  readonly low: boolean;
  /** The map opens with its plain tiles here (patch 9.3). */
  readonly plain: boolean;
  /** When the last failure was written (ms since the epoch), or null for nothing kept. */
  readonly at: number | null;
  /** The release ({@link LATCH_RELEASE}) it was written on, or null. */
  readonly ver: string | null;
}

/** What {@link notePrepareStalled} latched on this failure, for the one line it is worth reporting. */
export interface Latched {
  /** The map is held at Low from now on, and was not before. */
  readonly low: boolean;
  /** The map is on its plain tiles from now on, and was not before. */
  readonly plain: boolean;
}

const NOTHING: Kept = { fails: 0, failsLow: 0, low: false, plain: false, at: null, ver: null };

const isCount = (value: unknown): value is number => typeof value === "number" && Number.isInteger(value) && value >= 0;

const browserStore = (): Store | null => {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
};

/** Patch 9.2/9.3's key is dropped once a page load, whichever read comes first. */
let oldDropped = false;

/** Tests: read the old key again on the next read. */
export const resetOldRescueDrop = (): void => {
  oldDropped = false;
};

/**
 * Unsticks every device held by the old rules (patch 10.3): the 9.2/9.3 value is removed, never
 * read. A device that is really broken earns a new mark, with a stamp, the next time it fails twice.
 */
const dropOld = (store: Store): void => {
  if (oldDropped) return;
  oldDropped = true;
  try {
    store.removeItem(OLD_PREPARE_RESCUE_KEY);
  } catch {
    // Site data blocked: nothing was kept under it either.
  }
};

/** Whether what was kept is too old, or from another release, to still count. */
const stale = (kept: Kept, now: number, version: string): boolean =>
  kept.at === null || kept.ver !== version || now - kept.at >= LATCH_MS || kept.at > now;

/**
 * What is kept, with anything stale forgotten and removed on the spot; null when nothing can be
 * read or kept (the rescue is then off).
 */
const read = (store: Store | null, now = Date.now(), version = LATCH_RELEASE): Kept | null => {
  if (!store) return null;
  dropOld(store);
  try {
    const raw = store.getItem(PREPARE_RESCUE_KEY);
    if (raw === null) return NOTHING;
    const held = JSON.parse(raw) as { fails?: unknown; failsLow?: unknown; low?: unknown; plain?: unknown; at?: unknown; ver?: unknown } | null;
    const fails = held?.fails ?? 0;
    const failsLow = held?.failsLow ?? 0;
    if (!isCount(fails) || !isCount(failsLow)) return null;
    const at = typeof held?.at === "number" && Number.isFinite(held.at) ? held.at : null;
    const kept: Kept = {
      fails,
      failsLow,
      low: held?.low === true,
      plain: held?.plain === true,
      at,
      ver: typeof held?.ver === "string" ? held.ver : null,
    };
    if (!stale(kept, now, version)) return kept;
    store.removeItem(PREPARE_RESCUE_KEY);
    return NOTHING;
  } catch {
    return null;
  }
};

const write = (store: Store | null, kept: Kept): void => {
  try {
    if (kept.fails <= 0 && kept.failsLow <= 0 && !kept.low && !kept.plain) store?.removeItem(PREPARE_RESCUE_KEY);
    else
      store?.setItem(
        PREPARE_RESCUE_KEY,
        JSON.stringify({
          ...(kept.fails > 0 ? { fails: kept.fails } : {}),
          ...(kept.failsLow > 0 ? { failsLow: kept.failsLow } : {}),
          ...(kept.low ? { low: true } : {}),
          ...(kept.plain ? { plain: true } : {}),
          ...(kept.at === null ? {} : { at: kept.at }),
          ...(kept.ver === null ? {} : { ver: kept.ver }),
        }),
      );
  } catch {
    // Site data blocked: the rescue is off.
  }
};

/** Changes what is kept, when it can be read. */
const change = (store: Store | null, next: (kept: Kept) => Kept, now = Date.now(), version = LATCH_RELEASE): void => {
  const kept = read(store, now, version);
  if (kept) write(store, next(kept));
};

/** How many opens in a row really failed to prepare here (0 when nothing is kept). */
export const failedPrepares = (store: Store | null = browserStore(), now?: number, version?: string): number =>
  read(store, now, version)?.fails ?? 0;

/** Whether the map opens at Low on this device. */
export const lowMapHere = (store: Store | null = browserStore(), now?: number, version?: string): boolean => {
  const kept = read(store, now, version);
  return kept !== null && (kept.low || kept.plain || kept.fails >= FAIL_LIMIT);
};

/** Whether the map opens with its plain tiles (no painted look) on this device: its loading failed at Low too. */
export const plainMapHere = (store: Store | null = browserStore(), now?: number, version?: string): boolean => {
  const kept = read(store, now, version);
  return kept !== null && (kept.plain || kept.failsLow >= FAIL_LIMIT);
};

/**
 * The card had to be ended: it stood still with the page alive, or a program the full look needs
 * really failed. {@link FAIL_LIMIT} of those in a row and the map opens at Low here from the next
 * open on, or on its plain tiles when they happened at Low. `atLow`: the map was drawn at Low.
 *
 * Returns what this failure newly latched, so it can be reported once (`graphicsLog.ts`) instead of
 * on every page load afterwards.
 */
export const notePrepareStalled = (store: Store | null = browserStore(), atLow = false, now = Date.now(), version = LATCH_RELEASE): Latched => {
  const before = read(store, now, version);
  if (!before) return { low: false, plain: false };
  const fails = atLow ? before.fails : before.fails + 1;
  const failsLow = atLow ? before.failsLow + 1 : before.failsLow;
  const low = before.low || before.plain || fails >= FAIL_LIMIT;
  const plain = before.plain || failsLow >= FAIL_LIMIT;
  // A latch replaces the run that earned it: the count starts again at the level below.
  write(store, {
    fails: low ? 0 : fails,
    failsLow: plain ? 0 : failsLow,
    low,
    plain,
    at: now,
    ver: version,
  });
  const wasLow = before.low || before.plain || before.fails >= FAIL_LIMIT;
  const wasPlain = before.plain || before.failsLow >= FAIL_LIMIT;
  return { low: low && !wasLow, plain: plain && !wasPlain };
};

/**
 * The full look came in: the run of failures ends. It can never latch anything itself (patch 10.3:
 * it used to read the counter its own open had already raised, so a map that loaded perfectly could
 * push the device down a rung). A device already held at Low, or on the plain tiles, stays there
 * until its stamp runs out: what succeeded there was the level it was held at, not the player's own.
 */
export const notePrepareFinished = (store: Store | null = browserStore(), now?: number, version?: string): void =>
  change(store, (kept) => ({ ...kept, fails: 0, failsLow: 0 }), now, version);

/** Forgets it all (the player picked a Quality, so their own level gets another try on the map). */
export const clearPrepareRescue = (store: Store | null = browserStore()): void => {
  try {
    store?.removeItem(PREPARE_RESCUE_KEY);
    store?.removeItem(OLD_PREPARE_RESCUE_KEY);
  } catch {
    // Site data blocked: nothing was kept.
  }
};

/** How the map is held on this device, for the look report (`app/lookReport.ts`, counted with SQL). */
export type MapHold = "ok" | "low" | "plain";

/** What to send with the look: `plain`, `low`, or `ok` for a device nothing holds back. */
export const mapHoldHere = (store: Store | null = browserStore(), now?: number, version?: string): MapHold =>
  plainMapHere(store, now, version) ? "plain" : lowMapHere(store, now, version) ? "low" : "ok";
