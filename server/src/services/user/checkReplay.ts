/**
 * What the game records while a player solves a picture check (owner's
 * grilling, 14 Dec 2026, beta 12), sent with the answer and kept with its
 * result (`checkReplayStore.ts`) for the dashboard's replay and the
 * robot-like cursor score (`cursorScore.ts`). The client's side is
 * `web/src/game/presence/checkRecorder.ts`; the two must agree.
 *
 * Every number is a whole number. Places are in the picture's own pixels
 * (480 x 300), measured from its top-left corner, so a place off the picture
 * (the Done button under it) is below 0 or past its size; they are held to
 * {@link PLACE_MIN_X}..{@link PLACE_MAX_X} and {@link PLACE_MIN_Y}..{@link PLACE_MAX_Y}.
 * Times are milliseconds since the check was shown.
 *
 * - `v`: 1.
 * - `in`: how the player pressed: `m` mouse, `t` touch, `p` pen, `x` more than
 *   one, `""` no press seen.
 * - `si`: the gap between kept mouse samples at the end, ms (starts at
 *   {@link SAMPLE_MS}; doubled each time the samples fill up, so a long
 *   solve keeps its whole path at a coarser step).
 * - `m`: the mouse path, flat `[dt, x, y, dt, x, y, ...]`, `dt` from the sample
 *   before (the first from the check shown). Mouse and pen only: a finger has
 *   no path. At most {@link MOVES_MAX} samples. The place the pointer was at
 *   just before each press is always kept.
 * - `e`: the presses, flat `[t, code, x, y, ...]` ({@link PressCode}), at most
 *   {@link EVENTS_MAX}.
 * - `ut`: presses made by the page's own script rather than a real mouse or
 *   finger (`isTrusted` false).
 * - `done`, `undo`: the Done and Undo buttons, `[x, y, w, h]`, so the replay
 *   can draw them.
 * - `sc`: the picture's shown width in CSS pixels (its scale on screen).
 */

export const REPLAY_VERSION = 1;
/** The client's first sample step, ms. */
export const SAMPLE_MS = 40;
/** Mouse samples kept, at most. */
export const MOVES_MAX = 400;
/** Presses kept, at most. */
export const EVENTS_MAX = 60;
/** The longest replay accepted, as sent (JSON text); a longer one is dropped, the answer still counts. */
export const REPLAY_TEXT_MAX = 16_000;
export const PLACE_MIN_X = -480;
export const PLACE_MAX_X = 960;
export const PLACE_MIN_Y = -300;
export const PLACE_MAX_Y = 600;
/** The longest time kept, ms (an hour). */
export const TIME_MAX = 3_600_000;

/** What a press did. */
export const PressCode = {
  /** A tap on the picture that put a mark. */
  mark: 1,
  /** A tap on a mark that took it off. */
  unmark: 2,
  /** Undo. */
  undo: 3,
  /** Done (the answer). */
  done: 4,
  /** A press anywhere else. */
  other: 5,
} as const;
export type PressCodeValue = (typeof PressCode)[keyof typeof PressCode];

export type ReplayInput = "m" | "t" | "p" | "x" | "";

export interface CheckReplay {
  readonly v: 1;
  readonly in: ReplayInput;
  readonly si: number;
  readonly m: readonly number[];
  readonly e: readonly number[];
  readonly ut: number;
  readonly done?: readonly [number, number, number, number];
  readonly undo?: readonly [number, number, number, number];
  readonly sc?: number;
}

/** A sample of the mouse path. */
export interface Sample {
  readonly t: number;
  readonly x: number;
  readonly y: number;
}

/** A press. */
export interface Press extends Sample {
  readonly code: PressCodeValue;
}

/** Why a replay was not kept, for the log; null when it was. */
export type ReplayRefusal = "missing" | "tooBig" | "badJson" | "badShape";

const INPUTS = new Set<ReplayInput>(["m", "t", "p", "x", ""]);
const CODES = new Set<number>(Object.values(PressCode));

const int = (value: unknown, min: number, max: number): number | null =>
  typeof value === "number" && Number.isInteger(value) && value >= min && value <= max ? value : null;

const rect = (value: unknown): [number, number, number, number] | undefined => {
  if (!Array.isArray(value) || value.length !== 4) return undefined;
  const [x, y, w, h] = [
    int(value[0], PLACE_MIN_X, PLACE_MAX_X),
    int(value[1], PLACE_MIN_Y, PLACE_MAX_Y),
    int(value[2], 0, 2_000),
    int(value[3], 0, 2_000),
  ];
  return x === null || y === null || w === null || h === null ? undefined : [x, y, w, h];
};

