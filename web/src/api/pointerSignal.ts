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
 * The no-press log (patch 11.8, owner's desk card bot-opinions2 "log = yes"):
 * a write with `pi=n`, and every Repeat attack, also carries a few numbers
 * the server writes to its log (`server/src/services/watch/noPressLog.ts`),
 * so a no-press action can be told apart: how old the last press is, how
 * old the last key press is (the time only, never which key), and how the
 * Map Room's last card was opened ({@link noteCellOpen}). Nothing else is
 * sent and nothing is asked: a few more bytes on a request already going.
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

/**
 * The no-press log's query parameters (`server/src/services/watch/noPressLog.ts`
 * TRAIL_PARAMS), each left out when there is nothing to say.
 */
export const TRAIL_PARAMS = {
  /** ms since the last press, by the event's own clock (`event.timeStamp`). */
  pressAge: "pa",
  /** ms since the last press, by the clock when the page heard it (`performance.now()`): a skewed event clock shows as a gap to `pa`. */
  pressHeard: "ph",
  /** The last press however old: m1, m0, t, or s (one the page made up). */
  pressKind: "pk",
  /** ms since the last real key press (any key; which one is never kept). */
  keyAge: "ka",
  /** How the Map Room's last card was opened ({@link CellOpenSource}). */
  openSource: "os",
  /** The input just before that open: k (a key), p (a press) or - (neither within {@link OPEN_VIA_MS}). */
  openVia: "ov",
  /** ms since that open. */
  openAge: "oa",
} as const;

/** How the Map Room's card for a cell was opened (`MapRoom2Scene.selectCell`). */
export type CellOpenSource =
  /** A click or tap on the map, its double click, or a tap on a plaque. */
  | "click"
  /** The minimap in Find: a press on it, or arrow keys and Enter (told apart by `ov`). */
  | "minimap"
  /** A bookmark in Find. */
  | "bookmark"
  /** An outpost in Find's list. */
  | "outpost"
  /** X and Y typed in Find, then Go. */
  | "coords"
  | "home"
  /** A message's "show on map". */
  | "mail"
  /** Back on the map after an attack or a visit, on its cell. */
  | "back"
  /** The test hook (`__liveMap.select`). */
  | "test";

/** How soon before an open a key or press counts as what opened it. */
export const OPEN_VIA_MS = 1_000;

export class PointerSignal {
  private readonly times = new Float64Array(RING);
  private readonly xs = new Float64Array(RING);
  private readonly ys = new Float64Array(RING);
  private next = 0;
  private filled = 0;
  private press: { value: PressValue; at: number; heard: number; trusted: boolean } | null = null;
  /** The last real key press, by the clock when the page heard it. */
  private keyAt: number | null = null;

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

  /**
   * A press: by mouse (judged), touch or pen (not), or made up by the page.
   * `heard` is `performance.now()` when the listener ran (`at` is the event's clock).
   */
  pressed(at: number, pointerType: string, trusted: boolean, heard: number = at): void {
    if (!trusted) this.madeUp(at, heard);
    else if (pointerType === "mouse") this.press = { value: this.movedBefore(at) ? "m1" : "m0", at, heard, trusted };
    else this.press = { value: "t", at, heard, trusted };
  }

  /** A click: only one the page made up says anything (a real click came with its press). */
  clicked(at: number, trusted: boolean, heard: number = at): void {
    if (!trusted) this.madeUp(at, heard);
  }

  /** A real key press, heard at `heard` (`performance.now()`). */
  keyed(heard: number): void {
    this.keyAt = heard;
  }

  /**
   * A press or click the page made up counts as a still mouse press, unless a
   * real press came just before it (the game's own code passing a real press
   * on, as a button that clicks a file picker).
   */
  private madeUp(at: number, heard: number): void {
    if (this.press?.trusted && at - this.press.at <= LOOK_BACK_MS) return;
    this.press = { value: "m0", at, heard, trusted: false };
  }

  /** The last press if still fresh, for the next request. */
  value(now: number): PressValue | null {
    return this.press && now - this.press.at <= PRESS_FRESH_MS ? this.press.value : null;
  }

  /** What opened something just now (`now` by `performance.now()`): a key, a press, or neither. */
  via(now: number): "k" | "p" | "-" {
    const key = this.keyAt !== null && now - this.keyAt <= OPEN_VIA_MS ? this.keyAt : null;
    const press = this.press && now - this.press.heard <= OPEN_VIA_MS ? this.press.heard : null;
    if (key !== null && (press === null || key >= press)) return "k";
    return press !== null ? "p" : "-";
  }

  /** The no-press log's press and key numbers at `now` ({@link TRAIL_PARAMS}); absent ones left out. */
  trail(now: number): [string, string][] {
    const out: [string, string][] = [];
    const press = this.press;
    if (press) {
      out.push([TRAIL_PARAMS.pressAge, String(Math.round(now - press.at))]);
      out.push([TRAIL_PARAMS.pressHeard, String(Math.round(now - press.heard))]);
      out.push([TRAIL_PARAMS.pressKind, press.trusted ? press.value : "s"]);
    }
    if (this.keyAt !== null) out.push([TRAIL_PARAMS.keyAge, String(Math.round(now - this.keyAt))]);
    return out;
  }
}

let signal: PointerSignal | null = null;
/** The Map Room's last card open, by `performance.now()`. */
let opened: { source: CellOpenSource; at: number; via: "k" | "p" | "-" } | null = null;

/**
 * The Map Room opened a cell's card (`MapRoom2Scene.selectCell`): kept for
 * the no-press log ({@link TRAIL_PARAMS} `os`, `ov`, `oa`). One assignment.
 */
export const noteCellOpen = (source: CellOpenSource, now: number = performance.now()): void => {
  if (signal) opened = { source, at: now, via: signal.via(now) };
};

/**
 * `pi=<value>` for a write's query string: the fresh press, or
 * {@link NO_PRESS} when there is none, so the game never sends a write
 * without the note. "" only before the signal is installed: the game's entry
 * (`main.ts`) installs it before anything is sent, and the dashboard, which
 * is not the game, never does.
 *
 * A write with no fresh press, and any write when `full` (a Repeat attack),
 * also carries the no-press log's numbers ({@link TRAIL_PARAMS}).
 */
export const pressParam = (now: number = performance.now(), full = false): string => {
  if (!signal) return "";
  const value = signal.value(now);
  const note = `${PRESS_PARAM}=${value ?? NO_PRESS}`;
  if (value && !full) return note;
  const trail = signal.trail(now);
  if (opened) {
    trail.push([TRAIL_PARAMS.openSource, opened.source]);
    trail.push([TRAIL_PARAMS.openVia, opened.via]);
    trail.push([TRAIL_PARAMS.openAge, String(Math.round(now - opened.at))]);
  }
  return [note, ...trail.map(([key, v]) => `${key}=${encodeURIComponent(v)}`)].join("&");
};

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
  target.addEventListener(
    "pointerdown",
    (event: PointerEvent) => mine.pressed(event.timeStamp, event.pointerType, event.isTrusted, performance.now()),
    options,
  );
  target.addEventListener("click", (event: MouseEvent) => mine.clicked(event.timeStamp, event.isTrusted, performance.now()), options);
  // Only when a key was pressed, never which one (the no-press log).
  target.addEventListener(
    "keydown",
    (event: KeyboardEvent) => {
      if (event.isTrusted) mine.keyed(performance.now());
    },
    options,
  );
  return mine;
};

/** Forgets the installed signal and the last card open (tests). */
export const resetPointerSignal = (): void => {
  signal = null;
  opened = null;
};
