import type { BaseLoadResponse, FrostChainLoadState } from "@/api/types";
import { artUrl } from "../../artUrl";

/**
 * Frostmaw's Christmas chain on the player's main yard (owner's grilling,
 * 8 Dec 2026; server `services/raids/frostChain.ts`). The server plays each
 * step on the yard's load and says so in the load's `frostchain`; this side
 * only draws what it said. Steps 1 and 2 are short scenes (owner, 10 Dec
 * 2026, desk frostmaw-scenes-r2):
 *
 * - Scene 1 (step 1): a heavy snowstorm for this visit, over whatever weather
 *   the player picked (`YardRenderer.setFrostStorm`), and the Frostmaw shaman
 *   (the dark watcher) outside the yard's north-east border.
 * - Scene 2 (step 2): the storm, the shaman, and Krampus beside it as a dark
 *   silhouette with glowing eyes ({@link KRAMPUS_LEVEL}; step 5 reveals him).
 * - The watchers come {@link WATCHER_DELAY_SECONDS} s into the visit, fade in
 *   over {@link WATCHER_FADE_IN_SECONDS} s, stand {@link WATCHER_STAND_SECONDS}
 *   s, then turn and walk off over {@link WATCHER_WALK_SECONDS} s, leaving
 *   their footprints, which lie there on every visit until step 3, leading
 *   away from the yard: they never cross the plot.
 * - While a scene plays the yard is locked ({@link sceneLocked}): a "Weather
 *   anomaly" banner, the yard's buttons greyed and refusing, taps on the yard
 *   doing nothing, and its pop-ups waiting; the camera still pans and zooms.
 * - A player gone from the yard before the watchers appeared gets the scene
 *   again, with the storm, on their next visit until it has
 *   ({@link watcherComes}); once they have faded in it is seen, left before
 *   they walk off or not: kept for the account by the server (patch 11.1,
 *   the load's `seen`), so it never plays twice on any device, and in this
 *   browser as well ({@link markWatcherSeen}) in case the word is lost
 *   ({@link sceneSeenNow}, {@link seenToTell}). Never after the next step is
 *   due: the server's chain is never held for it.
 *
 * Steps 3-5 are frost raids, warned and fought by the wild raid's own screens
 * (`frostRaid.ts`): nothing here.
 *
 * Pure but for {@link watcherDelayOverride}'s read of the page's address in
 * a development build, the seen mark's read and write of this browser's
 * storage ({@link watcherSeen}, {@link markWatcherSeen}), and the one flag
 * {@link sceneLocked}.
 */

/** The chain's word on this load, or null outside a Frostmaw run. */
export const frostChainOf = (save: Pick<BaseLoadResponse, "frostchain">): FrostChainLoadState | null =>
  save.frostchain ?? null;

/** Whether this load's yard gets the storm: step 1 or 2 played on it. */
export const stormDue = (state: FrostChainLoadState | null): boolean => state?.played === 1 || state?.played === 2;

/** A scene of the chain: 1 the shaman alone, 2 the shaman and Krampus. */
export type FrostScene = 1 | 2;

/** The scene of the last step done (1 or 2), null before step 1 and from step 3 on. */
export const sceneOf = (state: FrostChainLoadState | null): FrostScene | null =>
  state?.step === 1 || state?.step === 2 ? state.step : null;

/** Whether this load's yard plays a scene: step 1 or 2 played on it (the storm's step). */
export const watcherDue = (state: FrostChainLoadState | null): boolean => stormDue(state);

/** Whether Krampus stands with the shaman in a scene: scene 2 only. */
export const krampusIn = (scene: FrostScene | null): boolean => scene === 2;

/**
 * Whether the footprints lie on the yard as it opens: scene 1 or 2 played on
 * an earlier visit, the next step not yet come (the shaman's after scene 1,
 * the shaman's and Krampus's after scene 2).
 */
export const footprintsShown = (state: FrostChainLoadState | null): boolean =>
  sceneOf(state) !== null && state!.played !== state!.step;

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
/** How long they stand and watch (owner, 10 Dec 2026: "about 15 s"; was 30). */
export const WATCHER_STAND_SECONDS = 15;
/** How long they turn, then walk off and fade into the storm (owner: "~5 s"). */
export const WATCHER_WALK_SECONDS = 5;
/** Its turn away before the walk (the art json's `turn` frame, or its walk's first frame held still). */
export const WATCHER_TURN_SECONDS = 0.35;
/** The last of the walk, it fades out (frost-chain-art: "fade out last 1.3 s"). */
export const WATCHER_FADE_OUT_SECONDS = 1.3;
/** How fast it walks at the art's own pace, world px a second (the art: ~16 px a stride, ~3 strides a second). */
export const WATCHER_WALK_SPEED = 48;
/** The idle loop's and the walk loop's frames a second at that pace (the art: idle ~5 fps; walk ~3 strides/s). */
export const WATCHER_IDLE_FPS = 5;
export const WATCHER_WALK_FPS = 9;