/**
 * The replay as sent, made safe: a JSON text (a JSON body's object arrives as
 * text, `middleware/jsonBody.ts`) or the object itself, at most
 * {@link REPLAY_TEXT_MAX} characters, every field checked and every number
 * whole and in range. Anything else is refused whole: a replay is evidence,
 * so a doubtful one is not kept rather than kept in part.
 */
export const readReplay = (sent: unknown): { replay: CheckReplay | null; refused: ReplayRefusal | null } => {
  if (sent === undefined || sent === null || sent === "") return { replay: null, refused: "missing" };
  let raw = sent;
  if (typeof raw === "string") {
    if (raw.length > REPLAY_TEXT_MAX) return { replay: null, refused: "tooBig" };
    try {
      raw = JSON.parse(raw);
    } catch {
      return { replay: null, refused: "badJson" };
    }
  } else if (JSON.stringify(raw).length > REPLAY_TEXT_MAX) {
    return { replay: null, refused: "tooBig" };
  }
  const bad = { replay: null, refused: "badShape" as const };
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return bad;
  const r = raw as Record<string, unknown>;
  if (r["v"] !== REPLAY_VERSION) return bad;
  const input = r["in"];
  if (typeof input !== "string" || !INPUTS.has(input as ReplayInput)) return bad;
  const si = int(r["si"], 1, 60_000);
  const ut = int(r["ut"] ?? 0, 0, EVENTS_MAX);
  const m = r["m"];
  const e = r["e"];
  if (si === null || ut === null || !Array.isArray(m) || !Array.isArray(e)) return bad;
  if (m.length % 3 !== 0 || m.length > MOVES_MAX * 3 || e.length % 4 !== 0 || e.length > EVENTS_MAX * 4) return bad;
  for (let i = 0; i < m.length; i += 3) {
    if (int(m[i], 0, TIME_MAX) === null || int(m[i + 1], PLACE_MIN_X, PLACE_MAX_X) === null || int(m[i + 2], PLACE_MIN_Y, PLACE_MAX_Y) === null) {
      return bad;
    }
  }
  for (let i = 0; i < e.length; i += 4) {
    if (
      int(e[i], 0, TIME_MAX) === null ||
      !CODES.has(e[i + 1] as number) ||
      int(e[i + 2], PLACE_MIN_X, PLACE_MAX_X) === null ||
      int(e[i + 3], PLACE_MIN_Y, PLACE_MAX_Y) === null
    ) {
      return bad;
    }
  }
  const done = rect(r["done"]);
  const undo = rect(r["undo"]);
  const sc = int(r["sc"], 1, 10_000) ?? undefined;
  const replay: CheckReplay = {
    v: REPLAY_VERSION,
    in: input as ReplayInput,
    si,
    m: m as number[],
    e: e as number[],
    ut,
    ...(done && { done }),
    ...(undo && { undo }),
    ...(sc !== undefined && { sc }),
  };
  return { replay, refused: null };
};

/** The mouse path as samples with their times since the check was shown. */
export const samplesOf = (replay: CheckReplay): Sample[] => {
  const out: Sample[] = [];
  let t = 0;
  for (let i = 0; i < replay.m.length; i += 3) {
    t += replay.m[i]!;
    out.push({ t, x: replay.m[i + 1]!, y: replay.m[i + 2]! });
  }
  return out;
};

/** The presses, oldest first. */
export const pressesOf = (replay: CheckReplay): Press[] => {
  const out: Press[] = [];
  for (let i = 0; i < replay.e.length; i += 4) {
    out.push({ t: replay.e[i]!, code: replay.e[i + 1] as PressCodeValue, x: replay.e[i + 2]!, y: replay.e[i + 3]! });
  }
  return out.sort((a, b) => a.t - b.t);
};

/** The time the player pressed Done, ms since the check was shown; null without one. */
export const doneAtOf = (replay: CheckReplay): number | null => {
  const done = pressesOf(replay).find((press) => press.code === PressCode.done);
  return done ? done.t : null;
};

/** How the player pressed, in a word for the dashboard. */
export const inputWord = (input: ReplayInput | string): string =>
  ({ m: "mouse", t: "touch", p: "pen", x: "mixed", "": "no press" })[input] ?? input;
