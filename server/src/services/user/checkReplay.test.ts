import { describe, expect, test } from "bun:test";

import type { Spot } from "./botPicture.js";
import {
  type CheckReplay,
  doneAtOf,
  EVENTS_MAX,
  MOVES_MAX,
  PressCode,
  pressesOf,
  readReplay,
  REPLAY_TEXT_MAX,
  samplesOf,
} from "./checkReplay.js";
import { ROBOT_LIKE_SCORE, scoreCursor } from "./cursorScore.js";
import recorded from "./fixtures/recordedReplays.json" with { type: "json" };

/**
 * The picture check's cursor replay (beta 12): what is accepted, what is
 * refused, and the robot-like score: a script that jumps or slides in
 * straight lines at one speed is flagged, a hand-like path is not.
 */

const SPOTS: Spot[] = [
  { x: 80, y: 70, r: 22 },
  { x: 260, y: 160, r: 22 },
  { x: 400, y: 90, r: 22 },
  { x: 150, y: 240, r: 22 },
];
const DONE = { x: 430, y: 340 };

/** A small seeded random, so every run of the test is the same. */
const rng = (seed: number) => () => {
  seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
  return seed / 2_147_483_648;
};

interface Built {
  replay: CheckReplay;
  taps: [number, number][];
}

/** Packs samples and presses the way the game sends them. */
const pack = (samples: { t: number; x: number; y: number }[], presses: { t: number; code: number; x: number; y: number }[], input: "m" | "t" = "m", ut = 0): CheckReplay => {
  const m: number[] = [];
  let last = 0;
  for (const s of samples) {
    m.push(Math.round(s.t - last), Math.round(s.x), Math.round(s.y));
    last = Math.round(s.t);
  }
  return { v: 1, in: input, si: 40, m, e: presses.flatMap((p) => [Math.round(p.t), p.code, Math.round(p.x), Math.round(p.y)]), ut };
};

/**
 * A hand-like solve: curved paths (a bent Bezier), fast in the middle and slow
 * at both ends, a little shake, an overshoot now and then, uneven pauses, and
 * taps a few pixels off the middle.
 */
const handLike = (seed = 7): Built => {
  const r = rng(seed);
  const samples: { t: number; x: number; y: number }[] = [];
  const presses: { t: number; code: number; x: number; y: number }[] = [];
  const taps: [number, number][] = [];
  let t = 600 + r() * 900;
  let at = { x: 240 + r() * 40, y: 330 };
  samples.push({ t: 200, ...at });
  const goals = [...SPOTS.map((s) => ({ x: s.x + (r() - 0.5) * 14, y: s.y + (r() - 0.5) * 14, done: false })), { ...DONE, done: true }];
  for (const goal of goals) {
    const bend = { x: (r() - 0.5) * 120, y: (r() - 0.5) * 120 };
    const mid = { x: (at.x + goal.x) / 2 + bend.x, y: (at.y + goal.y) / 2 + bend.y };
    const overshoot = r() < 0.6;
    const end = overshoot ? { x: goal.x + (goal.x - at.x) * 0.06, y: goal.y + (goal.y - at.y) * 0.06 } : goal;
    const ms = 350 + r() * 500;
    const steps = Math.round(ms / 40);
    for (let i = 1; i <= steps; i++) {
      const u = i / steps;
      // Minimum-jerk timing: slow, fast, slow.
      const s = 10 * u ** 3 - 15 * u ** 4 + 6 * u ** 5;
      const x = (1 - s) ** 2 * at.x + 2 * (1 - s) * s * mid.x + s ** 2 * end.x + (r() - 0.5) * 3;
      const y = (1 - s) ** 2 * at.y + 2 * (1 - s) * s * mid.y + s ** 2 * end.y + (r() - 0.5) * 3;
      t += 40 + r() * 6;
      samples.push({ t, x, y });
    }
    if (overshoot) {
      t += 80;
      samples.push({ t, x: goal.x + (r() - 0.5) * 2, y: goal.y + (r() - 0.5) * 2 });
    }
    t += 120 + r() * 600;
    presses.push({ t, code: goal.done ? PressCode.done : PressCode.mark, x: goal.x, y: goal.y });
    if (!goal.done) taps.push([Math.round(goal.x), Math.round(goal.y)]);
    at = { x: goal.x, y: goal.y };
    t += 200 + r() * 900;
  }
  return { replay: pack(samples, presses), taps };
};

