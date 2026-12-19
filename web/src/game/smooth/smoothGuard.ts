import { FrameWatch, type FrameVerdict } from "./frameWatch";
import { readSmoothMarks, settingOf, smoothKept, takeSmoothStep, type SmoothStep } from "./smoothMarks";

/**
 * The smoothness guard (patch 11.6, owner's fix A, desk card lag1, 13 Dec 2026): the game watches
 * its own frame rate, and on a device that stays under ~20 fps for 10 s while the player uses the
 * screen it steps the graphics down one level and says so in a small note. Since beta 11 weak phones
 * lagged: Map Room 2 freed from the stall rescue's Low hold drew the full painted map (4-5 s from a
 * finger move to the screen), and the yard's new weather made a Snowstorm stutter on every Quality.
 *
 * Each screen has its own steps, taken one at a time, top first, and stops at its lowest:
 * - the yard: weather Clear, then Low (`smoothMarks.ts` `weather`, `low`);
 * - Map Room 2: the map held at Low (`mapLow`), and no further. Until patch 12.1 a slow map went on to
 *   its plain tiles (`mapPlain`), which look like Classic's map: a live player on Modern took that
 *   for the Classic look switched on. A Modern player always keeps the Modern map now.
 * A step that would change nothing here (the weather is Clear already, the map is at Low already)
 * is passed over, as is a setting the player set back themselves this week.
 *
 * When it counts, how slow is slow and the waits are `frameWatch.ts`'s. What is kept, for how long
 * and how the player's own pick wins are `smoothMarks.ts`'s.
 */

export type SmoothScene = "yard" | "map";

/** The note, shown once per step (desk card lag1). */
export const SMOOTH_NOTE = "Graphics lowered to keep the game smooth. Change it in Settings.";
/** How long the note stays (ms); it never blocks play and has its own close button. */
export const SMOOTH_NOTE_MS = 10_000;

/** The steps of each screen, top first. */
export const SMOOTH_LADDERS: Readonly<Record<SmoothScene, readonly SmoothStep[]>> = {
  yard: ["weather", "low"],
  map: ["mapLow"],
};

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;

/**
 * The next step down for `scene`: the first of its ladder not taken yet, not undone by the player
 * this week, and that would change something now (`changes`); null at the lowest.
 */
export const nextSmoothStep = (
  scene: SmoothScene,
  changes: (step: SmoothStep) => boolean,
  store: Store | null,
  now: number = Date.now(),
): SmoothStep | null => {
  const marks = readSmoothMarks(store, now);
  for (const step of SMOOTH_LADDERS[scene]) {
    if (marks[step] !== undefined || smoothKept(settingOf(step), store, now)) continue;
    if (changes(step)) return step;
  }
  return null;
};

export interface SmoothGuardOptions {
  readonly scene: SmoothScene;
  /** Whether taking `step` would change what this screen draws now. */
  readonly changes: (step: SmoothStep) => boolean;
  /** Shows `step` at once (the mark is already kept). */
  readonly apply: (step: SmoothStep) => void;
  /** Shows the note. */
  readonly notify: (text: string) => void;
  /** Sends the one line about the step (`graphicsLog.ts`), if the game sends one. */
  readonly report?: (step: SmoothStep, verdict: FrameVerdict) => void;
  /** Whether a window or menu covers the game now. */
  readonly covered?: () => boolean;
  readonly hidden?: () => boolean;
  readonly now?: () => number;
  readonly store?: () => Store | null;
  /** Whether the guard is on at all (`?smoothguard=0` turns it off in a development build). */
  readonly enabled?: () => boolean;
}

const browserStore = (): Store | null => {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
};

const tabHidden = (): boolean => typeof document !== "undefined" && document.visibilityState === "hidden";

/** `?smoothguard=0` in a development build turns the guard off (frame-rate checks of a look). */
export const smoothGuardOn = (dev: boolean = import.meta.env.DEV): boolean => {
  if (!dev) return true;
  try {
    return new URLSearchParams(typeof location === "undefined" ? "" : location.search).get("smoothguard") !== "0";
  } catch {
    return true;
  }
};

export class SmoothGuard {
  private readonly watch = new FrameWatch();
  private readonly options: SmoothGuardOptions;
  private wasCovered = false;
  private started = false;

  constructor(options: SmoothGuardOptions) {
    this.options = options;
  }

  private now(): number {
    return this.options.now?.() ?? (typeof performance === "undefined" ? Date.now() : performance.now());
  }

  private readonly onVisibility = (): void => {
    if (tabHidden()) this.watch.pause();
    else this.watch.resume(this.now());
  };

