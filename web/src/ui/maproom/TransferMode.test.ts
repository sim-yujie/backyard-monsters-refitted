// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ArmyYard, MovePair } from "@/game/maproom/transferPlan";
import { afterGoFrom, TransferMode, typedDigits, type AfterGo, type TransferModeOptions } from "./TransferMode";

/**
 * Move mode on the world map (beta 9 #7, the owner's "B1 steel plates", made
 * simpler 23 Nov): plates only while moving; Bring to starts with every yard
 * ticked and every count at 0; Move from goes to one target; counts never go
 * past the target's room; one move of several pairs sent to the server.
 */

const flush = async (): Promise<void> => {
  for (let i = 0; i < 8; i += 1) await Promise.resolve();
};

const SIZE: Record<string, number> = { C1: 7, C2: 10, C12: 160 };

const yards = (): ArmyYard[] => [
  { baseid: "main", main: true, x: 10, y: 10, capacity: 2160, attack: false, housed: { C1: 60, C2: 10 } },
  { baseid: "a", main: false, x: 11, y: 10, capacity: 540, attack: false, housed: {} },
  { baseid: "b", main: false, x: 12, y: 10, capacity: 540, attack: false, housed: { C1: 5 } },
  { baseid: "c", main: false, x: 13, y: 10, capacity: 540, attack: true, housed: { C2: 3 } },
  { baseid: "far", main: false, x: 40, y: 40, capacity: 675, attack: false, housed: { C12: 2 } },
];

let mode: TransferMode | null = null;
afterEach(() => {
  mode?.destroy();
  mode = null;
  document.body.replaceChildren();
});

const make = (over: Partial<TransferModeOptions> = {}) => {
  const layer = document.createElement("div");
  layer.className = "overlay__layer";
  document.body.append(layer);
  const sent: MovePair[][] = [];
  const marks: unknown[] = [];
  const options: TransferModeOptions = {
    layer,
    sizeOf: (id) => SIZE[id] ?? 10,
    distance: (a, b) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y)),
    nameOf: (yard) => (yard.main ? "Main yard" : `${yard.x}, ${yard.y}`),
    // Every yard but "far" is on screen, 100 px wide hexes.
    place: (yard) => (yard.baseid === "far" ? null : { x: yard.x * 100, y: 300, hexWidth: 100 }),
    load: async () => yards(),
    send: vi.fn(async (pairs: readonly MovePair[]) => {
      sent.push([...pairs]);
      return { yards: pairs.map((pair) => ({ baseid: pair.to, housed: { ...pair.moved }, capacity: 540 })) };
    }),
    onMoved: vi.fn(),
    mark: (m) => marks.push(m),
    onEnd: vi.fn(),
    ...over,
  };
  mode = new TransferMode(options);
  return { layer, sent, marks, options };
};

const click = (root: ParentNode, selector: string, nth = 0): void => {
  const node = root.querySelectorAll<HTMLElement>(selector)[nth];
  if (!node) throw new Error(`no ${selector} #${nth}`);
  node.click();
};

const go = (layer: HTMLElement) => layer.querySelector<HTMLButtonElement>(".xfer-go")!;
/** The chips' "picked/most", in tray order (an open stepper's count is in its field). */
const counts = (layer: HTMLElement): string[] =>
  [...layer.querySelectorAll<HTMLElement>(".xfer-chip")].map((chip) =>
    ((chip.querySelector<HTMLInputElement>(".xfer-step__field")?.value ?? "") +
      (chip.querySelector(".xfer-chip__count, .xfer-step__n")?.textContent ?? "")).replace(/\s/g, ""),
  );
/** Opens a chip's stepper and presses one of its buttons. */
const step = (layer: HTMLElement, nth: number, which: "less" | "more" | "max" | "ok"): void => {
  if (!layer.querySelector(`.xfer-chip.is-stepping`)) click(layer, ".xfer-chip", nth);
  const index = { less: 0, more: 1, max: 2, ok: 3 }[which];
  click(layer, ".xfer-chip.is-stepping .xfer-step", index);
};