/** A script that clicks the exact middles, the pointer jumping there, a fixed wait between. */
const jumpingScript = (): Built => {
  const samples: { t: number; x: number; y: number }[] = [];
  const presses: { t: number; code: number; x: number; y: number }[] = [];
  let t = 500;
  for (const goal of [...SPOTS, { ...DONE, r: 0 }]) {
    samples.push({ t, x: goal.x, y: goal.y });
    presses.push({ t, code: goal.r ? PressCode.mark : PressCode.done, x: goal.x, y: goal.y });
    t += 300;
  }
  return { replay: pack(samples, presses), taps: SPOTS.map((s) => [s.x, s.y]) };
};

/** A smarter script: straight lines at one speed, a sample every 40 ms, random waits, taps a little off the middle. */
const slidingScript = (): Built => {
  const r = rng(3);
  const samples: { t: number; x: number; y: number }[] = [];
  const presses: { t: number; code: number; x: number; y: number }[] = [];
  const taps: [number, number][] = [];
  let at = { x: 240, y: 330 };
  let t = 700;
  for (const goal of [...SPOTS.map((s) => ({ x: s.x + 5, y: s.y - 4, r: 1 })), { ...DONE, r: 0 }]) {
    const steps = 10;
    for (let i = 1; i <= steps; i++) {
      samples.push({ t: t + i * 40, x: at.x + ((goal.x - at.x) * i) / steps, y: at.y + ((goal.y - at.y) * i) / steps });
    }
    t += steps * 40 + 100 + r() * 700;
    presses.push({ t, code: goal.r ? PressCode.mark : PressCode.done, x: goal.x, y: goal.y });
    if (goal.r) taps.push([goal.x, goal.y]);
    at = goal;
  }
  return { replay: pack(samples, presses), taps };
};

describe("reading a replay", () => {
  test("a well-made replay is kept, sent as JSON text or as an object", () => {
    const { replay } = handLike();
    expect(readReplay(JSON.stringify(replay))).toEqual({ replay, refused: null });
    expect(readReplay(replay).refused).toBeNull();
    expect(samplesOf(replay).length).toBe(replay.m.length / 3);
    expect(pressesOf(replay).at(-1)?.code).toBe(PressCode.done);
    expect(doneAtOf(replay)).toBeGreaterThan(0);
  });

  test("a hand-like solve fits in a few KB", () => {
    const text = JSON.stringify(handLike().replay);
    expect(text.length).toBeLessThan(5_000);
  });

  test("none sent is 'missing'; an oversized one is refused unread", () => {
    expect(readReplay(undefined).refused).toBe("missing");
    expect(readReplay("").refused).toBe("missing");
    expect(readReplay("x".repeat(REPLAY_TEXT_MAX + 1)).refused).toBe("tooBig");
    expect(readReplay({ v: 1, in: "m", si: 40, m: Array(REPLAY_TEXT_MAX).fill(1), e: [], ut: 0 }).refused).toBe("tooBig");
  });

  test("anything doubtful is refused whole", () => {
    const good = jumpingScript().replay;
    expect(readReplay("{not json").refused).toBe("badJson");
    expect(readReplay({ ...good, v: 2 }).refused).toBe("badShape");
    expect(readReplay({ ...good, in: "robot" }).refused).toBe("badShape");
    expect(readReplay({ ...good, m: [1, 2] }).refused).toBe("badShape");
    expect(readReplay({ ...good, m: [1.5, 2, 3] }).refused).toBe("badShape");
    expect(readReplay({ ...good, m: [1, 99_999, 3] }).refused).toBe("badShape");
    expect(readReplay({ ...good, e: [1, 9, 0, 0] }).refused).toBe("badShape");
    expect(readReplay({ ...good, m: Array((MOVES_MAX + 1) * 3).fill(1) }).refused).toBe("badShape");
    expect(readReplay({ ...good, e: Array((EVENTS_MAX + 1) * 4).fill(1) }).refused).toBe("badShape");
    expect(readReplay([1, 2, 3]).refused).toBe("badShape");
  });
});

