/**
 * The mouse signal (owner's bot-check grilling, 12 Dec 2026, decisions 2
 * and 8): on a PC a person moves the mouse to a button before pressing it,
 * and a script that "clicks" at a spot often does not. The game notes, for
 * the last press, whether the mouse moved in the moment before it, and the
 * next requests ride it to the server as `?pi=` (`http.ts`), where a real
 * action counts it (`server/src/middleware/playerWatch.ts`). No request of
 * its own, no timer: two passive listeners and a few numbers.
 *
 * - `m1`: a mouse press with movement just before it (at least
 *   {@link MIN_MOVES} moves over {@link MIN_DISTANCE_PX} px and
 *   {@link MIN_SPAN_MS} ms, in the {@link LOOK_BACK_MS} before the press).
 * - `m0`: a mouse press without, or a press the page made up (`isTrusted`
 *   false: a script's `element.click()` or `dispatchEvent`).
 * - `t`: a touch or pen press; never judged.
 * - `n`: no fresh press (patch 11.7, the bot ban wave): a press older than
 *   {@link PRESS_FRESH_MS}, or none at all, as for a key, a timer or a
 *   request the game makes by itself. So the game's every write carries a
 *   note, and a write that arrives with none came from something other than
 *   the game's own page (a script talking to the server, or a page from
 *   before 11.7): the server counts those quietly
 *   (`server/src/services/watch/mouseCounts.ts`).
 *
 * Players are told nothing about it.
 */

export type PressValue = "m1" | "m0" | "t";

/** The note for a write with no fresh press. */
export const NO_PRESS = "n";

/** The moves looked at before a press. */
export const LOOK_BACK_MS = 1_000;
export const MIN_MOVES = 3;
export const MIN_DISTANCE_PX = 4;
/** A script's stepped move lands in a few ms; a hand takes longer. */
export const MIN_SPAN_MS = 30;
/** A press rides on requests for this long. */
export const PRESS_FRESH_MS = 10_000;
/** Moves kept (a ring); a second of moves at most frames' rate. */
const RING = 64;

/** The query parameter (`server/src/middleware/playerWatch.ts` PRESS_PARAM). */
export const PRESS_PARAM = "pi";

export class PointerSignal {
  private readonly times = new Float64Array(RING);
  private readonly xs = new Float64Array(RING);
  private readonly ys = new Float64Array(RING);
  private next = 0;
  private filled = 0;
  private press: { value: PressValue; at: number; trusted: boolean } | null = null;

  /** One trusted mouse move. */
  move(at: number, x: number, y: number): void {
    this.times[this.next] = at;
    this.xs[this.next] = x;
    this.ys[this.next] = y;
    this.next = (this.next + 1) % RING;
    if (this.filled < RING) this.filled++;
  }

  /** Whether the moves in the {@link LOOK_BACK_MS} before `at` look like a hand on the mouse. */
  movedBefore(at: number): boolean {
    let moves = 0;
    let distance = 0;
    let first = Infinity;
    let last = -Infinity;
    let px = NaN;
    let py = NaN;
    // Oldest first, so the distance runs along the path.
    for (let k = this.filled; k >= 1; k--) {
      const i = (this.next - k + RING) % RING;
      const t = this.times[i]!;
      if (t < at - LOOK_BACK_MS || t > at) continue;
      const x = this.xs[i]!;
      const y = this.ys[i]!;
      if (!Number.isNaN(px)) distance += Math.hypot(x - px, y - py);
      px = x;
      py = y;
      moves++;
      first = Math.min(first, t);
      last = Math.max(last, t);
    }
    return moves >= MIN_MOVES && distance >= MIN_DISTANCE_PX && last - first >= MIN_SPAN_MS;
  }

  /** A press: by mouse (judged), touch or pen (not), or made up by the page. */
  pressed(at: number, pointerType: string, trusted: boolean): void {
    if (!trusted) this.madeUp(at);
    else if (pointerType === "mouse") this.press = { value: this.movedBefore(at) ? "m1" : "m0", at, trusted };
    else this.press = { value: "t", at, trusted };
  }

  /** A click: only one the page made up says anything (a real click came with its press). */
  clicked(at: number, trusted: boolean): void {
    if (!trusted) this.madeUp(at);
  }

  /**
   * A press or click the page made up counts as a still mouse press, unless a
   * real press came just before it (the game's own code passing a real press
   * on, as a button that clicks a file picker).
   */
  private madeUp(at: number): void {
    if (this.press?.trusted && at - this.press.at <= LOOK_BACK_MS) return;
    this.press = { value: "m0", at, trusted: false };
  }

  /** The last press if still fresh, for the next request. */
  value(now: number): PressValue | null {
    return this.press && now - this.press.at <= PRESS_FRESH_MS ? this.press.value : null;
  }
}

let signal: PointerSignal | null = null;

/**
 * `pi=<value>` for a write's query string: the fresh press, or
 * {@link NO_PRESS} when there is none, so the game never sends a write
 * without the note. "" only before the signal is installed: the game's entry
 * (`main.ts`) installs it before anything is sent, and the dashboard, which
 * is not the game, never does.
 */
export const pressParam = (now: number = performance.now()): string =>
  signal ? `${PRESS_PARAM}=${signal.value(now) ?? NO_PRESS}` : "";

/**
 * Starts listening (the game's entry, once). Capture phase and passive, on
 * the window, so it sees every press before anything can stop it and never
 * slows one down.
 */
export const installPointerSignal = (target: Pick<Window, "addEventListener"> = window): PointerSignal => {
  if (signal) return signal;
  const mine = new PointerSignal();
  signal = mine;
  const options = { capture: true, passive: true } as const;
  target.addEventListener(
    "pointermove",
    (event: PointerEvent) => {
      if (event.isTrusted && event.pointerType === "mouse") mine.move(event.timeStamp, event.clientX, event.clientY);
    },
    options,
  );
  target.addEventListener("pointerdown", (event: PointerEvent) => mine.pressed(event.timeStamp, event.pointerType, event.isTrusted), options);
  target.addEventListener("click", (event: MouseEvent) => mine.clicked(event.timeStamp, event.isTrusted), options);
  return mine;
};

/** Forgets the installed signal (tests). */
export const resetPointerSignal = (): void => {
  signal = null;
};