describe("TransferMode", () => {
  it("shows no plates until a move starts, then one per own yard in sight, and none after it ends", async () => {
    const { layer } = make();
    expect(layer.querySelector(".xfer-plate")).toBeNull();
    await mode!.start("main", "out");
    expect(layer.querySelectorAll(".xfer-plate").length).toBe(4);
    expect(layer.querySelector(".xfer-plate.is-anchor")?.textContent).toContain("From");
    expect(layer.querySelector(".xfer-plate.is-attack")).not.toBeNull();
    expect(layer.querySelector(".xfer-tray .panel__title")?.textContent).toBe("Move from Main yard");
    mode!.end();
    expect(layer.querySelector(".xfer-plate")).toBeNull();
    expect(layer.querySelector(".xfer-tray")).toBeNull();
  });

  it("the tray has the chips, All, the room and Go: no Near 5, All home, List or Even", async () => {
    const { layer } = make();
    await mode!.start("main", "out");
    expect(layer.querySelector(".xfer-quick, .xfer-listb, .xfer-split, .xfer-list")).toBeNull();
    await mode!.start("main", "in");
    expect(layer.querySelector(".xfer-quick, .xfer-listb, .xfer-split, .xfer-list")).toBeNull();
    expect(layer.querySelector(".xfer-all")).not.toBeNull();
  });

  it("Move from: every count starts at 0; a tap sets the one target, another moves it, tapping it again clears it", async () => {
    const { layer } = make();
    await mode!.start("main", "out");
    expect(counts(layer)).toEqual(["0/60", "0/10"]);
    expect(go(layer).disabled).toBe(true);
    expect(go(layer).textContent).toBe("Tap a yard");
    mode!.tapCell(11, 10);
    expect(go(layer).textContent).toBe("Pick monsters");
    step(layer, 0, "more");
    step(layer, 0, "more");
    expect(go(layer).disabled).toBe(false);
    expect(go(layer).textContent).toBe("Move 2" + "11, 10");
    mode!.tapCell(12, 10);
    expect(layer.querySelectorAll(".xfer-plate.is-on").length).toBe(1);
    expect(layer.querySelector<HTMLElement>(".xfer-plate.is-on")?.dataset["baseid"]).toBe("b");
    expect(go(layer).textContent).toBe("Move 2" + "12, 10");
    mode!.tapCell(12, 10);
    expect(layer.querySelector(".xfer-plate.is-on")).toBeNull();
    expect(go(layer).textContent).toBe("Tap a yard");
    expect(go(layer).disabled).toBe(true);
  });

  it("All fills in roster order until the target is full; + and Max stop there; Go sends one pair", async () => {
    const { layer, sent } = make();
    await mode!.start("main", "out");
    // b has 505 free: 60 Pokeys (420), then 8 Octo-oozes (80).
    mode!.tapCell(12, 10);
    click(layer, ".xfer-all");
    expect(counts(layer)).toEqual(["60/60", "8/10"]);
    expect(layer.querySelector(".xfer-status")?.textContent).toContain("Full");
    // Pressing All again would change nothing: it greys.
    expect(layer.querySelector<HTMLButtonElement>(".xfer-all")!.disabled).toBe(true);
    click(layer, ".xfer-chip", 1);
    const [less, more, max] = [...layer.querySelectorAll<HTMLButtonElement>(".xfer-chip.is-stepping .xfer-step")];
    expect(less!.disabled).toBe(false);
    expect(more!.disabled).toBe(true);
    expect(max!.disabled).toBe(true);
    expect(go(layer).textContent).toBe("Move 68" + "12, 10");
    click(layer, ".xfer-go");
    await flush();
    expect(sent).toEqual([[{ from: "main", to: "b", moved: { C1: 60, C2: 8 } }]]);
  });

  it("Move from: counts picked before a target are cut to the room of the yard tapped", async () => {
    const { layer } = make();
    await mode!.start("main", "out");
    click(layer, ".xfer-all");
    expect(counts(layer)).toEqual(["60/60", "10/10"]);
    // far (off screen) has 355 free: 50 Pokeys, no Octo-ooze.
    mode!.tapCell(40, 40);
    expect(counts(layer)).toEqual(["50/60", "0/10"]);
    expect(go(layer).textContent).toBe("Move 50" + "40, 40");
  });

  it("a yard under attack cannot be the target", async () => {
    const { layer } = make();
    await mode!.start("main", "out");
    mode!.tapCell(13, 10);
    expect(layer.querySelector(".xfer-plate.is-on")).toBeNull();
  });

  it("Bring to: every yard with monsters starts ticked, never one under attack, and every count at 0", async () => {
    const { layer, sent } = make();
    await mode!.start("main", "in");
    expect(layer.querySelector(".xfer-tray .panel__title")?.textContent).toBe("Bring to Main yard");
    // b and far (off screen) ticked; c is under attack, a is empty.
    expect([...layer.querySelectorAll<HTMLElement>(".xfer-plate.is-on")].map((p) => p.dataset["baseid"])).toEqual(["b"]);
    expect(counts(layer)).toEqual(["0/5", "0/2"]);
    expect(go(layer).disabled).toBe(true);
    expect(go(layer).textContent).toBe("Pick monsters");
    step(layer, 1, "max");
    expect(go(layer).disabled).toBe(false);
    expect(go(layer).textContent).toBe("Bring 2 home");
    click(layer, ".xfer-go");
    await flush();
    expect(sent).toEqual([[{ from: "far", to: "main", moved: { C12: 2 } }]]);
  });

  it("Bring to: unticking a yard takes its monsters off the counts, and the picks stay cut when it is ticked again", async () => {
    const { layer } = make();
    await mode!.start("main", "in");
    step(layer, 0, "max");
    expect(counts(layer)[0]).toBe("5/5");
    mode!.tapCell(12, 10);
    expect(counts(layer)).toEqual(["0/0", "0/2"]);
    expect(layer.querySelectorAll<HTMLButtonElement>(".xfer-chip")[0]!.disabled).toBe(true);
    mode!.tapCell(12, 10);
    expect(counts(layer)).toEqual(["0/5", "0/2"]);
  });

  it("Bring to an outpost: the main yard gives first", async () => {
    const { layer, sent } = make();
    await mode!.start("a", "in");
    expect(counts(layer)).toEqual(["0/65", "0/10", "0/2"]);
    step(layer, 0, "max");
    step(layer, 0, "ok");
    click(layer, ".xfer-go");
    await flush();
    expect(sent[0]).toEqual([
      { from: "main", to: "a", moved: { C1: 60 } },
      { from: "b", to: "a", moved: { C1: 5 } },
    ]);
  });

  it("the camera moving only moves the plates: the plan is not worked out again", async () => {
    const distance = vi.fn((a: ArmyYard, b: ArmyYard) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y)));
    const { layer } = make({ distance });
    await mode!.start("main", "in");
    distance.mockClear();
    for (let i = 0; i < 5; i++) mode!.place();
    expect(distance).not.toHaveBeenCalled();
    expect(layer.querySelectorAll(".xfer-plate").length).toBe(4);
  });

  it("a refused move says why, reads the yards again and stays open", async () => {
    const load = vi.fn(async () => yards());
    const { layer } = make({ load, send: async () => Promise.reject(new Error("there is not enough Monster Housing at the destination.")) });
    await mode!.start("main", "out");
    mode!.tapCell(11, 10);
    step(layer, 0, "max");
    click(layer, ".xfer-go");
    await flush();
    expect(layer.querySelector(".xfer-toast")?.textContent).toContain("not enough Monster Housing");
    expect(load).toHaveBeenCalledTimes(2);
    expect(mode!.active).toBe(true);
  });

  it("outlines the anchor and the target on the map, and clears them at the end", async () => {
    const { layer, marks } = make();
    await mode!.start("main", "out");
    mode!.tapCell(11, 10);
    expect(marks.at(-1)).toEqual([
      { col: 10, row: 10, kind: "anchor" },
      { col: 11, row: 10, kind: "on" },
    ]);
    const before = marks.length;
    mode!.tapCell(12, 10);
    expect(marks.at(-1)).toEqual([
      { col: 10, row: 10, kind: "anchor" },
      { col: 12, row: 10, kind: "on" },
    ]);
    // A count changing does not redraw the outlines.
    step(layer, 0, "more");
    expect(marks.length).toBe(before + 1);
    mode!.end();
    expect(marks.at(-1)).toBeNull();
  });

  describe("press and hold on − and + (\"Speeds up\")", () => {
    // A big stack: 1,818 Pokeys at home, size 1, and an outpost with room for 1,500 or 5,000.
    const big = (room: number) =>
      make({
        sizeOf: () => 1,
        load: async () => [
          { baseid: "main", main: true, x: 10, y: 10, capacity: 5000, attack: false, housed: { C1: 1818 } },
          { baseid: "a", main: false, x: 11, y: 10, capacity: room, attack: false, housed: {} },
        ],
      });
    const open = async (room: number) => {
      const made = big(room);
      await mode!.start("main", "out");
      mode!.tapCell(11, 10);
      click(made.layer, ".xfer-chip", 0);
      return made;
    };
    const button = (layer: HTMLElement, which: "less" | "more") =>
      layer.querySelector<HTMLButtonElement>(`.xfer-chip.is-stepping [data-step="${which}"]`)!;
    const down = (node: HTMLElement) =>
      node.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, pointerId: 1, buttons: 1 }));
    const up = () => window.dispatchEvent(new PointerEvent("pointerup", { button: 0, pointerId: 1 }));
    const picked = (layer: HTMLElement) => counts(layer)[0];

    afterEach(() => vi.useRealTimers());

    it("a tap moves exactly one, and the pointer's own click adds nothing", async () => {
      vi.useFakeTimers();
      const { layer } = await open(5000);
      const more = button(layer, "more");
      down(more);
      up();
      more.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 1 }));
      expect(picked(layer)).toBe("1/1,818");
      vi.advanceTimersByTime(3000);
      expect(picked(layer)).toBe("1/1,818");
      // The keyboard (a click with no press before it) steps one too.
      button(layer, "more").click();
      expect(picked(layer)).toBe("2/1,818");
    });

    it("held +, the same button stays under the finger through every redraw and speeds up to all 1,818 in about 3 s", async () => {
      vi.useFakeTimers();
      const { layer } = await open(5000);
      const more = button(layer, "more");
      down(more);
      vi.advanceTimersByTime(1000);
      expect(button(layer, "more")).toBe(more);
      expect(more.isConnected).toBe(true);
      const early = Number(picked(layer)!.split("/")[0]);
      expect(early).toBeGreaterThan(3);
      expect(early).toBeLessThan(20);
      vi.advanceTimersByTime(2000);
      expect(picked(layer)).not.toBe("1,818/1,818");
      vi.advanceTimersByTime(200);
      expect(picked(layer)).toBe("1,818/1,818");
      expect(more.disabled).toBe(true);
      // Stopped at the most: no timer left running while the finger is still down.
      expect(vi.getTimerCount()).toBe(0);
      up();
    });

    it("held + stops at the room left, not at the stack", async () => {
      vi.useFakeTimers();
      const { layer } = await open(1234);
      down(button(layer, "more"));
      vi.advanceTimersByTime(10_000);
      expect(picked(layer)).toBe("1,234/1,818");
      expect(button(layer, "more").disabled).toBe(true);
      up();
    });

    it("the release stops it where it is", async () => {
      vi.useFakeTimers();
      const { layer } = await open(5000);
      down(button(layer, "more"));
      vi.advanceTimersByTime(1500);
      up();
      const at = picked(layer);
      vi.advanceTimersByTime(3000);
      expect(picked(layer)).toBe(at);
      expect(vi.getTimerCount()).toBe(0);
    });

    it("held − counts down in round jumps and stops at 0", async () => {
      vi.useFakeTimers();
      const { layer } = await open(5000);
      click(layer, ".xfer-chip.is-stepping .xfer-step--max");
      expect(picked(layer)).toBe("1,818/1,818");
      down(button(layer, "less"));
      vi.advanceTimersByTime(1100);
      // Ones, then the first jump of ten lands on a round number.
      expect(Number((picked(layer) ?? "").split("/")[0]?.replace(",", "")) % 10).toBe(0);
      vi.advanceTimersByTime(10_000);
      expect(picked(layer)).toBe("0/1,818");
      expect(button(layer, "less").disabled).toBe(true);
      expect(vi.getTimerCount()).toBe(0);
      up();
    });

    it("a swipe that starts on + or a pointercancel before the delay moves none", async () => {
      vi.useFakeTimers();
      const { layer } = await open(5000);
      down(button(layer, "more"));
      window.dispatchEvent(new PointerEvent("pointercancel", { pointerId: 1 }));
      vi.advanceTimersByTime(2000);
      expect(picked(layer)).toBe("0/1,818");
      down(button(layer, "more"));
      window.dispatchEvent(new PointerEvent("pointermove", { pointerId: 1, clientX: 40, buttons: 1 }));
      up();
      vi.advanceTimersByTime(2000);
      expect(picked(layer)).toBe("0/1,818");
    });

    it("closing the stepper or ending move mode mid-hold leaves no timer running", async () => {
      vi.useFakeTimers();
      const { layer } = await open(5000);
      down(button(layer, "more"));
      vi.advanceTimersByTime(600);
      click(layer, ".xfer-chip.is-stepping .xfer-step--ok");
      const at = counts(layer)[0];
      vi.advanceTimersByTime(3000);
      expect(counts(layer)[0]).toBe(at);
      expect(vi.getTimerCount()).toBe(0);
      up();

      click(layer, ".xfer-chip", 0);
      down(button(layer, "more"));
      vi.advanceTimersByTime(600);
      const atEnd = vi.getTimerCount();
      mode!.end();
      // Only the last redraw's one-shot frame callbacks are left, and they run out.
      expect(vi.getTimerCount()).toBeLessThan(atEnd);
      vi.advanceTimersByTime(100);
      expect(vi.getTimerCount()).toBe(0);
      up();
    });

    it("keeps keyboard focus on + through the redraw a step makes", async () => {
      const { layer } = await open(5000);
      const more = button(layer, "more");
      more.focus();
      more.click();
      expect(picked(layer)).toBe("1/1,818");
      expect(document.activeElement).toBe(more);
    });
  });
});