/**
 * How long a scene keeps the yard locked once the watchers begin to appear:
 * their fade-in, stand and walk (the delay before them comes on top).
 */
export const SCENE_SECONDS = WATCHER_FADE_IN_SECONDS + WATCHER_STAND_SECONDS + WATCHER_WALK_SECONDS;

/** The watcher's delay for this visit, ms. */
export const watcherDelayMs = (): number => WATCHER_DELAY_SECONDS * 1000;

/**
 * The longest the watchers wait, once due, for the yard to be free while the
 * page is shown (frozen scene, 20 Dec 2026). Past it they come anyway (the
 * camera stays put if a window is open), so the scene always plays out and
 * gives the yard back. A hidden page does not count: they wait for the player.
 */
export const WATCHER_WAIT_MAX_SECONDS = 20;

/**
 * The last guard on a scene's lock (frozen scene, 20 Dec 2026): it never holds
 * the yard longer than its delay, the watchers' longest wait, Krampus's sheet,
 * the scene itself and this margin, whatever went wrong. Beta 12 shipped a
 * scene that waited for the Notice Board while the board waited for the scene,
 * and players stood in the storm with every button greyed until they left.
 */
export const LOCK_SAFETY_MARGIN_SECONDS = 10;

/* ── Until it has been seen (owner, 10 Dec 2026) ──────────────────────── */

/**
 * The scene's play the watchers belong to, as a key: the time the run's next
 * step may come, which only that play of step 1 or 2 gives (a new run, or the
 * step played again, gives another). Null when neither is the last step done.
 */
export const watcherKey = (state: FrostChainLoadState | null): string | null =>
  sceneOf(state) !== null && state!.nextAt !== null ? String(state!.nextAt) : null;

/**
 * Whether the scene plays on this yard visit: step 1 or 2 played on this
 * load, or on an earlier one where the player left before the watchers
 * appeared, until the next step is due (`now`, unix seconds, before `nextAt`:
 * the chain is never held for it). Never once `seen` ({@link watcherSeen}).
 */
export const watcherComes = (state: FrostChainLoadState | null, seen: boolean, now: number): boolean => {
  const scene = sceneOf(state);
  if (scene === null || seen) return false;
  if (state!.played === scene) return true;
  return state!.nextAt !== null && now < state!.nextAt;
};

/**
 * Where this browser keeps that the watcher of a player's main yard (`baseid`)
 * has been seen: its {@link watcherKey}. The server keeps it for the account
 * (patch 11.1, the load's `seen`); this browser's mark is the backup when the
 * word to the server is lost, and how scenes seen before the patch are told
 * to it ({@link seenToTell}).
 */
export const watcherSeenKey = (baseid: string | number): string => `bymr.frostWatcherSeen.${baseid}`;

const storage = (): Storage | null => {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
};

/** Whether this browser has seen the watchers of this scene's play on the yard `baseid`. */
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

/** Keeps that the watchers of this scene's play have been seen (they faded in) on the yard `baseid`. */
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

/**
 * Whether the scene of this load counts as seen (patch 11.1): the server says
 * so (seen on any device), or this browser kept that it was here.
 */
export const sceneSeenNow = (
  state: FrostChainLoadState | null,
  baseid: string | number,
  store: Storage | null = storage(),
): boolean => state?.seen === true || watcherSeen(state, baseid, store);

/**
 * Whether the server is to be told on this load that the scene was seen: this
 * browser saw it (before patch 11.1, or the word then was lost) but the
 * server says not yet. Not for an older server that sends no `seen`.
 */
export const seenToTell = (
  state: FrostChainLoadState | null,
  baseid: string | number,
  store: Storage | null = storage(),
): boolean => state?.seen === false && watcherSeen(state, baseid, store);

let locked = false;

/**
 * Whether a scene has the yard now, from its storm on this visit until the
 * watchers have walked off: the yard's buttons refuse, taps on the yard do
 * nothing, and its own pop-ups (the daily login, announcements) wait
 * (`plugins/announcements.ts` `screenBusy`).
 */
export const sceneLocked = (): boolean => locked;

