import { afterEach, describe, expect, it, vi } from "vitest";

import {
  LOOK_BACK_MS,
  PRESS_FRESH_MS,
  PointerSignal,
  installPointerSignal,
  noteCellOpen,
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
    // A key, a timer or the game's own request long after the last press: still a note, "no press",
    // with how old that press is (the no-press log).
    expect(pressParam(2_000 + PRESS_FRESH_MS + 1)).toMatch(/^pi=n&pa=10001&/);
  });

  it("a write with no fresh press carries the press and key ages and how the last card was opened (patch 11.8)", () => {
    const listeners = new Map<string, (event: unknown) => void>();
    installPointerSignal({ addEventListener: (type: string, fn: (event: unknown) => void) => listeners.set(type, fn) } as never);
    // Nothing pressed, nothing opened: the note alone.
    expect(pressParam(100)).toBe("pi=n");
    const now = vi.spyOn(performance, "now");
    // A mouse press heard 2 ms after its event's time.
    now.mockReturnValue(1_002);
    listeners.get("pointerdown")!({ isTrusted: true, pointerType: "mouse", timeStamp: 1_000 });
    // Later the minimap's keys: arrows then Enter, which opens a camp's card.
    now.mockReturnValue(20_000);
    listeners.get("keydown")!({ isTrusted: true });
    noteCellOpen("minimap", 20_005);
    expect(pressParam(20_100)).toBe("pi=n&pa=19100&ph=19098&pk=m0&ka=100&os=minimap&ov=k&oa=95");
    // A fresh press: the note only, as before; a Repeat attack (full) carries the numbers all the same.
    now.mockReturnValue(21_000);
    listeners.get("pointerdown")!({ isTrusted: true, pointerType: "touch", timeStamp: 21_000 });
    noteCellOpen("bookmark", 21_000);
    expect(pressParam(21_050)).toBe("pi=t");
    expect(pressParam(21_050, true)).toBe("pi=t&pa=50&ph=50&pk=t&ka=1050&os=bookmark&ov=p&oa=50");
    // A key press made up by the page is not a key; a press made up by the page is s.
    listeners.get("keydown")!({ isTrusted: false });
    now.mockReturnValue(40_000);
    listeners.get("click")!({ isTrusted: false, timeStamp: 40_000 });
    expect(pressParam(40_000 + PRESS_FRESH_MS + 1, true)).toContain("&pk=s&ka=");
    now.mockRestore();
  });

  it("an open with neither a key nor a press just before says -", () => {
    const signal = new PointerSignal();
    expect(signal.via(5_000)).toBe("-");
    signal.pressed(1_000, "mouse", true);
    signal.keyed(1_500);
    expect(signal.via(1_600)).toBe("k");
    signal.pressed(1_700, "mouse", true);
    expect(signal.via(1_800)).toBe("p");
    expect(signal.via(1_700 + 1_001)).toBe("-");
  });
});
