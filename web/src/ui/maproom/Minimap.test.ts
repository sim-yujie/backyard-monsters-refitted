// @vitest-environment jsdom
import { beforeAll, describe, expect, it, vi } from "vitest";
import { cellNumber } from "@/game/maproom/rules/sightCells";
import { Minimap, litShare } from "./Minimap";

/**
 * The world map in Find works from the keyboard too (issue #153): focus puts
 * a marker on the viewport's centre, the arrow keys move it (Shift for bigger
 * steps), and Enter or Space jumps there.
 */

beforeAll(() => {
  // jsdom has no canvas: a context that draws nothing.
  const context = new Proxy({}, { get: () => () => undefined, set: () => true });
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(context as never);
});

const make = () => {
  const onJump = vi.fn();
  const minimap = new Minimap({ onJump }).mount(document.body);
  minimap.setViewport({ minCol: 230, maxCol: 250, minRow: 200, maxRow: 214 });
  return { minimap, onJump, element: minimap.element };
};

const press = (element: HTMLElement, key: string, shiftKey = false): KeyboardEvent => {
  const event = new KeyboardEvent("keydown", { key, shiftKey, bubbles: true, cancelable: true });
  element.dispatchEvent(event);
  return event;
};

describe("Minimap from the keyboard (#153)", () => {
  it("wraps the marker over a Dominion seam and jumps to the real cell", () => {
    const onJump = vi.fn();
    const minimap = new Minimap({ onJump, worldSize: 32 }).mount(document.body);
    minimap.setViewport({ minCol: 30, maxCol: 32, minRow: -1, maxRow: 1 });
    minimap.element.focus();
    press(minimap.element, "ArrowRight");
    press(minimap.element, "ArrowUp");
    press(minimap.element, "Enter");
    expect(onJump).toHaveBeenCalledWith({ col: 0, row: 31 });
    minimap.destroy();
  });

  it("jumps to the viewport's centre on Enter when the marker has not moved", () => {
    const { element, onJump, minimap } = make();
    element.focus();
    press(element, "Enter");
    expect(onJump).toHaveBeenCalledWith({ col: 240, row: 207 });
    minimap.destroy();
  });

  it("moves the marker ten cells an arrow, fifty with Shift, and jumps there on Space", () => {
    const { element, onJump, minimap } = make();
    element.focus();
    press(element, "ArrowRight");
    press(element, "ArrowRight");
    press(element, "ArrowUp", true);
    const space = press(element, " ");
    expect(onJump).toHaveBeenCalledWith({ col: 260, row: 157 });
    // Space would otherwise scroll the Find panel.
    expect(space.defaultPrevented).toBe(true);
    expect(element.getAttribute("aria-label")).toContain("Marker at 260, 157.");
    minimap.destroy();
  });

  it("goes round the world's edge with the marker", () => {
    const { element, onJump, minimap } = make();
    element.focus();
    for (let step = 0; step < 5; step++) press(element, "ArrowLeft", true);
    press(element, "Enter");
    expect(onJump).toHaveBeenCalledWith({ col: 790, row: 207 });
    minimap.destroy();
  });

  it("starts again from the viewport when focus comes back", () => {
    const { element, onJump, minimap } = make();
    element.focus();
    press(element, "ArrowDown");
    element.blur();
    expect(element.getAttribute("aria-label")).not.toContain("Marker at");
    element.focus();
    press(element, "Enter");
    expect(onJump).toHaveBeenCalledWith({ col: 240, row: 207 });
    minimap.destroy();
  });

  it("leaves other keys alone", () => {
    const { element, onJump, minimap } = make();
    element.focus();
    const tab = press(element, "Tab");
    expect(tab.defaultPrevented).toBe(false);
    expect(onJump).not.toHaveBeenCalled();
    minimap.destroy();
  });
});

describe("sight, outposts and attackers (#331)", () => {
  it("draws the viewer's sight circles, outpost dots and attacker dots without throwing", () => {
    const { minimap } = make();
    expect(() => {
      minimap.setSight([{ x: 240, y: 207, reach: 4, kind: "own" }], null);
      minimap.setOutposts([{ col: 260, row: 220 }]);
      minimap.setAttackers([{ col: 400, row: 400 }]);
      minimap.draw();
    }).not.toThrow();
    minimap.destroy();
  });
});