/** Says a scene took the yard ({@link sceneLocked}) or has let it go. */
export const setSceneLocked = (on: boolean): void => {
  locked = on;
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
 * How fast a watcher walks a trail `length` world px long: its trail and a
 * stride past it (neon r2: never beyond its prints) in the walk's time after
 * the turn, so every watcher of a scene is gone together.
 */
export const walkSpeedFor = (length: number): number =>
  (Math.max(0, length) + 16) / (WATCHER_WALK_SECONDS - WATCHER_TURN_SECONDS);

/**
 * How many times a trail picture is laid end to end, a stride apart, so its
 * walker keeps nearest the art's own pace ({@link WATCHER_WALK_SPEED}) over
 * the walk's 5 s (1 to 3): a short trail is laid twice rather than walked at
 * a crawl.
 */
export const trailCopies = (length: number, stride: number): number => {
  let best = 1;
  for (let copies = 2; copies <= 3; copies++) {
    const speed = walkSpeedFor(copies * length + (copies - 1) * stride);
    if (Math.abs(speed - WATCHER_WALK_SPEED) < Math.abs(walkSpeedFor(best * length + (best - 1) * stride) - WATCHER_WALK_SPEED)) best = copies;
  }
  return best;
};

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
 * art's own orders (its json), the walk's strides kept to its `speed`
 * ({@link walkFps}): the turn frame is held through the turn and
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
  speed: number = WATCHER_WALK_SPEED,
): number => {
  const phase = watcherPhase(t, seconds);
  const loop = walk.filter((frame) => frame !== turn);
  const steps = loop.length > 0 ? loop : walk;
  const first = idle[0] ?? steps[0] ?? 1;
  if (phase.kind !== "walk") return idle.length > 0 ? idle[Math.floor(t * WATCHER_IDLE_FPS) % idle.length]! : first;
  const walking = phase.p * seconds;
  if (walking < WATCHER_TURN_SECONDS) return turn ?? steps[0] ?? first;
  return steps.length > 0 ? steps[Math.floor((walking - WATCHER_TURN_SECONDS) * walkFps(speed)) % steps.length]! : first;
};

/** The walk loop's frames a second at `speed` world px a second: the art's stride, never sliding. */
export const walkFps = (speed: number): number => (WATCHER_WALK_FPS * speed) / WATCHER_WALK_SPEED;

/** World px it has walked at `t` seconds at `speed` (none before it turns). */
export const watcherWalked = (t: number, speed: number = WATCHER_WALK_SPEED, walk: number = WATCHER_WALK_SECONDS): number => {
  const phase = watcherPhase(t, walk);
  if (phase.kind === "gone") return speed * (walk - WATCHER_TURN_SECONDS);
  if (phase.kind !== "walk") return 0;
  return Math.max(0, phase.p * walk - WATCHER_TURN_SECONDS) * speed;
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
  /**
   * The walk's centre line, trail px (@2x), where its first and last prints
   * are not on it: Krampus's two-legged trail (left and right hooves either
   * side of it, `cut_krampus_prints.py`). Without it the walk runs from the
   * first print's middle to the last's.
   */
  readonly walk?: { readonly from: readonly [number, number]; readonly to: readonly [number, number] };
}

/** A point in world px. */
export interface WorldPoint {
  readonly x: number;
  readonly y: number;
}

/**
 * Where a trail lies, in world px from the watcher's feet: the first print's
 * middle under its feet (the trail's bottom left for one with no single
 * prints; the start of its centre line for one that has it, `TrailArt.walk`),
 * drawn at half size (@2x art). `walk` is the trail's way, a unit vector from
 * the first print to the last (up and to the right without single prints;
 * along its centre line for one that has it); each single print with how far
 * along the walk it is.
 */