describe("the robot-like cursor score", () => {
  test("a hand-like path is not robot-like", () => {
    for (const seed of [1, 7, 11, 42, 99]) {
      const { replay, taps } = handLike(seed);
      const score = scoreCursor(replay, SPOTS, taps);
      // No rule a hand trips by chance weighs enough alone; the strong ones never fire.
      expect(score.score).toBeLessThan(ROBOT_LIKE_SCORE);
      expect(score.rules.filter((rule) => rule !== "noCorrection")).toEqual([]);
    }
  });

  test("a script whose pointer jumps onto the exact middles at a fixed beat is robot-like", () => {
    const { replay, taps } = jumpingScript();
    const score = scoreCursor(replay, SPOTS, taps);
    expect(score.rules).toEqual(["evenGaps", "jumps", "deadCentre"]);
    expect(score.score).toBeGreaterThanOrEqual(ROBOT_LIKE_SCORE);
    expect(score.reasons[1]).toBe("the pointer jumped onto 4 of 5 presses with no movement on the way");
  });

  test("a script that slides in straight lines at one speed is robot-like", () => {
    const { replay, taps } = slidingScript();
    const score = scoreCursor(replay, SPOTS, taps);
    expect(score.rules).toEqual(["straight", "steadySpeed", "noCorrection"]);
    expect(score.score).toBeGreaterThanOrEqual(ROBOT_LIKE_SCORE);
  });

  test("presses made by the page's own script are named", () => {
    const { replay, taps } = handLike();
    const score = scoreCursor({ ...replay, ut: 3 }, SPOTS, taps);
    expect(score.rules).toEqual(["scriptPresses"]);
    expect(score.score).toBeGreaterThanOrEqual(ROBOT_LIKE_SCORE);
    expect(score.reasons[0]).toBe("3 presses were made by the page's own script, not a real mouse or finger");
  });

  test("a phone is scored on timing only: even gaps, never the path it has not got", () => {
    const { replay, taps } = jumpingScript();
    const touch = { ...replay, in: "t" as const, m: [] };
    const score = scoreCursor(touch, SPOTS, taps);
    expect(score.scope).toBe("timing");
    expect(score.rules).toEqual(["evenGaps"]);
    expect(score.score).toBeLessThan(ROBOT_LIKE_SCORE);
    const human = handLike();
    expect(scoreCursor({ ...human.replay, in: "t", m: [] }, SPOTS, human.taps).score).toBe(0);
  });

  test("two answers recorded in a real game (Playwright, 14 Dec 2026): the hand-like one is clean, the jumping script is robot-like", () => {
    const byName = Object.fromEntries(
      (recorded as { name: string; spots: Spot[]; taps: [number, number][]; replay: unknown }[]).map((r) => [r.name, r]),
    );
    for (const name of ["hand", "script"]) {
      const r = byName[name]!;
      const { replay, refused } = readReplay(r.replay);
      expect(refused).toBeNull();
      const score = scoreCursor(replay!, r.spots, r.taps);
      if (name === "hand") expect(score.score).toBe(0);
      else expect(score.score).toBeGreaterThanOrEqual(ROBOT_LIKE_SCORE);
    }
  });
});
