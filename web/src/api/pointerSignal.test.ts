import { afterEach, describe, expect, it } from "vitest";

import {
  LOOK_BACK_MS,
  PRESS_FRESH_MS,
  PointerSignal,
  installPointerSignal,
  pressParam,
  resetPointerSignal,
} from "./pointerSignal";

/**
 * The mouse signal: a hand's moves before a press read as moved (`m1`); a
 * press with no moves, a script's instant hop or stepped move, or a press the
 * page made up read as still (`m0`); a touch is `t` and never judged; only a
 * fresh press rides on a request.
 */

/** A hand moving the mouse to (x, y) over `ms`, a move every 16 ms, ending at `end`. */
const handMove = (signal: PointerSignal, end: number, ms = 300): void => {
  for (let t = end - ms; t <= end; t += 16) signal.move(t, 100 + (t - end + ms) / 3, 200);
};

describe("the mouse signal", () => {
  afterEach(() => resetPointerSignal());

  it("a hand's moves before a press read as moved", () => {
    const signal = new PointerSignal();
    handMove(signal, 5_000);
    signal.pressed(5_010, "mouse", true);
    expect(signal.value(5_020)).toBe("m1");
  });

  it("a press with no moves, or only old ones, reads as still", () => {
    const signal = new PointerSignal();
    signal.pressed(1_000, "mouse", true);
    expect(signal.value(1_000)).toBe("m0");
    handMove(signal, 2_000);
    signal.pressed(2_000 + LOOK_BACK_MS + 50, "mouse", true);
    expect(signal.value(3_100)).toBe("m0");
  });

  it("a script's instant hop or stepped move reads as still", () => {
    const hop = new PointerSignal();
    hop.move(999, 640, 360);
    hop.pressed(1_000, "mouse", true);
    expect(hop.value(1_000)).toBe("m0");
    // Ten steps a millisecond apart, as a script's `mouse.move(x, y, { steps: 10 })`.
    const stepped = new PointerSignal();
    for (let i = 0; i < 10; i++) stepped.move(1_000 + i, 100 + i * 50, 300);
    stepped.pressed(1_011, "mouse", true);
    expect(stepped.value(1_011)).toBe("m0");
  });

  it("a touch is t, and a press the page made up is still unless a real one came just before", () => {
    const signal = new PointerSignal();
    signal.pressed(1_000, "touch", true);
    expect(signal.value(1_000)).toBe("t");
    signal.clicked(1_000, false);
    expect(signal.value(1_000)).toBe("t");
    signal.clicked(5_000, false);
    expect(signal.value(5_000)).toBe("m0");
    signal.pressed(9_000, "pen", true);
    expect(signal.value(9_000)).toBe("t");
    signal.pressed(12_000, "mouse", false);
    expect(signal.value(12_000)).toBe("m0");
  });

  it("only a fresh press rides on a request", () => {
    const signal = new PointerSignal();
    expect(signal.value(0)).toBeNull();
    signal.pressed(1_000, "mouse", true);
    expect(signal.value(1_000 + PRESS_FRESH_MS)).toBe("m0");
    expect(signal.value(1_001 + PRESS_FRESH_MS)).toBeNull();
  });

  it("is sent as pi= once installed (pi=n when no press is fresh), and not before", () => {
    expect(pressParam(0)).toBe("");
    const listeners = new Map<string, (event: unknown) => void>();
    installPointerSignal({ addEventListener: (type: string, fn: (event: unknown) => void) => listeners.set(type, fn) } as never);
    for (let t = 700; t <= 1_000; t += 16) {
      listeners.get("pointermove")!({ isTrusted: true, pointerType: "mouse", timeStamp: t, clientX: t, clientY: 5 });
    }
    // Installed, nothing pressed yet (a timer's or the game's own write at start): "no press".
    expect(pressParam(500)).toBe("pi=n");
    listeners.get("pointerdown")!({ isTrusted: true, pointerType: "mouse", timeStamp: 1_000 });
    expect(pressParam(1_100)).toBe("pi=m1");
    // A move made up by the page is not a hand.
    for (let t = 1_700; t <= 2_000; t += 16) {
      listeners.get("pointermove")!({ isTrusted: false, pointerType: "mouse", timeStamp: t, clientX: t, clientY: 5 });
    }
    listeners.get("pointerdown")!({ isTrusted: true, pointerType: "mouse", timeStamp: 2_000 });
    expect(pressParam(2_000)).toBe("pi=m0");
    // A key, a timer or the game's own request long after the last press: still a note, "no press".
    expect(pressParam(2_000 + PRESS_FRESH_MS + 1)).toBe("pi=n");
  });
});
