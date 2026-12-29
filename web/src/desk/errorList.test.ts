// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { errorList, fileName, groupErrors, reportErrors } from "./errorList";

const module = (file: string) => ({ message: `Unhandled rejection: TypeError: Failed to fetch dynamically imported module: http://localhost:5173/src/ui/attack/${file}.ts?t=1797551427740`, lastSeen: "2026-12-18T00:17:25Z", gameVersion: "2.0.0-beta.11.10", screen: "yard" });

describe("the error list", () => {
  it("one failure on several files is one item, with the files as short names", () => {
    const groups = groupErrors([module("smartMovePreview"), module("autoAttackResultPreview"), module("smartMovePreview")]);
    expect(groups).toHaveLength(1);
    expect(groups[0]).toMatchObject({ title: "A part of the game did not load", parts: [{ name: "smartMovePreview", times: 2 }, { name: "autoAttackResultPreview", times: 1 }] });
  });
  it("two unknown faults stay two items, each with its own words", () => {
    const groups = groupErrors([{ message: "TypeError: x is null" }, { message: "RangeError: bad" }, { message: "Uncaught TypeError: x is null" }]);
    expect(groups.map(({ note, errors }) => [note, errors.length])).toEqual([["TypeError: x is null", 2], ["RangeError: bad", 1]]);
  });
  it("names a file without its address and build mark", () => {
    expect(fileName("https://play.example.com/static/gameScenes-DCiCo8ok.css:1:2")).toBe("gameScenes");
    expect(fileName("Script error.")).toBeNull();
  });
  it("reads a report's own lines", () => {
    expect(reportErrors(["19:37:50 error: ResizeObserver loop completed. (https://play.example.com/:0:0)", "odd line"])).toEqual([
      { message: "ResizeObserver loop completed.", place: "https://play.example.com/:0:0", clock: "19:37:50" },
      { message: "odd line" },
    ]);
  });
  it("shows no address outside the folded exact text, and draws an error as text", () => {
    const list = errorList([module("smartMovePreview"), { message: "<img src=x>" }]);
    expect(list.querySelector("img")).toBeNull();
    for (const fold of list.querySelectorAll("details")) {
      expect(fold.open).toBe(false);
      fold.remove();
    }
    expect(list.textContent).not.toContain("http");
    expect(list.textContent).toContain("version beta.11.10");
  });
});
