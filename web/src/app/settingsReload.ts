/**
 * The settings that only show on a fresh page (owner, Review Desk 9 Dec 2026):
 * Style (Modern or Classic), Music and Monster detail (the Quality row) are
 * read once as the game starts, so after a change in Settings the game saves
 * it, says "Applying…" and reloads by itself. A reload always opens the
 * player's own main yard (`BootScene`; the yard asked for, an outpost or the
 * Inferno, is kept only in the page's memory, `game/yard/ownYards.ts`).
 *
 * Never mid-fight, and never over unsaved work: while a fight is on screen
 * (an attack, a wild raid, a Baiter practice or a replay) or the Yard Planner
 * holds unsaved changes, the reload waits ({@link holdReload}) and fires once
 * that has ended, after a short settle so the fight's last save goes first.
 *
 * Weather, Look, Time, Font and the yard ground need none of this: they show
 * at once.
 */

import { keepSettingsPlace } from "@/app/settingsReopen";

/** What holds a reload back. */
export type ReloadHold = "fight" | "planner";

export const RELOAD_TEXT = {
  applying: "Applying…",
  /** Said in Settings when the change waits. */
  waits: {
    fight: "Saved. Applies when the fight ends.",
    planner: "Saved. Applies when you close the Yard Planner.",
  } satisfies Record<ReloadHold, string>,
} as const;

/** How often a waiting reload looks again. */
export const RELOAD_WAIT_CHECK_MS = 1000;
/** How long a released hold must stay released before the reload fires (the fight's last save, the next screen's start). */
export const RELOAD_SETTLE_MS = 2000;
/** How long "Applying…" shows before the page goes. */
export const RELOAD_NOTICE_MS = 600;

/** What the reload touches, swapped in a test. */
export interface ReloadPage {
  reload(): void;
  /** Shows "Applying…" on every screen. */
  notice(text: string): void;
  later(run: () => void, ms: number): void;
  now(): number;
}

let host: HTMLElement | null = null;
let notice: HTMLElement | null = null;

/** Where "Applying…" shows: the game's host (`main.ts`), as the "New version" card. */
export const setReloadHost = (element: HTMLElement): void => {
  host = element;
};

/** Shows `text` in the small card on the host, over every window. */
export const showReloadNotice = (text: string): void => {
  const parent = host ?? (typeof document === "undefined" ? null : document.body);
  if (!parent) return;
  if (!notice) {
    notice = document.createElement("div");
    // `kit win-apply`: the junkyard kit, small (kit-toasts.css; window roll-out batch 11).
    notice.className = "apply-notice kit win-apply kit-bg--d";
    notice.setAttribute("role", "status");
    notice.setAttribute("aria-live", "polite");
  }
  notice.textContent = text;
  if (notice.parentElement !== parent) parent.append(notice);
};

const realPage: ReloadPage = {
  reload: () => {
    // Settings still open as the page goes opens again where it was (`app/settingsReopen.ts`).
    keepSettingsPlace();
    window.location.reload();
  },
  notice: showReloadNotice,
  later: (run, ms) => void setTimeout(run, ms),
  now: () => Date.now(),
};

const holds = new Set<() => ReloadHold | null>();
let pending: ReloadPage | null = null;
let looking = false;
let firing = false;
/** When a hold was last seen holding. */
let heldAt: number | null = null;

/** What holds a reload back now; null when nothing does. A hold that throws holds nothing. */
export const reloadHeldBy = (): ReloadHold | null => {
  for (const holding of holds) {
    try {
      const why = holding();
      if (why) return why;
    } catch {
      // A screen half torn down: it holds nothing.
    }
  }
  return null;
};

/**
 * Holds every reload back while `holding` says so (a screen asks it each time
 * a waiting reload looks); returns the release, which lets a waiting reload
 * go once nothing else holds it.
 */
export const holdReload = (holding: () => ReloadHold | null): (() => void) => {
  holds.add(holding);
  return () => {
    holds.delete(holding);
  };
};

const look = (): void => {
  const page = pending;
  looking = false;
  if (!page || firing) return;
  const now = page.now();
  if (reloadHeldBy()) heldAt = now;
  if (heldAt !== null && now - heldAt < RELOAD_SETTLE_MS) {
    looking = true;
    page.later(look, heldAt === now ? RELOAD_WAIT_CHECK_MS : RELOAD_SETTLE_MS - (now - heldAt));
    return;
  }
  firing = true;
  page.notice(RELOAD_TEXT.applying);
  page.later(() => page.reload(), RELOAD_NOTICE_MS);
};

/**
 * A setting that shows on a fresh page was saved: reload now, or once no
 * fight or unsaved work holds it back. Returns what holds it (for Settings to
 * say so), or null when the page is going now. Asked again while waiting, it
 * waits on.
 */
export const applyByReload = (page: ReloadPage = realPage): ReloadHold | null => {
  const why = reloadHeldBy();
  pending = page;
  if (why) heldAt = page.now();
  if (!looking && !firing) look();
  return why;
};

/** Whether a reload is on its way (now, or waiting on a hold). */
export const reloadPending = (): boolean => pending !== null;

/** Forgets every hold and any waiting reload (tests). */
export const resetSettingsReloadForTests = (): void => {
  holds.clear();
  pending = null;
  looking = false;
  firing = false;
  heldAt = null;
  notice?.remove();
  notice = null;
  host = null;
};
