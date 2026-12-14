import type { Spot } from "./botPicture.js";
import { type CheckReplay, type Press, type Sample, pressesOf, samplesOf } from "./checkReplay.js";

/**
 * The robot-like cursor score of one picture check's replay (owner's
 * grilling, 14 Dec 2026, beta 12): a few plain rules a script tends to break
 * and a hand does not. Each rule that fires adds its points and a reason in
 * plain words; {@link ROBOT_LIKE_SCORE} or more puts the answer in the
 * Suspicious play report ("robot-like cursor in bot check"). Nothing acts on
 * it: it never fails a check or blocks anyone.
 *
 * On a PC (mouse or pen) every rule runs. A phone or tablet has no cursor,
 * so only the timing rules run there: {@link RULES} `evenGaps` and
 * `scriptPresses`.
 *
 * A "leg" is the way from one press to the next: the mouse samples after the
 * press before, up to and with this one (the game always keeps the place the
 * pointer was at just before a press).
 */

/** The score from which an answer is called robot-like. */
export const ROBOT_LIKE_SCORE = 50;

export const RULES = {
  /** Presses landed with no mouse path on the way: the pointer jumped there. */
  jumps: { points: 45, minPx: 30, maxSamples: 1, minCount: 2, minShare: 0.5 },
  /** Legs ruler-straight: no sample further than `maxOffPx` from the straight line. */
  straight: { points: 25, minLegPx: 60, minSamples: 4, maxOffPx: 1.5, minCount: 2, minShare: 0.6 },
  /** Legs at one speed all the way (a hand speeds up and slows down). */
  steadySpeed: { points: 20, minLegPx: 60, minSamples: 5, maxSpread: 0.15, minCount: 2, minShare: 0.6 },
  /** The same time between every press. */
  evenGaps: { points: 20, minGaps: 3, maxSpreadMs: 50 },
  /** Taps right on the monsters' exact middles. */
  deadCentre: { points: 20, maxOffPx: 1.5, minCount: 2 },
  /** Presses made by the page's own script, not a real mouse or finger. */
  scriptPresses: { points: 60 },
  /** Every leg ran straight in to its press: never past it, never back (a hand overshoots and corrects). */
  noCorrection: { points: 10, minLegPx: 60, minSamples: 5, minCount: 4 },
} as const;

export type RuleName = keyof typeof RULES;

export interface CursorScore {
  /** 0-100. */
  readonly score: number;
  /** The rules that fired. */
  readonly rules: RuleName[];
  /** The reasons in plain words, one per rule. */
  readonly reasons: string[];
  /** Whether the path was scored (a PC) or only the timing (a phone or tablet). */
  readonly scope: "cursor" | "timing";
}

interface Leg {
  readonly from: { x: number; y: number } | null;
  readonly to: Press;
  readonly samples: Sample[];
}

const dist = (a: { x: number; y: number }, b: { x: number; y: number }): number => Math.hypot(a.x - b.x, a.y - b.y);

/** How far a point is from the straight line through `a` and `b`. */
const offLine = (p: { x: number; y: number }, a: { x: number; y: number }, b: { x: number; y: number }): number => {
  const len = dist(a, b);
  if (len === 0) return dist(p, a);
  return Math.abs((b.x - a.x) * (a.y - p.y) - (a.x - p.x) * (b.y - a.y)) / len;
};

const legsOf = (presses: readonly Press[], samples: readonly Sample[]): Leg[] => {
  const legs: Leg[] = [];
  let prev: Press | null = null;
  for (const press of presses) {
    const after = prev?.t ?? -1;
    legs.push({ from: prev, to: press, samples: samples.filter((s) => s.t > after && s.t <= press.t) });
    prev = press;
  }
  return legs;
};

const pct = (n: number, of: number): string => `${n} of ${of}`;
const secs = (ms: number): string => `${(ms / 1000).toFixed(2)} s`;

/** The spread of speeds along a leg, as the standard deviation over the mean; null when it cannot be measured. */
const speedSpread = (leg: Leg): number | null => {
  // The last sample is the place kept at the press, which may come at any time after the one before.
  const points = leg.samples.slice(0, -1);
  const speeds: number[] = [];
  for (let i = 1; i < points.length; i++) {
    const dt = points[i]!.t - points[i - 1]!.t;
    if (dt <= 0) continue;
    speeds.push(dist(points[i]!, points[i - 1]!) / dt);
  }
  if (speeds.length < 3) return null;
  const mean = speeds.reduce((a, b) => a + b, 0) / speeds.length;
  if (mean <= 0) return null;
  const sd = Math.sqrt(speeds.reduce((a, b) => a + (b - mean) ** 2, 0) / speeds.length);
  return sd / mean;
};

/**
 * Scores one answer.
 *
 * @param replay - What the game recorded (`checkReplay.ts`).
 * @param spots - The targets' places, for the dead-centre rule.
 * @param taps - The taps sent with the answer, in picture pixels.
 */
