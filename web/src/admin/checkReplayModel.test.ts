import { describe, expect, it } from "vitest";

import type { CheckReplay } from "@/game/presence/checkRecorder";
import { cursorAt, durationOf, inputWord, onTarget, pressesOf, samplesOf, scoreTone, solveWords, timingsLine, viewBox } from "./checkReplayModel";

/** The picture check replay's numbers (beta 12): unpacking, the cursor at a moment, the timings, the view. */

const REPLAY: CheckReplay = {
  v: 1,
  in: "m",
  si: 40,
  m: [300, 240, 330, 40, 200, 250, 40, 100, 100],
  e: [600, 1, 82, 73, 1_000, 3, 120, 320, 2_000, 1, 260, 160, 3_100, 4, 430, 340],
  ut: 0,
  done: [400, 320, 70, 30],
};

describe("the replay's numbers", () => {
  it("unpacks the path and the presses", () => {
    expect(samplesOf(REPLAY)).toEqual([
      { t: 300, x: 240, y: 330 },
      { t: 340, x: 200, y: 250 },
      { t: 380, x: 100, y: 100 },
    ]);
    expect(pressesOf(REPLAY).map((p) => [p.t, p.code])).toEqual([
      [600, 1],
      [1_000, 3],
      [2_000, 1],
      [3_100, 4],
    ]);
    expect(durationOf(samplesOf(REPLAY), pressesOf(REPLAY))).toBe(3_500);
  });

  it("shows the cursor where it was last recorded, never between: a jump stays a jump", () => {
    const s = samplesOf(REPLAY);
    const p = pressesOf(REPLAY);
    expect(cursorAt(s, p, 100)).toBeNull();
    expect(cursorAt(s, p, 360)).toEqual({ t: 340, x: 200, y: 250 });
    expect(cursorAt(s, p, 1_999)).toMatchObject({ x: 120, y: 320 });
    expect(cursorAt(s, p, 2_000)).toMatchObject({ x: 260, y: 160 });
  });

  it("says the key timings in a line", () => {
    expect(timingsLine(samplesOf(REPLAY), pressesOf(REPLAY))).toBe("Shown 0.0 s · first move 0.3 s · taps 0.6, 2.0 s · Undo x1 · Done 3.1 s");
    expect(timingsLine([], [])).toBe("Shown 0.0 s · no Done");
  });

  it("frames the picture, the buttons and the path", () => {
    expect(viewBox(480, 300, REPLAY, samplesOf(REPLAY), pressesOf(REPLAY))).toEqual({ x: -16, y: -16, w: 512, h: 382 });
    // A pointer far off the card is held to the edge of a sensible area.
    const far = viewBox(480, 300, null, [{ t: 1, x: 5_000, y: -5_000 }], []);
    expect(far).toEqual({ x: -16, y: -120, w: 688, h: 436 });
  });

  it("words and tones", () => {
    expect(onTarget([{ x: 80, y: 70, r: 22 }], 82, 73)).toBe(true);
    expect(onTarget([{ x: 80, y: 70, r: 22 }], 200, 73)).toBe(false);
    expect([inputWord("m"), inputWord("t"), inputWord("none")]).toEqual(["Mouse", "Touch", "No recording"]);
    expect([scoreTone(null, 50), scoreTone(0, 50), scoreTone(20, 50), scoreTone(65, 50)]).toEqual(["quiet", "good", "warn", "bad"]);
    expect([solveWords(null), solveWords(6_240), solveWords(64_000)]).toEqual(["–", "6.2 s", "1 min 4 s"]);
  });
});
