import { describe, expect, it } from "vitest";

import { CheckRecorder, MOVES_MAX, PLACE_MAX_X, PLACE_MIN_Y, PressCode, SAMPLE_MS } from "./checkRecorder";

/**
 * The picture check's recorder (beta 12): what it keeps of the mouse path,
 * the presses, the size caps, and the shape the server reads
 * (`server/src/services/user/checkReplay.ts`).
 */

const clock = () => {
  let t = 1_000;
  return { now: () => t, at: (ms: number) => (t = 1_000 + ms) };
};

describe("the check recorder", () => {
  it("keeps a sample at most every 40 ms, and the place just before each press", () => {
    const c = clock();
    const r = new CheckRecorder(c.now);
    c.at(100);
    r.move(10, 10, "mouse");
    c.at(110);
    r.move(12, 11, "mouse"); // too soon: held back
    c.at(120);
    r.move(14, 12, "mouse"); // too soon: held back, newest
    c.at(125);
    r.press(14, 12, PressCode.mark, "mouse", true);
    c.at(200);
    r.move(60, 40, "mouse");
    c.at(900);
    r.press(430, 340, PressCode.done, "mouse", true);
    const replay = r.finish();
    expect(replay).toEqual({ v: 1, in: "m", si: SAMPLE_MS, m: [100, 10, 10, 20, 14, 12, 80, 60, 40], e: [125, 1, 14, 12, 900, 4, 430, 340], ut: 0 });
  });

  it("a finger has no path, only its presses", () => {
    const c = clock();
    const r = new CheckRecorder(c.now);
    c.at(50);
    r.move(10, 10, "touch");
    c.at(400);
    r.press(10, 10, PressCode.mark, "touch", true);
    expect(r.finish()).toMatchObject({ in: "t", m: [], e: [400, 1, 10, 10] });
  });

  it("names mixed input, and counts presses the page's own script made", () => {
    const r = new CheckRecorder(clock().now);
    r.press(1, 1, PressCode.mark, "mouse", true);
    r.press(2, 2, PressCode.mark, "touch", false);
    expect(r.finish()).toMatchObject({ in: "x", ut: 1 });
  });

  it("rounds places and holds them to the margin round the picture", () => {
    const c = clock();
    const r = new CheckRecorder(c.now);
    c.at(100);
    r.move(5_000.4, -5_000, "mouse");
    c.at(200);
    r.move(10.6, 20.2, "mouse");
    expect(r.finish().m).toEqual([100, PLACE_MAX_X, PLACE_MIN_Y, 100, 11, 20]);
  });

  it("stays small on a long solve: samples capped, the step doubled, the whole path kept", () => {
    const c = clock();
    const r = new CheckRecorder(c.now);
    for (let i = 0; i < 3_000; i++) {
      c.at(i * 40);
      r.move((i * 7) % 480, (i * 3) % 300, "mouse");
    }
    for (let i = 0; i < 100; i++) r.press(1, 1, PressCode.mark, "mouse", true);
    const replay = r.finish();
    expect(replay.m.length / 3).toBeLessThanOrEqual(MOVES_MAX);
    expect(replay.si).toBeGreaterThan(SAMPLE_MS);
    const total = replay.m.filter((_, i) => i % 3 === 0).reduce((a, b) => a + b, 0);
    expect(total).toBeGreaterThan(2_900 * 40);
    expect(replay.e.length).toBe(60 * 4);
    expect(JSON.stringify(replay).length).toBeLessThan(10_000);
  });

  it("carries the buttons' places and the picture's shown width", () => {
    const r = new CheckRecorder(clock().now);
    const rect = { left: 0, top: 0, width: 10, height: 10 } as DOMRect;
    r.layout(rect, null, () => [400.2, 310.7, 70, 30], 480);
    expect(r.finish()).toMatchObject({ done: [400, 311, 70, 30], sc: 480 });
  });
});
