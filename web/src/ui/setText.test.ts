// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { setText } from "./setText";

describe("setText", () => {
  it("changes the one text node in place", () => {
    const span = document.createElement("span");
    span.textContent = "38.8K";
    const node = span.firstChild;
    setText(span, "38.9K");
    expect(span.textContent).toBe("38.9K");
    expect(span.firstChild).toBe(node);
  });

  it("leaves the same words alone", () => {
    const span = document.createElement("span");
    span.textContent = "12";
    const node = span.firstChild as Text;
    setText(span, "12");
    expect(span.firstChild).toBe(node);
    expect(node.data).toBe("12");
  });

  it("replaces anything else with the words", () => {
    const span = document.createElement("span");
    span.append(document.createElement("b"), "x");
    setText(span, "y");
    expect(span.childNodes).toHaveLength(1);
    expect(span.textContent).toBe("y");
    const empty = document.createElement("span");
    setText(empty, "z");
    expect(empty.textContent).toBe("z");
  });

  it("empties an element when given no words", () => {
    const span = document.createElement("span");
    span.textContent = "5";
    setText(span, "");
    expect(span.textContent).toBe("");
  });
});
