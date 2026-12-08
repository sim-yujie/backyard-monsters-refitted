import type { BaseLoadResponse, FrostChainLoadState } from "@/api/types";

/**
 * Frostmaw's Christmas chain on the player's main yard (owner's grilling,
 * 8 Dec 2026; server `services/raids/frostChain.ts`). The server plays each
 * step on the yard's load and says so in the load's `frostchain`; this side
 * only draws what it said:
 *
 * - Steps 1 and 2: a heavy snowstorm for this visit, over whatever weather
 *   the player picked (`YardRenderer.setFrostStorm`), until they leave the
 *   yard. It never comes back on a later visit.
 * - Step 2: the Frostmaw watcher at the yard's north edge, a random
 *   {@link WATCHER_DELAY_MIN_SECONDS}-{@link WATCHER_DELAY_MAX_SECONDS} s
 *   into the visit, standing {@link WATCHER_STAND_SECONDS} s, then walking
 *   off. Gone from the yard before then: missed, for good.
 * - Its footprints at that spot on every visit until step 3.
 *
 * Steps 3-5 are frost raids, warned and fought by the wild raid's own screens
 * (`frostRaid.ts`): nothing here.
 *
 * Pure but for {@link watcherLook}'s and {@link watcherDelayOverride}'s read
 * of the page's address in a development build.
 */

/** The chain's word on this load, or null outside a Frostmaw run. */
export const frostChainOf = (save: Pick<BaseLoadResponse, "frostchain">): FrostChainLoadState | null =>
  save.frostchain ?? null;

/** Whether this load's yard gets the storm: step 1 or 2 played on it. */
export const stormDue = (state: FrostChainLoadState | null): boolean => state?.played === 1 || state?.played === 2;

/** Whether this load's yard gets the watcher: step 2 played on it. */
export const watcherDue = (state: FrostChainLoadState | null): boolean => state?.played === 2;

/** Whether the footprints lie on the yard as it opens (step 2 done on an earlier visit). */
export const footprintsShown = (state: FrostChainLoadState | null): boolean =>
  state?.footprints === true && state.played !== 2;

/**
 * The step a load played, as a key: a yard opened again on the same answer
 * (a store kept across a scene) plays it once only.
 */
export const playedKey = (state: FrostChainLoadState | null): string | null =>
  stormDue(state) ? `${state!.played}:${state!.nextAt ?? 0}` : null;

/* ── The watcher's timing (owner, 8 Dec 2026) ─────────────────────────── */

/** The earliest the watcher appears, seconds into the visit. */
export const WATCHER_DELAY_MIN_SECONDS = 60;
/** The latest. */
export const WATCHER_DELAY_MAX_SECONDS = 300;
/** How long it fades in out of the storm. */
export const WATCHER_FADE_IN_SECONDS = 2.5;
/** How long it stands and watches (owner: "~30 s"). */
export const WATCHER_STAND_SECONDS = 30;
/** How long it takes to walk off and fade into the storm. */
export const WATCHER_WALK_SECONDS = 6;

/** The watcher's delay for this visit, ms: uniform over 1-5 minutes. */
export const watcherDelayMs = (random: () => number = Math.random): number =>
  Math.round((WATCHER_DELAY_MIN_SECONDS + random() * (WATCHER_DELAY_MAX_SECONDS - WATCHER_DELAY_MIN_SECONDS)) * 1000);

/** Where the watcher is, `t` seconds after it began to appear. */
export type WatcherPhase =
  | { readonly kind: "fadeIn"; readonly p: number }
  | { readonly kind: "stand"; readonly p: number }
  | { readonly kind: "walk"; readonly p: number }
  | { readonly kind: "gone" };

/** The watcher's phase at `t` seconds, each `p` 0-1 through its phase. */
export const watcherPhase = (t: number): WatcherPhase => {
  if (t < WATCHER_FADE_IN_SECONDS) return { kind: "fadeIn", p: Math.max(0, t / WATCHER_FADE_IN_SECONDS) };
  const standing = t - WATCHER_FADE_IN_SECONDS;
  if (standing < WATCHER_STAND_SECONDS) return { kind: "stand", p: standing / WATCHER_STAND_SECONDS };
  const walking = standing - WATCHER_STAND_SECONDS;
  if (walking < WATCHER_WALK_SECONDS) return { kind: "walk", p: walking / WATCHER_WALK_SECONDS };
  return { kind: "gone" };
};

/* ── Where it stands (the yard's north edge) ──────────────────────────── */

/**
 * Yard units inside the plot's top corner the watcher stands, along both
 * edges: the yard's world ends only a little past the plot, so a figure
 * outside the corner would stand off the top of the world, under the top bar.
 */