/** Patch 10.1 #4 (owner: "Possible to make it typable?"): the open stepper's count takes typing. */
describe("typing a count", () => {
  const field = (layer: HTMLElement) => layer.querySelector<HTMLInputElement>(".xfer-chip.is-stepping .xfer-step__field")!;
  const type = (input: HTMLInputElement, text: string): void => {
    input.value = text;
    input.dispatchEvent(new Event("input", { bubbles: true }));
  };
  const key = (input: HTMLInputElement, name: string): void => {
    input.dispatchEvent(new KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true }));
  };
  /** Move from main to b (505 free), Pokeys' stepper open and its field tapped. */
  const openOn = async (nth = 0) => {
    const made = make();
    await mode!.start("main", "out");
    mode!.tapCell(12, 10);
    click(made.layer, ".xfer-chip", nth);
    const input = field(made.layer);
    input.focus();
    return { ...made, input };
  };

  it("is a number field: number pad on phones, the count in it, the most beside it", async () => {
    const { layer, input } = await openOn();
    expect(input.inputMode).toBe("numeric");
    expect(input.type).toBe("text");
    expect(input.getAttribute("aria-label")).toBe("How many Pokey");
    expect(counts(layer)[0]).toBe("0/60");
  });

  it("each digit sets the count at once, keeps the same field with the keyboard, and Go sends what was typed", async () => {
    const { layer, input, sent } = await openOn();
    type(input, "4");
    type(input, "42");
    expect(field(layer)).toBe(input);
    expect(input.isConnected).toBe(true);
    expect(document.activeElement).toBe(input);
    expect(input.value).toBe("42");
    expect(go(layer).textContent).toBe("Move 42" + "12, 10");
    // The plates follow: b's tag says what it gets.
    expect(layer.querySelector(".xfer-tag")?.textContent).toBe("+42");
    // Go straight from the field: the press lands, no extra tap.
    click(layer, ".xfer-go");
    await flush();
    expect(sent).toEqual([[{ from: "main", to: "b", moved: { C1: 42 } }]]);
  });

  it("past what there is: stops at the most there is, and says so on the /most", async () => {
    const { layer, input } = await openOn(1);
    type(input, "999");
    expect(input.value).toBe("10");
    expect(counts(layer)[1]).toBe("10/10");
    expect(input.classList.contains("is-capped")).toBe(true);
    expect(layer.querySelector(".xfer-step__most")?.classList.contains("is-capped")).toBe(true);
  });

  it("past the target's free room: stops at the most that fits, and the room left flashes", async () => {
    const { layer, input } = await openOn(1);
    // Octo-ooze is 10 a head; b has 505 free, 420 of it taken by the 60 Pokeys typed first.
    type(input, "");
    click(layer, ".xfer-step--ok");
    click(layer, ".xfer-chip", 0);
    const pokey = field(layer);
    pokey.focus();
    type(pokey, "60");
    click(layer, ".xfer-step--ok");
    click(layer, ".xfer-chip", 1);
    const octo = field(layer);
    octo.focus();
    type(octo, "50");
    // 505 - 420 = 85 left: 8 Octo-oozes, not 10 or 50, and the 60 Pokeys stay.
    expect(octo.value).toBe("8");
    expect(counts(layer)).toEqual(["60/60", "8/10"]);
    expect(layer.querySelector(".xfer-status__item")?.classList.contains("is-capped")).toBe(true);
  });

  it("letters do nothing, a paste of 1,2 or -5 keeps its digits, leading zeros go", async () => {
    const { layer, input } = await openOn();
    type(input, "1x2");
    expect(input.value).toBe("12");
    type(input, "1,5");
    expect(input.value).toBe("15");
    type(input, "-5");
    expect(input.value).toBe("5");
    type(input, "007");
    expect(input.value).toBe("7");
    type(input, "abc");
    expect(input.value).toBe("");
    expect(go(layer).textContent).toBe("Pick monsters");
  });

  it("empty or 0 is none picked; leaving the field shows 0", async () => {
    const { layer, input } = await openOn();
    type(input, "12");
    type(input, "");
    expect(go(layer).textContent).toBe("Pick monsters");
    expect(input.value).toBe("");
    input.blur();
    expect(input.value).toBe("0");
    input.focus();
    type(input, "0");
    expect(go(layer).disabled).toBe(true);
  });

  it("Enter keeps the count and closes the stepper", async () => {
    const { layer, input, options } = await openOn();
    type(input, "25");
    key(input, "Enter");
    expect(layer.querySelector(".xfer-chip.is-stepping")).toBeNull();
    expect(counts(layer)[0]).toBe("25/60");
    expect(options.onEnd).not.toHaveBeenCalled();
  });

  it("Escape puts back the count from before the typing and closes only the stepper, not move mode", async () => {
    const { layer, input, options } = await openOn();
    type(input, "8");
    key(input, "Enter");
    click(layer, ".xfer-chip", 0);
    const again = field(layer);
    again.focus();
    type(again, "55");
    key(again, "Escape");
    expect(layer.querySelector(".xfer-chip.is-stepping")).toBeNull();
    expect(counts(layer)[0]).toBe("8/60");
    expect(layer.querySelector(".xfer-tray")).not.toBeNull();
    expect(options.onEnd).not.toHaveBeenCalled();
  });

  it("− + and Max still work next to the field, and the field shows their count", async () => {
    const { layer, input } = await openOn();
    input.blur();
    click(layer, ".xfer-chip.is-stepping .xfer-step", 1);
    expect(input.value).toBe("1");
    click(layer, ".xfer-chip.is-stepping .xfer-step--max");
    expect(input.value).toBe("60");
    expect(field(layer)).toBe(input);
  });

  it("a slow frame after the first digit does not select it again (the second digit would replace it)", async () => {
    const made = make();
    await mode!.start("main", "out");
    mode!.tapCell(12, 10);
    click(made.layer, ".xfer-chip", 0);
    const input = field(made.layer);
    const select = vi.spyOn(input, "select");
    input.focus();
    expect(select).toHaveBeenCalledTimes(1);
    type(input, "3");
    await new Promise((done) => setTimeout(done, 60));
    expect(select).toHaveBeenCalledTimes(1);
  });

  it("arrow keys step one", async () => {
    const { layer, input } = await openOn();
    key(input, "ArrowUp");
    key(input, "ArrowUp");
    key(input, "ArrowDown");
    expect(counts(layer)[0]).toBe("1/60");
  });
});

