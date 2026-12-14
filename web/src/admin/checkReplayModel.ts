import type { CheckReplay } from "@/game/presence/checkRecorder";

/**
 * The picture check replay's numbers for the dashboard (`checkReplay.ts`):
 * the recording unpacked, where the cursor is at a moment, the key timings
 * in words, and the part of the screen to show. Pure, so it is tested
 * without a canvas.
 */

export interface Spot {
  x: number;
  y: number;
  r: number;
}

/** One answer as the dashboard reads it (server `checkReplayStore.ts`). */
export interface ReplaySummary {
  id: number;
  userid: number;
  username: string;
  answeredAt: string;
  madeAtMs: number | null;
  solveMs: number | null;
  passed: boolean;
  target: string;
  count: number;
  taps: number;
  /** `m` mouse, `t` touch, `p` pen, `x` mixed, `""` no press, `none` no recording. */
  input: string;
  device: string;
  hasReplay: boolean;
  score: number | null;
  reasons: string;
}

export interface ReplayFull extends ReplaySummary {
  seed: string;
  spots: Spot[];
  tapList: [number, number][];
  replay: CheckReplay | null;
}

export interface Sample {
  t: number;
  x: number;
  y: number;
}

export interface Press extends Sample {
  code: number;
}

export const PRESS_WORDS: Readonly<Record<number, string>> = { 1: "tap", 2: "tap off", 3: "Undo", 4: "Done", 5: "press" };

export const samplesOf = (replay: CheckReplay): Sample[] => {
  const out: Sample[] = [];
  let t = 0;
  for (let i = 0; i + 2 < replay.m.length; i += 3) {
    t += replay.m[i]!;
    out.push({ t, x: replay.m[i + 1]!, y: replay.m[i + 2]! });
  }
  return out;
};

export const pressesOf = (replay: CheckReplay): Press[] => {
  const out: Press[] = [];
  for (let i = 0; i + 3 < replay.e.length; i += 4) {
    out.push({ t: replay.e[i]!, code: replay.e[i + 1]!, x: replay.e[i + 2]!, y: replay.e[i + 3]! });
  }
  return out.sort((a, b) => a.t - b.t);
};

/** The replay's length: its last sample or press, and a moment after. */
export const durationOf = (samples: readonly Sample[], presses: readonly Press[]): number =>
  Math.max(0, ...samples.map((s) => s.t), ...presses.map((p) => p.t)) + 400;

/**
 * Where the cursor is at `t`: the newest place recorded by then (a sample or
 * a press). Never smoothed between places: a pointer that jumped is shown
 * jumping. Null before the first.
 */
export const cursorAt = (samples: readonly Sample[], presses: readonly Press[], t: number): Sample | null => {
  let best: Sample | null = null;
  for (const s of samples) if (s.t <= t && (!best || s.t >= best.t)) best = s;
  for (const p of presses) if (p.t <= t && (!best || p.t >= best.t)) best = p;
  return best;
};

/** Whether a tap landed on a target (within its reach of the middle). */
export const onTarget = (spots: readonly Spot[], x: number, y: number): boolean =>
  spots.some((spot) => Math.hypot(x - spot.x, y - spot.y) <= spot.r);

const sec = (ms: number): string => `${(ms / 1000).toFixed(1)} s`;

/** "Shown 0.0 s · first move 0.6 s · taps 2.1, 3.0 s · Done 6.2 s". */
export const timingsLine = (samples: readonly Sample[], presses: readonly Press[]): string => {
  const parts = ["Shown 0.0 s"];
  if (samples.length) parts.push(`first move ${sec(samples[0]!.t)}`);
  const taps = presses.filter((p) => p.code === 1 || p.code === 2);
  if (taps.length) parts.push(`${taps.length === 1 ? "tap" : "taps"} ${taps.map((p) => (p.t / 1000).toFixed(1)).join(", ")} s`);
  const undo = presses.filter((p) => p.code === 3).length;
  if (undo) parts.push(`Undo x${undo}`);
  const done = presses.find((p) => p.code === 4);
  parts.push(done ? `Done ${sec(done.t)}` : "no Done");
  return parts.join(" · ");
};

/** The part of the screen to show, in picture pixels: the picture, the buttons and the path, with a margin. */
export const viewBox = (
  width: number,
  height: number,
  replay: CheckReplay | null,
  samples: readonly Sample[],
  presses: readonly Press[],
): { x: number; y: number; w: number; h: number } => {
  let minX = 0;
  let minY = 0;
  let maxX = width;
  let maxY = height;
  const take = (x: number, y: number) => {
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x);
    maxY = Math.max(maxY, y);
  };
  for (const r of [replay?.done, replay?.undo]) {
    if (!r) continue;
    take(r[0], r[1]);
    take(r[0] + r[2], r[1] + r[3]);
  }
  for (const p of [...samples, ...presses]) take(p.x, p.y);
  const margin = 16;
  // Held to a sensible area: a pointer far off the card is drawn at the edge.
  minX = Math.max(-width * 0.4, minX - margin);
  minY = Math.max(-height * 0.4, minY - margin);
  maxX = Math.min(width * 1.4, maxX + margin);
  maxY = Math.min(height * 1.6, maxY + margin);
  return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
};

/** How the player pressed, in a word. */
export const inputWord = (input: string): string =>
  ({ m: "Mouse", t: "Touch", p: "Pen", x: "Mixed", "": "No press", none: "No recording" })[input] ?? input;

/** The score's tone: robot-like, some signs, none, not scored. */
export const scoreTone = (score: number | null, robotLike: number): "bad" | "warn" | "good" | "quiet" =>
  score === null ? "quiet" : score >= robotLike ? "bad" : score > 0 ? "warn" : "good";

/** A solve time: "6.2 s", "1 min 4 s". */
export const solveWords = (ms: number | null): string => {
  if (ms === null) return "–";
  const s = ms / 1000;
  if (s < 60) return `${s.toFixed(1)} s`;
  return `${Math.floor(s / 60)} min ${Math.round(s % 60)} s`;
};
