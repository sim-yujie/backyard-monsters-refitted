import type { BaseLoadResponse, FrostChainLoadState } from "@/api/types";
import { artUrl } from "../../artUrl";

/**
 * Frostmaw's Christmas chain on the player's main yard (owner's grilling,
 * 8 Dec 2026; server `services/raids/frostChain.ts`). The server plays each
 * step on the yard's load and says so in the load's `frostchain`; this side
 * only draws what it said:
 *
 * - Steps 1 and 2: a heavy snowstorm for this visit, over whatever weather
 *   the player picked (`YardRenderer.setFrostStorm`), until they leave the
 *   yard.
 * - Step 2: the Frostmaw watcher outside the yard's north-east border,
 *   {@link WATCHER_DELAY_SECONDS} s into the visit (owner, 10 Dec 2026: the
 *   storm and the yard on screen first, but soon, before a player reloads or
 *   opens the map), standing {@link WATCHER_STAND_SECONDS} s, then walking
 *   off. A player gone from the yard before it appeared gets it again, with
 *   the storm, on their next visit until it has ({@link watcherComes}); once
 *   it has faded in it is seen ({@link markWatcherSeen}), left before it
 *   walks off or not. Never after step 3 is due.
 * - Its footprints at that spot on every visit until step 3, leading away
 *   from the yard: they never cross the plot.
 *
 * Steps 3-5 are frost raids, warned and fought by the wild raid's own screens
 * (`frostRaid.ts`): nothing here.
 *
 * Pure but for {@link watcherDelayOverride}'s read of the page's address in
 * a development build, the seen mark's read and write of this browser's
 * storage ({@link watcherSeen}, {@link markWatcherSeen}), and the one flag
 * {@link watcherOut}.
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

/* ── The watcher's timing (owner, 8 and 10 Dec 2026) ─────────────────── */

/**
 * When the watcher comes, seconds into the visit (owner, 10 Dec 2026; was a
 * random 1-5 minutes, which players left or reloaded before): after the
 * storm's sweep (`frostSnow.ts` `SWEEP_SECONDS`, 2 s) and the yard drawn.
 */
export const WATCHER_DELAY_SECONDS = 5;
/**
 * Due, but the yard not ready for it (the page hidden, a window or the Build
 * menu over the yard, the yard not drawn yet): it looks again this often, ms.
 */
export const WATCHER_RETRY_MS = 500;
/** How long it fades in out of the storm (smoothstepped, neon r1). */
export const WATCHER_FADE_IN_SECONDS = 3;
/** How long it stands and watches (owner: "~30 s"). */
export const WATCHER_STAND_SECONDS = 30;
/** How long it turns, then walks off and fades into the storm. */
export const WATCHER_WALK_SECONDS = 4.6;
/** Its turn away before the walk (the art json's `turn` frame, or its walk's first frame held still). */
export const WATCHER_TURN_SECONDS = 0.35;
/** The last of the walk, it fades out (frost-chain-art: "fade out last 1.3 s"). */
export const WATCHER_FADE_OUT_SECONDS = 1.3;
/** How fast it walks, world px a second (the art: ~16 px a stride, ~3 strides a second). */
export const WATCHER_WALK_SPEED = 48;
/** The idle loop's and the walk loop's frames a second (the art: idle ~5 fps; walk ~3 strides/s). */
export const WATCHER_IDLE_FPS = 5;
export const WATCHER_WALK_FPS = 9;

/** The watcher's delay for this visit, ms. */
export const watcherDelayMs = (): number => WATCHER_DELAY_SECONDS * 1000;

/* ── Until it has been seen (owner, 10 Dec 2026) ──────────────────────── */

/**
 * The step-2 play the watcher belongs to, as a key: the time the run's next
 * step may come, which only that play of step 2 gives (a new run, or step 2
 * played again, gives another). Null when step 2 is not the last step done.
 */
export const watcherKey = (state: FrostChainLoadState | null): string | null =>
  state?.step === 2 && state.nextAt !== null ? String(state.nextAt) : null;

/**
 * Whether the watcher comes on this yard visit: step 2 played on this load,
 * or on an earlier one where the player left before it appeared, until step
 * 3 is due (`now`, unix seconds, before `nextAt`: the chain is never held
 * for it). Never once `seen` ({@link watcherSeen}).
 */
