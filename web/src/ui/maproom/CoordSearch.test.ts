// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { CoordSearch, parseCoordPair, readCoords } from "./CoordSearch";

/** Go to X and Y in the Find panel (owner, 31 Dec 2026). */

const make = () => {
  const onGo = vi.fn();
  const { element } = new CoordSearch(onGo);
  const [x, y] = [...element.querySelectorAll("input")] as [HTMLInputElement, HTMLInputElement];
  const problem = element.querySelector<HTMLElement>(".map-goto__problem")!;
  const go = () => element.dispatchEvent(new Event("submit", { cancelable: true, bubbles: true }));
  const paste = (into: HTMLInputElement, text: string) => {
    const event = new Event("paste", { cancelable: true, bubbles: true });
    Object.assign(event, { clipboardData: { getData: () => text } });
    into.dispatchEvent(event);
    return event;
  };
  return { onGo, x, y, problem, go, paste };
};

describe("parseCoordPair", () => {
  it.each(["123, 456", "123,456", "123 456", "123x456", "123 X 456", "(123, 456)", " X: 123 Y: 456 ", "123-456"])(
    "reads %s",
    (text) => expect(parseCoordPair(text)).toEqual({ x: "123", y: "456" }),
  );
  it.each(["123", "", "hello", "1 2 3", "-5, 10", "5, -10"])("leaves %s alone", (text) =>
    expect(parseCoordPair(text)).toBeNull(),
  );
});

describe("readCoords", () => {
  it("takes the whole world, edges included", () => {
    expect(readCoords("0", "799")).toEqual({ cell: { x: 0, y: 799 } });
    expect(readCoords(" 12 ", "007")).toEqual({ cell: { x: 12, y: 7 } });
  });
  it("says what is wrong with an empty or out-of-range box", () => {
    expect(readCoords("12", "")).toEqual({ problem: "Type both X and Y." });
    for (const [x, y] of [["800", "1"], ["1", "-1"], ["1.5", "2"], ["a", "2"]] as const) {
      expect(readCoords(x, y)).toEqual({ problem: "X and Y go from 0 to 799." });
    }
  });
});

describe("CoordSearch", () => {
  it("goes to the two numbers", () => {
    const { x, y, go, onGo, problem } = make();
    x.value = "240";
    y.value = "209";
    go();
    expect(onGo).toHaveBeenCalledExactlyOnceWith(240, 209);
    expect(problem.hidden).toBe(true);
  });

  it("does not go when a box is empty or out of range, says why, and forgets it on the next edit", () => {
    const { x, y, go, onGo, problem } = make();
    go();
    expect(problem.textContent).toBe("Type both X and Y.");
    x.value = "900";
    y.value = "1";
    go();
    expect(problem.textContent).toBe("X and Y go from 0 to 799.");
    expect([x, y].map((box) => box.getAttribute("aria-invalid"))).toContain("true");
    expect(onGo).not.toHaveBeenCalled();
    x.dispatchEvent(new InputEvent("input", { inputType: "insertText" }));
    expect(problem.hidden).toBe(true);
  });

  it("a pasted pair fills both boxes from either one; a single number pastes as usual", () => {
    const { x, y, paste } = make();
    expect(paste(y, "123x456").defaultPrevented).toBe(true);
    expect([x.value, y.value]).toEqual(["123", "456"]);
    expect(paste(x, "7").defaultPrevented).toBe(false);
  });

  it("a pair that lands in one box still goes there", () => {
    const { x, y, go, onGo } = make();
    x.value = "12 34";
    x.dispatchEvent(new InputEvent("input", { inputType: "insertText" }));
    expect(x.value).toBe("12 34");
    go();
    expect(onGo).toHaveBeenCalledWith(12, 34);
    expect([x.value, y.value]).toEqual(["12", "34"]);
  });

  it("brings up a number keyboard", () => {
    const { x, y } = make();
    expect([x.inputMode, y.inputMode]).toEqual(["numeric", "numeric"]);
  });
});