/** Patch 10.1 #3 (owner: "a toggle rather than a single action"): move mode can stay on after Go. */
describe("after Go", () => {
  /** A server that really moves: the source gives, the target gets. */
  const real = (after: AfterGo) => {
    const roster = new Map(yards().map((yard) => [yard.baseid, { ...yard, housed: { ...yard.housed } }]));
    const sent: MovePair[][] = [];
    const made = make({
      after,
      load: async () => [...roster.values()].map((yard) => ({ ...yard, housed: { ...yard.housed } })),
      send: vi.fn(async (pairs: readonly MovePair[]) => {
        sent.push([...pairs]);
        for (const pair of pairs) {
          const from = roster.get(pair.from)!;
          const to = roster.get(pair.to)!;
          for (const [id, n] of Object.entries(pair.moved)) {
            from.housed = { ...from.housed, [id]: (from.housed[id] ?? 0) - n };
            to.housed = { ...to.housed, [id]: (to.housed[id] ?? 0) + n };
          }
        }
        const touched = new Set(pairs.flatMap((pair) => [pair.from, pair.to]));
        return {
          yards: [...touched].map((id) => ({ baseid: id, housed: { ...roster.get(id)!.housed }, capacity: roster.get(id)!.capacity })),
        };
      }),
    });
    return { ...made, sent };
  };
  const typeCount = (layer: HTMLElement, nth: number, n: number): void => {
    click(layer, ".xfer-chip", nth);
    const input = layer.querySelector<HTMLInputElement>(".xfer-chip.is-stepping .xfer-step__field")!;
    input.focus();
    input.value = String(n);
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  };
  const target = (layer: HTMLElement) => layer.querySelector<HTMLElement>(".xfer-plate.is-on")?.dataset["baseid"] ?? null;

  afterEach(() => vi.useRealTimers());

  it("end (today's): the result shows, then move mode ends", async () => {
    vi.useFakeTimers();
    const { layer, options } = real("end");
    await mode!.start("main", "out");
    mode!.tapCell(11, 10);
    typeCount(layer, 0, 5);
    click(layer, ".xfer-go");
    await flush();
    expect(go(layer).textContent).toBe("Moved 5");
    // Locked while the result shows.
    expect(layer.querySelector<HTMLButtonElement>("button.xfer-chip")!.disabled).toBe(true);
    vi.advanceTimersByTime(3000);
    expect(options.onEnd).toHaveBeenCalledTimes(1);
    expect(layer.querySelector(".xfer-tray")).toBeNull();
  });

  it("same (a): stays on with the same target, counts back to 0; three moves in a row", async () => {
    vi.useFakeTimers();
    const { layer, sent, options } = real("same");
    await mode!.start("main", "out");
    mode!.tapCell(11, 10);
    for (const n of [5, 6, 7]) {
      typeCount(layer, 0, n);
      click(layer, ".xfer-go");
      await flush();
      expect(target(layer)).toBe("a");
      expect(counts(layer)[0]).toBe(`0/${60 - (n === 5 ? 5 : n === 6 ? 11 : 18)}`);
      // Go says the next step at once (the toast says what moved), and nothing waits: the next pick works.
      expect(go(layer).textContent).toBe("Pick monsters");
      expect(layer.querySelector<HTMLElement>(".xfer-toast")!.hidden).toBe(false);
      expect(layer.querySelector<HTMLButtonElement>("button.xfer-chip")!.disabled).toBe(false);
    }
    expect(sent.map((pairs) => pairs[0])).toEqual([
      { from: "main", to: "a", moved: { C1: 5 } },
      { from: "main", to: "a", moved: { C1: 6 } },
      { from: "main", to: "a", moved: { C1: 7 } },
    ]);
    vi.advanceTimersByTime(10_000);
    expect(options.onEnd).not.toHaveBeenCalled();
    expect(layer.querySelector(".xfer-tray")).not.toBeNull();
    expect(go(layer).textContent).toBe("Pick monsters");
  });

  it("same (a): a target that filled up drops out", async () => {
    const { layer } = real("same");
    await mode!.start("main", "out");
    // far has 355 free: 50 Pokeys (350) leaves 5, less than one Pokey.
    mode!.tapCell(40, 40);
    typeCount(layer, 0, 50);
    click(layer, ".xfer-go");
    await flush();
    expect(target(layer)).toBeNull();
    expect(go(layer).textContent).toBe("Tap a yard");
  });

  it("next (b): stays on, the target is cleared and the counts are 0: tap the next yard", async () => {
    const { layer, sent, options } = real("next");
    await mode!.start("main", "out");
    for (const [col, n] of [[11, 4], [12, 3], [40, 2]] as const) {
      mode!.tapCell(col, col === 40 ? 40 : 10);
      typeCount(layer, 1, n);
      click(layer, ".xfer-go");
      await flush();
      expect(target(layer)).toBeNull();
      expect(counts(layer)[1]?.startsWith("0/")).toBe(true);
      mode!.tapCell(13, 13); // an empty hex: nothing happens, the move stays on
    }
    expect(sent.map((pairs) => [pairs[0]!.to, pairs[0]!.moved])).toEqual([
      ["a", { C2: 4 }],
      ["b", { C2: 3 }],
      ["far", { C2: 2 }],
    ]);
    expect(counts(layer)[1]).toBe("0/1");
    expect(options.onEnd).not.toHaveBeenCalled();
  });

  it("repeat (c): the target is cleared but the counts stay, so the next yard gets the same", async () => {
    const { layer, sent } = real("repeat");
    await mode!.start("main", "out");
    mode!.tapCell(11, 10);
    typeCount(layer, 1, 4);
    click(layer, ".xfer-go");
    await flush();
    expect(target(layer)).toBeNull();
    expect(counts(layer)[1]).toBe("4/6");
    expect(go(layer).textContent).toBe("Tap a yard");
    expect(layer.querySelector<HTMLElement>(".xfer-toast")!.hidden).toBe(false);
    mode!.tapCell(12, 10);
    // The next move has begun: the last one's toast steps aside.
    expect(layer.querySelector<HTMLElement>(".xfer-toast")!.hidden).toBe(true);
    expect(go(layer).textContent).toBe("Move 4" + "12, 10");
    click(layer, ".xfer-go");
    await flush();
    // Only 2 Octo-oozes left: the third time the count is cut to them.
    expect(counts(layer)[1]).toBe("2/2");
    mode!.tapCell(11, 10);
    click(layer, ".xfer-go");
    await flush();
    expect(sent.map((pairs) => [pairs[0]!.to, pairs[0]!.moved])).toEqual([
      ["a", { C2: 4 }],
      ["b", { C2: 4 }],
      ["a", { C2: 2 }],
    ]);
  });

  it("Bring to keeps its ticked yards; next resets the counts", async () => {
    const { layer, sent } = real("next");
    await mode!.start("a", "in");
    const ticked = () => [...layer.querySelectorAll<HTMLElement>(".xfer-plate.is-on")].map((plate) => plate.dataset["baseid"]).sort();
    const before = ticked();
    typeCount(layer, 0, 3);
    click(layer, ".xfer-go");
    await flush();
    expect(sent.length).toBe(1);
    expect(ticked()).toEqual(before);
    expect(counts(layer)[0]?.startsWith("0/")).toBe(true);
  });
});

describe("afterGoFrom and typedDigits", () => {
  it("reads ?xferMode=a|b|c and nothing else", () => {
    expect(afterGoFrom("?xferMode=a")).toBe("same");
    expect(afterGoFrom("?skin=auto&xferMode=b")).toBe("next");
    expect(afterGoFrom("?xferMode=c")).toBe("repeat");
    expect(afterGoFrom("?xferMode=z")).toBeNull();
    expect(afterGoFrom("")).toBeNull();
  });

  it("keeps digits only, without leading zeros, at most 7", () => {
    expect(typedDigits("1,818")).toBe("1818");
    expect(typedDigits("00")).toBe("0");
    expect(typedDigits("12345678")).toBe("1234567");
    expect(typedDigits("e5")).toBe("5");
  });
});