  /** The screen opened: counting starts once its loading is over. */
  start(): void {
    this.watch.start(this.now());
    if (!this.started && typeof document !== "undefined") document.addEventListener("visibilitychange", this.onVisibility);
    this.started = true;
  }

  /** The screen closed. */
  stop(): void {
    if (this.started && typeof document !== "undefined") document.removeEventListener("visibilitychange", this.onVisibility);
    this.started = false;
  }

  /**
   * One frame. `active`: the player is panning or dragging, or the screen is plainly animating,
   * and it has finished loading. Steps down when the frames have stayed slow.
   */
  frame(active: boolean): void {
    if (!this.started || !(this.options.enabled ?? smoothGuardOn)()) return;
    const now = this.now();
    if ((this.options.hidden ?? tabHidden)()) {
      this.watch.pause();
      return;
    }
    const covered = this.options.covered?.() ?? false;
    if (covered) {
      this.wasCovered = true;
      this.watch.pause();
      return;
    }
    if (this.wasCovered) {
      this.wasCovered = false;
      this.watch.resume(now);
    }
    const verdict = this.watch.frame(now, active);
    if (verdict) this.stepDown(verdict, now);
  }

  /** Takes the next step, if there is one; true when it did. Also the dev tools' way to show it. */
  stepDown(verdict: FrameVerdict, now: number = this.now()): boolean {
    this.watch.stepped(now);
    const store = (this.options.store ?? browserStore)();
    const step = nextSmoothStep(this.options.scene, this.options.changes, store);
    // Nothing kept, nothing lowered: a device whose steps cannot be remembered would be lowered on
    // every page load, with the note every time.
    if (!step || !takeSmoothStep(step, store)) return false;
    try {
      this.options.apply(step);
    } catch (caught) {
      console.warn("The graphics could not be lowered at once; they will be from the next load.", caught);
    }
    this.options.notify(SMOOTH_NOTE);
    try {
      this.options.report?.(step, verdict);
    } catch {
      // A line not sent is nothing to the player.
    }
    return true;
  }

  /** How much slow-or-not time is counted now (ms), for checks. */
  get countedMs(): number {
    return this.watch.countedMs;
  }
}

/**
 * The numbers sent with a step: `yard weather: 8.1 fps, 97% in slow frames, over 10 s`. They go in
 * the entry's detail, never its message (`graphicsLog.ts` `ONE_ROW_KINDS`, patch 11.7), so
 * each step is one row on the dashboard.
 */
export const smoothReportWords = (scene: SmoothScene, step: SmoothStep, verdict: FrameVerdict): string =>
  `${scene} ${step}: ${verdict.fps.toFixed(1)} fps, ${Math.round(verdict.slowShare * 100)}% in slow frames, over ${Math.round(verdict.judgedMs / 1000)} s`;

/**
 * Whether a window covers the game: a popup on its scrim, or a panel taking up much of the screen
 * (the Shop, a centre window). A small side panel (the map's cell card) does not: the player can
 * still pan past it. Looked at most every {@link COVER_CHECK_MS}, as it reads the page's layout.
 */
export const COVER_CHECK_MS = 500;
const COVER_SHARE = 0.4;

export const windowCoverWatch = (root: () => HTMLElement | null | undefined, now: () => number = () => performance.now()): (() => boolean) => {
  let checkedAt = -Infinity;
  let covered = false;
  return () => {
    const at = now();
    if (at - checkedAt < COVER_CHECK_MS) return covered;
    checkedAt = at;
    covered = windowOver(root());
    return covered;
  };
};

/** Whether an element is on show: not hidden, faded out or made invisible, itself or above. */
const shown = (element: HTMLElement): boolean => {
  if (element.closest("[hidden], [aria-hidden='true']")) return false;
  const check = (element as { checkVisibility?: (options: object) => boolean }).checkVisibility;
  return typeof check === "function" ? check.call(element, { opacityProperty: true, visibilityProperty: true }) : true;
};

const windowOver = (root: HTMLElement | null | undefined): boolean => {
  if (typeof document === "undefined") return false;
  if (document.querySelector(".popup-backdrop")) return true;
  if (!root) return false;
  const screen = Math.max(1, window.innerWidth * window.innerHeight);
  for (const panel of root.querySelectorAll<HTMLElement>(".panel")) {
    // Laid out but not shown (Map Room 2's "Preparing map" card is faded out, not removed).
    if (!shown(panel)) continue;
    const box = panel.getBoundingClientRect();
    if (box.width * box.height >= screen * COVER_SHARE) return true;
  }
  return false;
};