export const scoreCursor = (replay: CheckReplay, spots: readonly Spot[], taps: readonly (readonly [number, number])[]): CursorScore => {
  const pc = replay.in === "m" || replay.in === "p" || replay.in === "x";
  const presses = pressesOf(replay);
  const samples = samplesOf(replay);
  const fired: { rule: RuleName; why: string }[] = [];

  if (replay.ut > 0) {
    fired.push({ rule: "scriptPresses", why: `${replay.ut} press${replay.ut === 1 ? " was" : "es were"} made by the page's own script, not a real mouse or finger` });
  }

  // Timing, on every device: the gaps between presses.
  const gaps = presses.slice(1).map((press, i) => press.t - presses[i]!.t);
  if (gaps.length >= RULES.evenGaps.minGaps) {
    const spread = Math.max(...gaps) - Math.min(...gaps);
    if (spread <= RULES.evenGaps.maxSpreadMs) {
      fired.push({ rule: "evenGaps", why: `the ${gaps.length} gaps between presses were all the same (${gaps.slice(0, 5).map(secs).join(", ")}${gaps.length > 5 ? ", ..." : ""})` });
    }
  }

  if (pc && presses.length) {
    const legs = legsOf(presses, samples);

    // Jumps: a press far from the one before with no path on the way (the first press: no path at all).
    let jumps = 0;
    let jumpable = 0;
    for (const leg of legs) {
      const far = leg.from === null ? true : dist(leg.from, leg.to) >= RULES.jumps.minPx;
      if (!far) continue;
      jumpable++;
      if (leg.samples.length <= (leg.from === null ? 0 : RULES.jumps.maxSamples)) jumps++;
    }
    if (jumps >= RULES.jumps.minCount && jumps >= jumpable * RULES.jumps.minShare) {
      fired.push({ rule: "jumps", why: `the pointer jumped onto ${pct(jumps, jumpable)} presses with no movement on the way` });
    }

    // The legs long enough, and with enough samples, to judge their shape.
    const shaped = (minLegPx: number, minSamples: number) =>
      legs.filter((leg): leg is Leg & { from: Press } => leg.from !== null && dist(leg.from, leg.to) >= minLegPx && leg.samples.length >= minSamples);

    const straightLegs = shaped(RULES.straight.minLegPx, RULES.straight.minSamples);
    const straight = straightLegs.filter((leg) => leg.samples.every((s) => offLine(s, leg.from, leg.to) <= RULES.straight.maxOffPx)).length;
    if (straight >= RULES.straight.minCount && straight >= straightLegs.length * RULES.straight.minShare) {
      fired.push({ rule: "straight", why: `${pct(straight, straightLegs.length)} paths between presses were ruler-straight (under 1.5 px off a straight line)` });
    }

    const speedLegs = shaped(RULES.steadySpeed.minLegPx, RULES.steadySpeed.minSamples)
      .map(speedSpread)
      .filter((spread): spread is number => spread !== null);
    const steady = speedLegs.filter((spread) => spread <= RULES.steadySpeed.maxSpread).length;
    if (steady >= RULES.steadySpeed.minCount && steady >= speedLegs.length * RULES.steadySpeed.minShare) {
      fired.push({ rule: "steadySpeed", why: `the pointer kept one steady speed on ${pct(steady, speedLegs.length)} paths (a hand speeds up and slows down)` });
    }

    const correctLegs = shaped(RULES.noCorrection.minLegPx, RULES.noCorrection.minSamples);
    const direct = correctLegs.filter((leg) => {
      let last = Infinity;
      for (const s of leg.samples) {
        const d = dist(s, leg.to);
        if (d > last) return false;
        last = d;
      }
      return true;
    }).length;
    if (correctLegs.length >= RULES.noCorrection.minCount && direct === correctLegs.length) {
      fired.push({ rule: "noCorrection", why: `all ${correctLegs.length} paths ran straight in to the press, never past it and back` });
    }

    // Dead centre: every tap that hit a monster hit its exact middle.
    const hits = taps
      .map(([x, y]) => {
        const nearest = spots.reduce<number>((best, spot) => {
          const d = Math.hypot(x - spot.x, y - spot.y);
          return d <= spot.r && d < best ? d : best;
        }, Infinity);
        return nearest;
      })
      .filter((d) => Number.isFinite(d));
    if (hits.length >= RULES.deadCentre.minCount && hits.every((d) => d <= RULES.deadCentre.maxOffPx)) {
      fired.push({ rule: "deadCentre", why: `all ${hits.length} taps on monsters landed on their exact middles` });
    }
  }

  const score = Math.min(100, fired.reduce((sum, f) => sum + RULES[f.rule].points, 0));
  return { score, rules: fired.map((f) => f.rule), reasons: fired.map((f) => f.why), scope: pc ? "cursor" : "timing" };
};

/** The Suspicious play report's line for one answer. */
export const robotLine = (score: CursorScore | { score: number; reasons: readonly string[] }): string =>
  `robot-like cursor in bot check (score ${score.score}): ${score.reasons.join("; ")}`;

