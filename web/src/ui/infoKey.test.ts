// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { infoKey } from "./infoKey";
import { hideWhy } from "./yard/whyBubble";

afterEach(() => {
  hideWhy();
  document.body.replaceChildren();
});

describe("infoKey", () => {
  it("shows the current line in the bubble on a tap", () => {
    let line = "First words.";
    const key = infoKey(() => line, "World chat");
    document.body.append(key);
    expect(key.getAttribute("aria-label")).toBe("About World chat");
    key.click();
    expect(document.querySelector(".why-bubble")?.textContent).toBe("First words.");
    line = "Changed words.";
    key.click();
    expect(document.querySelector(".why-bubble")?.textContent).toBe("Changed words.");
  });

  it("shows nothing for an empty line", () => {
    const key = infoKey(() => "  ", "Nothing");
    document.body.append(key);
    key.click();
    expect(document.querySelector(".why-bubble")).toBeNull();
  });

  it("inside a label: adds no words to the switch's name, and its tap does not flip the switch", () => {
    const label = document.createElement("label");
    const box = document.createElement("input");
    box.type = "checkbox";
    const words = document.createElement("span");
    words.textContent = "Screen shake";
    const key = infoKey(() => "The screen jolts on big hits.", "Screen shake", true);
    label.append(box, words, key);
    document.body.append(label);
    expect(label.textContent).toBe("Screen shake");
    expect(key.getAttribute("aria-hidden")).toBe("true");
    key.click();
    expect(box.checked).toBe(false);
    expect(document.querySelector(".why-bubble")?.textContent).toBe("The screen jolts on big hits.");
  });
});