export const watcherComes = (state: FrostChainLoadState | null, seen: boolean, now: number): boolean => {
  if (state?.step !== 2 || seen) return false;
  if (state.played === 2) return true;
  return state.footprints && state.nextAt !== null && now < state.nextAt;
};

/**
 * Where this browser keeps that the watcher of a player's main yard (`baseid`)
 * has been seen: its {@link watcherKey}. Kept here, not on the server (the
 * brief allows either): a "seen" lost to another browser only shows it once
 * more, and the chain's server rules stay as they are.
 */
export const watcherSeenKey = (baseid: string | number): string => `bymr.frostWatcherSeen.${baseid}`;

const storage = (): Storage | null => {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
};

/** Whether this browser has seen the watcher of this step-2 play on the yard `baseid`. */
export const watcherSeen = (
  state: FrostChainLoadState | null,
  baseid: string | number,
  store: Storage | null = storage(),
): boolean => {
  const key = watcherKey(state);
  if (key === null) return false;
  try {
    return store?.getItem(watcherSeenKey(baseid)) === key;
  } catch {
    return false;
  }
};

/** Keeps that the watcher of this step-2 play has been seen (it faded in) on the yard `baseid`. */
export const markWatcherSeen = (
  state: FrostChainLoadState | null,
  baseid: string | number,
  store: Storage | null = storage(),
): void => {
  const key = watcherKey(state);
  if (key === null) return;
  try {
    store?.setItem(watcherSeenKey(baseid), key);
  } catch {
    // Private mode or full storage: it may come once more.
  }
};

let out = false;

/**
 * Whether the watcher is out on the yard now, from its fade-in until it has
 * walked off: the yard's own pop-ups (the daily login, announcements) wait
 * for it (`plugins/announcements.ts` `screenBusy`), as it waits for them.
 */
export const watcherOut = (): boolean => out;

/** Says the watcher came out ({@link watcherOut}) or has gone. */
export const setWatcherOut = (on: boolean): void => {
  out = on;
};

/** Forgets the seen mark of the yard `baseid` (development: to see it again). */
export const forgetWatcherSeen = (baseid: string | number, store: Storage | null = storage()): void => {
  try {
    store?.removeItem(watcherSeenKey(baseid));
  } catch {
    // Nothing kept.
  }
};

/** Where the watcher is, `t` seconds after it began to appear. */
export type WatcherPhase =
  | { readonly kind: "fadeIn"; readonly p: number }
  | { readonly kind: "stand"; readonly p: number }
  | { readonly kind: "walk"; readonly p: number }
  | { readonly kind: "gone" };

/**
 * How long its walk lasts for a trail `length` world px long: the turn, then
 * the trail at the art's pace and a stride past it (neon r2: never beyond its
 * prints), the fade-out ending as it does.
 */
export const walkSecondsFor = (length: number): number =>
  WATCHER_TURN_SECONDS + Math.max(WATCHER_FADE_OUT_SECONDS, (length + 16) / WATCHER_WALK_SPEED);

/** The watcher's phase at `t` seconds, each `p` 0-1 through its phase; `walk` its walk's seconds. */
export const watcherPhase = (t: number, walk: number = WATCHER_WALK_SECONDS): WatcherPhase => {
  if (t < WATCHER_FADE_IN_SECONDS) return { kind: "fadeIn", p: Math.max(0, t / WATCHER_FADE_IN_SECONDS) };
  const standing = t - WATCHER_FADE_IN_SECONDS;
  if (standing < WATCHER_STAND_SECONDS) return { kind: "stand", p: standing / WATCHER_STAND_SECONDS };
  const walking = standing - WATCHER_STAND_SECONDS;
  if (walking < walk) return { kind: "walk", p: walking / walk };
  return { kind: "gone" };
};

/** smoothstep, 0 to 1. */
export const smooth = (t: number): number => {
  const x = Math.max(0, Math.min(1, t));
  return x * x * (3 - 2 * x);
};

/** Its opacity at `t` seconds: eased in, full while it stands and walks, eased out over the walk's last 1.3 s. */
export const watcherAlpha = (t: number, walk: number = WATCHER_WALK_SECONDS): number => {
  const phase = watcherPhase(t, walk);
  if (phase.kind === "fadeIn") return smooth(phase.p);
  if (phase.kind === "stand") return 1;
  if (phase.kind === "gone") return 0;
  const left = (1 - phase.p) * walk;
  return smooth(left / WATCHER_FADE_OUT_SECONDS);
};