export const trailLayout = (
  art: TrailArt,
): { readonly origin: WorldPoint; readonly walk: WorldPoint; readonly prints: readonly (TrailPrint & { readonly along: number; readonly x: number; readonly y: number })[] } => {
  const centre = (print: TrailPrint): WorldPoint => ({ x: (print.at[0] + print.size[0] / 2) / 2, y: (print.at[1] + print.size[1] / 2) / 2 });
  const half = (at: readonly [number, number]): WorldPoint => ({ x: at[0] / 2, y: at[1] / 2 });
  const first = art.prints[0];
  const start = art.walk ? half(art.walk.from) : first ? centre(first) : { x: art.trail[0] / 8, y: (art.trail[1] * 3) / 8 };
  const last = art.prints.at(-1);
  const end = art.walk ? half(art.walk.to) : last && art.prints.length > 1 ? centre(last) : { x: art.trail[0] / 2, y: 0 };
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

/** A trail picture laid on the snow, `copies` times end to end ({@link layTrail}). */
export interface LaidTrail {
  /** Each whole-trail picture's top left from the walker's feet, world px. */
  readonly origins: readonly WorldPoint[];
  /** Every single print of every copy: its art's index, its top left from the feet, and how far along the walk. */
  readonly prints: readonly { readonly index: number; readonly x: number; readonly y: number; readonly along: number }[];
  /** World px from the first print to the last. */
  readonly length: number;
}

/**
 * A trail laid `copies` times along its walk, each copy a stride (the
 * trail's own mean step) past the last: a longer trail from the same art,
 * for a walk of {@link WATCHER_WALK_SECONDS} at the art's pace
 * ({@link trailCopies}). A trail with no single prints counts half its
 * picture's width as its length.
 */
export const layTrail = (layout: ReturnType<typeof trailLayout>, copies: number, width = 0): LaidTrail => {
  const one = trailLength(layout, width);
  const stride = trailStride(layout);
  const count = Math.max(1, Math.floor(copies));
  const origins: WorldPoint[] = [];
  const prints: { index: number; x: number; y: number; along: number }[] = [];
  for (let k = 0; k < count; k++) {
    const shift = k * (one + stride);
    const dx = layout.walk.x * shift;
    const dy = layout.walk.y * shift;
    origins.push({ x: layout.origin.x + dx, y: layout.origin.y + dy });
    layout.prints.forEach((print, index) => prints.push({ index, x: print.x + dx, y: print.y + dy, along: print.along + shift }));
  }
  return { origins, prints, length: count * one + (count - 1) * stride };
};

/**
 * The stride of a trail's art, world px: its mean step between its feet (16
 * for one with no single prints). The staff's holes (B) are single prints
 * too, but small: only prints at least half the largest's size are steps.
 */
export const trailStride = (layout: ReturnType<typeof trailLayout>): number => {
  const area = (print: TrailPrint): number => print.size[0] * print.size[1];
  const largest = Math.max(0, ...layout.prints.map(area));
  const steps = layout.prints.filter((print) => area(print) >= largest / 2).length;
  return steps > 1 ? trailLength(layout) / (steps - 1) : 16;
};

/** The length of one copy of a trail's art, world px (see {@link layTrail}). */
export const trailLength = (layout: ReturnType<typeof trailLayout>, width = 0): number =>
  layout.prints.length > 1 ? Math.max(...layout.prints.map((print) => print.along)) : width / 4;

/* ── Krampus in scene 2 (owner, 10 Dec 2026: a dark silhouette beside the shaman) ── */

/** His level: the Krampus step 5 brings (`frostRaid.ts`), level 6. */
export const KRAMPUS_LEVEL = 6;
/** He stands this much larger than his battle sheet, looming over the shaman. */
export const KRAMPUS_SCALE = 1.2;
/**
 * Yard units along the border from the shaman to Krampus, towards the plot's
 * right corner: beside it, to its right as the player sees them, his head
 * clear of its feet.
 */
export const KRAMPUS_BESIDE = 100;
/** Yard units past the border his feet stand: further than the shaman, his head (he faces the yard) on the snow too. */
export const KRAMPUS_OUTSIDE = 72;

/** Krampus's spot in scene 2, beside the shaman's ({@link watcherSpot}), his trail leading the same way. */
export const krampusSpot = (yardWidth: number, yardHeight: number): YardPoint => ({
  x: watcherSpot(yardWidth, yardHeight).x + KRAMPUS_BESIDE,
  y: -yardHeight / 2 - KRAMPUS_OUTSIDE,
});

/** The heading he faces the yard on, screen radians (`atan2` of y down): into the plot, down and to the left. */
export const KRAMPUS_FACING = Math.atan2(0.5, -1);
/** The heading he turns through on his way round, away from the player. */
export const KRAMPUS_TURNING = -Math.PI / 2;

/**
 * His eyes, world px from his feet at {@link KRAMPUS_SCALE} 1, facing the
 * yard on his stand frame: one pair per look (the battle sheets' own eyes,
 * measured off `krampus_6.png` and its 3D copy, `krampus_6-neon@2x.png`).
 */
export const KRAMPUS_EYES: Readonly<Record<"classic" | "modern", readonly (readonly [number, number])[]>> = {
  classic: [
    [-11, -52.5],
    [-19, -53.5],
  ],
  modern: [
    [-28, -36.5],
    [-34.5, -38],
  ],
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

/** Krampus's hoof prints (scene 2), cut from the frost-chain-art Codex sheet's cloven hooves, staff holes left out. */
export const KRAMPUS_PRINT_LOOK = "K";

/** Krampus's footprints' files, as {@link printFiles}. */
export const krampusPrintFiles = (classic: boolean): { json: string; trail: string; dir: string } => {
  const skin = classic ? "classic" : "modern";
  return {
    json: `${ART}/prints/${skin}/prints-${KRAMPUS_PRINT_LOOK}.${skin}.json`,
    trail: `${ART}/prints/${skin}/prints-${KRAMPUS_PRINT_LOOK}.${skin}-trail@2x.png`,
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