describe("the alliance's ground on the minimap", () => {
  it("is as solid in each pixel as the share of its cells that are lit", () => {
    const cells = new Uint8Array(800 * 800);
    for (let x = 400; x < 500; x++) for (let y = 0; y < 100; y++) cells[cellNumber(x, y)] = 1;
    cells[cellNumber(0, 700)] = 1;
    const share = litShare(cells, 8);
    expect(share[4]).toBe(1); // column 4, row 0
    expect(share[7 * 8]).toBeCloseTo(1 / 10_000); // column 0, row 7
    expect(share.filter((one) => one > 0)).toHaveLength(2);
  });
});

describe("Minimap view box with the tilted map (MR2 look plan step 4)", () => {
  /** A context that writes down the calls that draw lines. */
  const recording = () => {
    const calls: string[] = [];
    const context = new Proxy(
      {},
      {
        get: (_target, name) => (...args: number[]) => {
          if (["moveTo", "lineTo", "strokeRect", "closePath"].includes(String(name))) {
            calls.push(`${String(name)}(${args.map((n) => Math.round(n * 10) / 10).join(",")})`);
          }
        },
        set: () => true,
      },
    );
    vi.mocked(HTMLCanvasElement.prototype.getContext).mockReturnValueOnce(context as never);
    return calls;
  };

  it("draws the trapezoid instead of the rectangle while one is set, and the rectangle again after", () => {
    const calls = recording();
    const minimap = new Minimap({ onJump: () => {} }).mount(document.body);
    minimap.setViewport({ minCol: 100, maxCol: 300, minRow: 100, maxRow: 200 });
    minimap.setViewShape([
      { col: 100, row: 100 },
      { col: 300, row: 100 },
      { col: 250, row: 200 },
      { col: 150, row: 200 },
    ]);
    calls.length = 0;
    minimap.draw();
    // 176 px for 800 cells: 0.22 px a cell.
    expect(calls).toContain("moveTo(22,22)");
    expect(calls).toContain("lineTo(66,22)");
    expect(calls).toContain("lineTo(55,44)");
    expect(calls).toContain("lineTo(33,44)");
    expect(calls).toContain("closePath()");
    // Only the minimap's own frame is a rectangle now.
    expect(calls.filter((call) => call.startsWith("strokeRect"))).toHaveLength(1);

    minimap.setViewShape(null);
    calls.length = 0;
    minimap.draw();
    expect(calls.filter((call) => call.startsWith("strokeRect"))).toHaveLength(2);
    expect(calls.some((call) => call.startsWith("lineTo"))).toBe(false);
    minimap.destroy();
  });

  it("shows the box in two parts at an edge and four at a corner, tilted or flat", () => {
    const calls = recording();
    const minimap = new Minimap({ onJump: () => {} }).mount(document.body);
    const frame = "strokeRect(0.5,0.5,175,175)";
    const draw = (): string[] => {
      calls.length = 0;
      minimap.draw();
      return calls.filter((call) => call !== frame);
    };
    minimap.setViewport({ minCol: -100, maxCol: 99, minRow: 300, maxRow: 399 });
    expect(draw()).toEqual(["strokeRect(154,66,44,22)", "strokeRect(-22,66,44,22)"]);
    minimap.setViewport({ minCol: 700, maxCol: 899, minRow: 750, maxRow: 849 });
    expect(draw()).toHaveLength(4);

    minimap.setViewShape([
      { col: -100, row: -50 },
      { col: 100, row: -50 },
      { col: 50, row: 50 },
      { col: -50, row: 50 },
    ]);
    const starts = draw().filter((call) => call.startsWith("moveTo"));
    expect(starts).toEqual(["moveTo(154,165)", "moveTo(154,-11)", "moveTo(-22,165)", "moveTo(-22,-11)"]);
    minimap.destroy();
  });

  it("jumps to the real cell in the middle of a view across the edge", () => {
    const { element, onJump, minimap } = make();
    minimap.setViewport({ minCol: -21, maxCol: 9, minRow: 790, maxRow: 820 });
    element.focus();
    press(element, "Enter");
    expect(onJump).toHaveBeenCalledWith({ col: 794, row: 5 });
    minimap.destroy();
  });
});