/**
 * The art frame (1-based) at `t` seconds: the idle loop while it fades in and
 * stands, the turn, then the walk loop. `idle`, `walk` and `turn` are the
 * art's own orders (its json): the turn frame is held through the turn and
 * left out of the walk loop; art with no turn frame holds its walk's first
 * frame through the turn and loops its whole walk. No frame number is
 * assumed here: a look may drop a frame that faces the wrong way (Modern A
 * walks 6-8 only, owner 8 Dec 2026).
 */
export const watcherFrame = (
  t: number,
  idle: readonly number[],
  walk: readonly number[],
  seconds: number = WATCHER_WALK_SECONDS,
  turn: number | null = null,
): number => {
  const phase = watcherPhase(t, seconds);
  const loop = walk.filter((frame) => frame !== turn);
  const steps = loop.length > 0 ? loop : walk;
  const first = idle[0] ?? steps[0] ?? 1;
  if (phase.kind !== "walk") return idle.length > 0 ? idle[Math.floor(t * WATCHER_IDLE_FPS) % idle.length]! : first;
  const walking = phase.p * seconds;
  if (walking < WATCHER_TURN_SECONDS) return turn ?? steps[0] ?? first;
  return steps.length > 0 ? steps[Math.floor((walking - WATCHER_TURN_SECONDS) * WATCHER_WALK_FPS) % steps.length]! : first;
};

/** World px it has walked at `t` seconds (none before it turns). */
export const watcherWalked = (t: number, walk: number = WATCHER_WALK_SECONDS): number => {
  const phase = watcherPhase(t, walk);
  if (phase.kind === "gone") return WATCHER_WALK_SPEED * (walk - WATCHER_TURN_SECONDS);
  if (phase.kind !== "walk") return 0;
  return Math.max(0, phase.p * walk - WATCHER_TURN_SECONDS) * WATCHER_WALK_SPEED;
};

/* ── Where it stands (outside the yard's north-east border) ──────────── */

/**
 * Yard units past the plot's north-east border the watcher's feet stand
 * (owner, 8 Dec 2026: "watch from outside the yard's boundary"; the art's
 * `place`: "on the snow just beyond the north-east border, looking into the
 * yard"). The border runs along the yard's x at y = -h/2, so a step of `d`
 * yard units off it is `d * 2/sqrt(5)` world px square off the line: 50 is
 * ~45 px, about the figure's half width, so the whole figure is on the snow.
 */
export const WATCHER_OUTSIDE = 50;

/**
 * How far along the north-east border it stands, from the plot's top corner
 * (0) to its right corner (1): near the north, where a player who looks up
 * sees it, with the open snow behind it for its trail.
 */
export const WATCHER_ALONG = 0.25;

/** The watcher's art's height, world px (`inGameHeight` 110, and its hood's tips). */
const WATCHER_HEIGHT = 120;

/**
 * Open ground above its head, world px: the camera stops at the world's edge,
 * so this is what keeps the figure clear of the top bar when the view is
 * pulled up to the edge (138 screen px at the default zoom, 0.6).
 */
const WATCHER_HEADROOM = 300;

/**
 * The main yard's margin while the watcher or its prints are due
 * ({@link frostWatchMargin}): the world grows on every side to hold
 * them, as it does for Moloch's cave (`inferno/cave.ts`). The trail runs up
 * and to the right of its feet, never above its head.
 */
export const FROST_WATCH_MARGIN = WATCHER_OUTSIDE + WATCHER_HEIGHT + WATCHER_HEADROOM;

/** The margin this load's main yard needs for the watcher or its prints, 0 when neither shows. */
export const frostWatchMargin = (state: FrostChainLoadState | null): number =>
  watcherDue(state) || footprintsShown(state) ? FROST_WATCH_MARGIN : 0;

/** A point in yard units (`buildingdata` X/Y space). */
export interface YardPoint {
  readonly x: number;
  readonly y: number;
}

/**
 * The watcher's spot: just outside the plot's north-east border (the
 * diamond's top is `(-w/2, -h/2)` and its right `(w/2, -h/2)`,
 * `YardGrid.yardBounds`), {@link WATCHER_ALONG} of the way from the top
 * corner, its trail leading up and to the right, away from the yard.
 */
