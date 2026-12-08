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
/** How long it fades in out of the storm (smoothstepped, neon r1). */
export const WATCHER_FADE_IN_SECONDS = 3;
/** How long it stands and watches (owner: "~30 s"). */
export const WATCHER_STAND_SECONDS = 30;
/** How long it turns, then walks off and fades into the storm. */
export const WATCHER_WALK_SECONDS = 4.6;
/** Its turn away, the art's frame 5, before the walk. */
export const WATCHER_TURN_SECONDS = 0.35;
/** The last of the walk, it fades out (frost-chain-art: "fade out last 1.3 s"). */
export const WATCHER_FADE_OUT_SECONDS = 1.3;
/** How fast it walks, world px a second (the art: ~16 px a stride, ~3 strides a second). */
export const WATCHER_WALK_SPEED = 48;
/** The idle loop's and the walk loop's frames a second (the art: idle ~5 fps; walk ~3 strides/s). */
export const WATCHER_IDLE_FPS = 5;
export const WATCHER_WALK_FPS = 9;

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

/** smoothstep, 0 to 1. */
export const smooth = (t: number): number => {
  const x = Math.max(0, Math.min(1, t));
  return x * x * (3 - 2 * x);
};

/** Its opacity at `t` seconds: eased in, full while it stands and walks, eased out over the walk's last 1.3 s. */
export const watcherAlpha = (t: number): number => {
  const phase = watcherPhase(t);
  if (phase.kind === "fadeIn") return smooth(phase.p);
  if (phase.kind === "stand") return 1;
  if (phase.kind === "gone") return 0;
  const left = (1 - phase.p) * WATCHER_WALK_SECONDS;
  return smooth(left / WATCHER_FADE_OUT_SECONDS);
};

/**
 * The art frame (1-8) at `t` seconds: the idle loop while it fades in and
 * stands, the turn, then the walk loop. `idle` and `walk` are the art's own
 * orders (its json).
 */
export const watcherFrame = (t: number, idle: readonly number[], walk: readonly number[]): number => {
  const phase = watcherPhase(t);
  if (phase.kind !== "walk") return idle[Math.floor(t * WATCHER_IDLE_FPS) % idle.length] ?? 1;
  const walking = phase.p * WATCHER_WALK_SECONDS;
  if (walking < WATCHER_TURN_SECONDS) return walk[0] ?? 5;
  const loop = walk.length > 1 ? walk.slice(1) : walk;
  return loop[Math.floor((walking - WATCHER_TURN_SECONDS) * WATCHER_WALK_FPS) % loop.length] ?? 6;
};

/** World px it has walked at `t` seconds (none before it turns). */
export const watcherWalked = (t: number): number => {
  const phase = watcherPhase(t);
  if (phase.kind === "gone") return WATCHER_WALK_SPEED * (WATCHER_WALK_SECONDS - WATCHER_TURN_SECONDS);
  if (phase.kind !== "walk") return 0;
  return Math.max(0, phase.p * WATCHER_WALK_SECONDS - WATCHER_TURN_SECONDS) * WATCHER_WALK_SPEED;
};

/* ── Where it stands (the yard's north edge) ──────────────────────────── */

/**
 * Yard units inside the plot's top corner the watcher stands, along both
 * edges: the yard's world ends only a little past the plot, so a figure
 * outside the corner would stand off the top of the world, under the top bar.
 */
export const WATCHER_INSET = 240;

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

/* ── The art pickers (development builds only; owner picks, the rest go) ── */

/** The watcher's art concepts (helper frost-chain-art, desk card frost-watcher); the owner picks one in game. */
export const WATCHER_LOOKS = ["A", "B", "C", "D"] as const;
export type WatcherLook = (typeof WATCHER_LOOKS)[number];
/** The look players see until the owner picks. */
export const SHIPPED_LOOK: WatcherLook = "A";

/** The footprints' concepts (desk card frost-prints): `?frostprints=a..d`. */
export const PRINT_LOOKS = ["A", "B", "C", "D"] as const;
export type PrintLook = (typeof PRINT_LOOKS)[number];
export const SHIPPED_PRINTS: PrintLook = "A";

/** The art's folder. */
const ART = "/assets/frostmaw";

/** A watcher look's files: its json, its frame strip and its shadow strip, in the Classic or Modern look. */
export const watcherFiles = (look: WatcherLook, classic: boolean): { json: string; strip: string; shadowDir: string } => {
  const name = `watcher-${look}.${classic ? "classic" : "modern"}`;
  return { json: `${ART}/watcher/${look}/${name}.json`, strip: `${ART}/watcher/${look}/${name}-strip@2x.png`, shadowDir: `${ART}/watcher/${look}/` };
};

/** A footprints look's files: its json, the whole trail, and the folder of its single prints. */
export const printFiles = (look: PrintLook, classic: boolean): { json: string; trail: string; dir: string } => {
  const skin = classic ? "classic" : "modern";
  return { json: `${ART}/prints/${skin}/prints-${look}.${skin}.json`, trail: `${ART}/prints/${skin}/prints-${look}.${skin}-trail@2x.png`, dir: `${ART}/prints/${skin}/` };
};

const devParam = (name: string, dev: boolean): string | null => {
  if (!dev) return null;
  try {
    return new URLSearchParams(window.location.search).get(name);
  } catch {
    return null;
  }
};

/** The watcher on show: `?frostwatch=A..D` in a development build, else {@link SHIPPED_LOOK}. */
export const watcherLook = (dev: boolean = import.meta.env.DEV): WatcherLook => {
  const asked = devParam("frostwatch", dev)?.toUpperCase();
  return (WATCHER_LOOKS as readonly string[]).includes(asked ?? "") ? (asked as WatcherLook) : SHIPPED_LOOK;
};

/** The footprints on show: `?frostprints=a..d` in a development build, else {@link SHIPPED_PRINTS}. */
export const printLook = (dev: boolean = import.meta.env.DEV): PrintLook => {
  const asked = devParam("frostprints", dev)?.toUpperCase();
  return (PRINT_LOOKS as readonly string[]).includes(asked ?? "") ? (asked as PrintLook) : SHIPPED_PRINTS;
};

/** The step-5 trophy candidates (desk card frost-trophy), by `?frosttrophy=` word, with their decoration types. */
export const TROPHIES = { chain: 237, bell: 238, shrine: 239, horns: 240 } as const;
export type TrophyPick = keyof typeof TROPHIES;

/** `?frosttrophy=horns|bell|shrine|chain` in a development build: the trophy step 5 pays this player; else null. */
export const trophyPick = (dev: boolean = import.meta.env.DEV): TrophyPick | null => {
  const asked = devParam("frosttrophy", dev)?.toLowerCase() ?? "";
  return asked in TROPHIES ? (asked as TrophyPick) : null;
};

/** `?frostwatchin=<seconds>` in a development build: the watcher comes that soon, for checks and clips. */
export const watcherDelayOverride = (dev: boolean = import.meta.env.DEV): number | null => {
  const raw = devParam("frostwatchin", dev);
  const seconds = raw === null ? NaN : Number(raw);
  return Number.isFinite(seconds) && seconds >= 0 ? Math.round(seconds * 1000) : null;
};
