/**
 * Records how the player solves a picture check (owner, 14 Dec 2026, beta
 * 12): on a PC the mouse path, sampled, and on every device each press with
 * its place and time. Sent with the answer; the server keeps it with the
 * result for the dashboard's replay and scores it for a robot-like cursor
 * (`server/src/services/user/checkReplay.ts` reads it; the two must agree).
 * Players are not told and see nothing of it.
 *
 * Places are in the picture's own pixels from its top-left corner, rounded,
 * and held to a margin around it (the Done button sits under the picture);
 * times are whole milliseconds since the check was shown.
 *
 * Small by design: a sample at most every {@link SAMPLE_MS} ms while the
 * mouse moves (none while it rests), at most {@link MOVES_MAX} of them. When
 * they fill up, every second one is dropped and the step doubles, so a long
 * solve keeps its whole path at a coarser step. The place the pointer was at
 * just before each press is always kept. A typical solve is 1-4 KB as JSON.
 */

export const REPLAY_VERSION = 1;
export const SAMPLE_MS = 40;
export const MOVES_MAX = 400;
export const EVENTS_MAX = 60;
export const PLACE_MIN_X = -480;
export const PLACE_MAX_X = 960;
export const PLACE_MIN_Y = -300;
export const PLACE_MAX_Y = 600;
const TIME_MAX = 3_600_000;

/** What a press did (the server's `PressCode`). */
export const PressCode = { mark: 1, unmark: 2, undo: 3, done: 4, other: 5 } as const;
export type PressCodeValue = (typeof PressCode)[keyof typeof PressCode];

export type ReplayInput = "m" | "t" | "p" | "x" | "";

/** The recording as sent. */
export interface CheckReplay {
  readonly v: 1;
  readonly in: ReplayInput;
  readonly si: number;
  /** `[dt, x, y, ...]`, `dt` from the sample before. */
  readonly m: number[];
  /** `[t, code, x, y, ...]`. */
  readonly e: number[];
  /** Presses made by the page's own script (`isTrusted` false). */
  readonly ut: number;
  readonly done?: [number, number, number, number];
  readonly undo?: [number, number, number, number];
  /** The picture's shown width, CSS pixels. */
  readonly sc?: number;
}

const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, Math.round(value)));

const inputOf = (pointerType: string): ReplayInput =>
  pointerType === "mouse" ? "m" : pointerType === "touch" ? "t" : pointerType === "pen" ? "p" : "";

/** One check's recording. Feed it the pointer's places and presses, in picture pixels, then {@link finish}. */
export class CheckRecorder {
  private readonly start: number;
  private si = SAMPLE_MS;
  /** Kept samples, absolute times. */
  private moves: { t: number; x: number; y: number }[] = [];
  /** The newest place not kept (between samples), to keep at a press. */
  private pending: { t: number; x: number; y: number } | null = null;
  private events: number[] = [];
  private input: ReplayInput = "";
  private untrusted = 0;
  private buttons: { done?: [number, number, number, number]; undo?: [number, number, number, number] } = {};
  private shownWidth: number | undefined;

  constructor(private readonly now: () => number = () => performance.now()) {
    this.start = now();
  }

  private time(): number {
    return clamp(this.now() - this.start, 0, TIME_MAX);
  }

  /** The pointer moved (mouse or pen; a finger has no path). */
  move(x: number, y: number, pointerType: string): void {
    if (pointerType === "touch") return;
    const t = this.time();
    const place = { t, x: clamp(x, PLACE_MIN_X, PLACE_MAX_X), y: clamp(y, PLACE_MIN_Y, PLACE_MAX_Y) };
    const last = this.moves.at(-1);
    if (last && t - last.t < this.si) {
      this.pending = place;
      return;
    }
    this.keep(place);
  }

  private keep(place: { t: number; x: number; y: number }): void {
    this.pending = null;
    const last = this.moves.at(-1);
    if (last && last.x === place.x && last.y === place.y) return;
    this.moves.push(place);
    if (this.moves.length >= MOVES_MAX) {
      // Full: every second sample goes, and the step doubles.
      this.moves = this.moves.filter((_, i) => i % 2 === 0);
      this.si *= 2;
    }
  }

  /** A press: where, what it did, how (mouse, touch, pen), and whether a real device made it. */
  press(x: number, y: number, code: PressCodeValue, pointerType: string, trusted: boolean): void {
    if (this.pending) this.keep(this.pending);
    const kind = inputOf(pointerType);
    if (kind) this.input = this.input === "" || this.input === kind ? kind : "x";
    if (!trusted) this.untrusted++;
    if (this.events.length >= EVENTS_MAX * 4) return;
    this.events.push(this.time(), code, clamp(x, PLACE_MIN_X, PLACE_MAX_X), clamp(y, PLACE_MIN_Y, PLACE_MAX_Y));
  }

  /** Where the buttons and picture are, in picture pixels, for the replay to draw. */
  layout(done: DOMRect | null, undo: DOMRect | null, toPicture: (rect: DOMRect) => [number, number, number, number], shownWidth: number): void {
    this.buttons = { ...(done && { done: toPicture(done) }), ...(undo && { undo: toPicture(undo) }) };
    this.shownWidth = Math.round(shownWidth) || undefined;
  }

  /** The recording to send. */
  finish(): CheckReplay {
    if (this.pending) this.keep(this.pending);
    const m: number[] = [];
    let last = 0;
    for (const move of this.moves) {
      m.push(move.t - last, move.x, move.y);
      last = move.t;
    }
    const clampRect = (r: [number, number, number, number]): [number, number, number, number] => [
      clamp(r[0], PLACE_MIN_X, PLACE_MAX_X),
      clamp(r[1], PLACE_MIN_Y, PLACE_MAX_Y),
      clamp(r[2], 0, 2_000),
      clamp(r[3], 0, 2_000),
    ];
    return {
      v: REPLAY_VERSION,
      in: this.input,
      si: this.si,
      m,
      e: [...this.events],
      ut: Math.min(this.untrusted, EVENTS_MAX),
      ...(this.buttons.done && { done: clampRect(this.buttons.done) }),
      ...(this.buttons.undo && { undo: clampRect(this.buttons.undo) }),
      ...(this.shownWidth !== undefined && { sc: clamp(this.shownWidth, 1, 10_000) }),
    };
  }
}