export const watcherSpot = (yardWidth: number, yardHeight: number): YardPoint => ({
  x: -yardWidth / 2 + yardWidth * WATCHER_ALONG,
  y: -yardHeight / 2 - WATCHER_OUTSIDE,
});

/* ── The footprints' art (helper frost-chain-art) ─────────────────────── */

/** One print of a trail, in the trail picture's px (@2x): its top left and size. */
export interface TrailPrint {
  readonly file: string;
  readonly at: readonly [number, number];
  readonly size: readonly [number, number];
}

/** A trail's json: the whole trail picture's size, and its single prints (none for D). */
export interface TrailArt {
  readonly trail: readonly [number, number];
  readonly prints: readonly TrailPrint[];
}

/** A point in world px. */
export interface WorldPoint {
  readonly x: number;
  readonly y: number;
}

/**
 * Where a trail lies, in world px from the watcher's feet: the first print's
 * middle under its feet (the trail's bottom left for one with no single
 * prints), drawn at half size (@2x art). `walk` is the trail's way, a unit
 * vector from the first print to the last (up and to the right without
 * single prints); each single print with how far along the walk it is.
 */
export const trailLayout = (
  art: TrailArt,
): { readonly origin: WorldPoint; readonly walk: WorldPoint; readonly prints: readonly (TrailPrint & { readonly along: number; readonly x: number; readonly y: number })[] } => {
  const centre = (print: TrailPrint): WorldPoint => ({ x: (print.at[0] + print.size[0] / 2) / 2, y: (print.at[1] + print.size[1] / 2) / 2 });
  const first = art.prints[0];
  const start = first ? centre(first) : { x: art.trail[0] / 8, y: (art.trail[1] * 3) / 8 };
  const last = art.prints.at(-1);
  const end = last && art.prints.length > 1 ? centre(last) : { x: art.trail[0] / 2, y: 0 };
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const length = Math.hypot(dx, dy) || 1;
  const walk = { x: dx / length, y: dy / length };
  return {
    origin: { x: -start.x, y: -start.y },
    walk,
    prints: art.prints.map((print) => {
      const c = centre(print);
      return { ...print, along: (c.x - start.x) * walk.x + (c.y - start.y) * walk.y, x: print.at[0] / 2 - start.x, y: print.at[1] / 2 - start.y };
    }),
  };
};

/* ── The art (owner's picks, 8 Dec 2026: desk cards frost-watcher, frost-prints) ── */

/** The watcher: A, the Shaman Silhouette. */
export const WATCHER_LOOK = "A";
/** The footprints: B, claws and staff holes. */
export const PRINT_LOOK = "B";

/** The art's folder, on the art host (`artUrl`). */
const ART = artUrl("/assets/frostmaw");

/** The watcher's files: its json, its frame strip and its shadow strip's folder, in the Classic or Modern look. */
export const watcherFiles = (classic: boolean): { json: string; strip: string; shadowDir: string } => {
  const name = `watcher-${WATCHER_LOOK}.${classic ? "classic" : "modern"}`;
  return {
    json: `${ART}/watcher/${WATCHER_LOOK}/${name}.json`,
    strip: `${ART}/watcher/${WATCHER_LOOK}/${name}-strip@2x.png`,
    shadowDir: `${ART}/watcher/${WATCHER_LOOK}/`,
  };
};

/** The footprints' files: their json, the whole trail, and the folder of the single prints. */
export const printFiles = (classic: boolean): { json: string; trail: string; dir: string } => {
  const skin = classic ? "classic" : "modern";
  return {
    json: `${ART}/prints/${skin}/prints-${PRINT_LOOK}.${skin}.json`,
    trail: `${ART}/prints/${skin}/prints-${PRINT_LOOK}.${skin}-trail@2x.png`,
    dir: `${ART}/prints/${skin}/`,
  };
};

const devParam = (name: string, dev: boolean): string | null => {
  if (!dev) return null;
  try {
    return new URLSearchParams(window.location.search).get(name);
  } catch {
    return null;
  }
};

/** `?frostwatchin=<seconds>` in a development build: the watcher comes that soon, for checks and clips. */
export const watcherDelayOverride = (dev: boolean = import.meta.env.DEV): number | null => {
  const raw = devParam("frostwatchin", dev);
  const seconds = raw === null ? NaN : Number(raw);
  return Number.isFinite(seconds) && seconds >= 0 ? Math.round(seconds * 1000) : null;
};