export const WATCHER_INSET = 210;
/** Yard units it walks away ({@link WALK_DIRECTION}) before it is lost in the storm. */
export const WATCHER_WALK_UNITS = 300;

/** A point in yard units (`buildingdata` X/Y space). */
export interface YardPoint {
  readonly x: number;
  readonly y: number;
}

/**
 * The watcher's spot: just inside the plot's top corner, the north of the
 * yard as the screen shows it (the diamond's top is `(-w/2, -h/2)`,
 * `YardGrid.yardBounds`).
 */
export const watcherSpot = (yardWidth: number, yardHeight: number): YardPoint => ({
  x: -yardWidth / 2 + WATCHER_INSET,
  y: -yardHeight / 2 + WATCHER_INSET,
});

/**
 * The way it walks off, a unit vector in yard units: up and to the left on
 * the screen, out past the plot's upper left edge, so it is seen leaving
 * rather than lost at once under the top bar.
 */
export const WALK_DIRECTION: YardPoint = (() => {
  const x = -1;
  const y = -0.3;
  const length = Math.hypot(x, y);
  return { x: x / length, y: y / length };
})();

/** Where it is `p` (0-1) of the way along its walk away. */
export const watcherWalkPoint = (spot: YardPoint, p: number): YardPoint => {
  const k = Math.max(0, Math.min(1, p)) * WATCHER_WALK_UNITS;
  return { x: spot.x + WALK_DIRECTION.x * k, y: spot.y + WALK_DIRECTION.y * k };
};

/** One footprint, in yard units, and which foot (`left` is drawn turned the other way). */
export interface Footprint extends YardPoint {
  readonly left: boolean;
}

/** Yard units between one step and the next on the walk away. */
export const STRIDE = 34;
/** Yard units between the two feet, across the walk. */
export const FEET_APART = 16;

/**
 * The footprints the watcher leaves: two where it stood, then one each
 * stride along its walk away, left and right in turn. The same every time,
 * so a later visit shows them where the watcher stood.
 */
export const footprintsOf = (spot: YardPoint): Footprint[] => {
  const prints: Footprint[] = [];
  const half = FEET_APART / 2;
  // Across the walk: a quarter turn of its direction.
  const across = (point: YardPoint, side: number): YardPoint => ({
    x: point.x - side * half * WALK_DIRECTION.y,
    y: point.y + side * half * WALK_DIRECTION.x,
  });
  prints.push({ ...across(spot, -1), left: true }, { ...across(spot, 1), left: false });
  const steps = Math.floor(WATCHER_WALK_UNITS / STRIDE);
  for (let i = 1; i <= steps; i += 1) {
    const at = watcherWalkPoint(spot, (i * STRIDE) / WATCHER_WALK_UNITS);
    const left = i % 2 === 1;
    prints.push({ ...across(at, left ? -1 : 1), left });
  }
  return prints;
};

/* ── The art picker (development builds only) ─────────────────────────── */

/** The watcher's art concepts (helper frost-chain-art); the owner picks one in game. */
export const WATCHER_LOOKS = ["A", "B", "C", "D"] as const;
export type WatcherLook = (typeof WATCHER_LOOKS)[number];

/**
 * Each concept's picture once its art is in the game; null draws the
 * placeholder (`FrostWatcher.ts`). Set the chosen one as {@link SHIPPED_LOOK}.
 */
export const WATCHER_ART: Readonly<Record<WatcherLook, string | null>> = { A: null, B: null, C: null, D: null };

/** The look players see. */
export const SHIPPED_LOOK: WatcherLook = "A";

const devParam = (name: string, dev: boolean): string | null => {
  if (!dev) return null;
  try {
    return new URLSearchParams(window.location.search).get(name);
  } catch {
    return null;
  }
};

/** The look on show: `?frostwatch=A..D` in a development build, else {@link SHIPPED_LOOK}. */
export const watcherLook = (dev: boolean = import.meta.env.DEV): WatcherLook => {
  const asked = devParam("frostwatch", dev)?.toUpperCase();
  return (WATCHER_LOOKS as readonly string[]).includes(asked ?? "") ? (asked as WatcherLook) : SHIPPED_LOOK;
};

/** `?frostwatchin=<seconds>` in a development build: the watcher comes that soon, for checks and clips. */
export const watcherDelayOverride = (dev: boolean = import.meta.env.DEV): number | null => {
  const raw = devParam("frostwatchin", dev);
  const seconds = raw === null ? NaN : Number(raw);
  return Number.isFinite(seconds) && seconds >= 0 ? Math.round(seconds * 1000) : null;
};
