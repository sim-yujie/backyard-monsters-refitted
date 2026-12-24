// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { GiftLetter } from "./GiftLetter";

/** The Christmas present's letter (beta 13), as the DOM shows it. */

afterEach(() => document.body.replaceChildren());

const open = () => {
  const actions = { onUnwrap: vi.fn(), onClose: vi.fn() };
  const letter = new GiftLetter("Bob", "Moloch", "/assets/x.png", actions).mount(document.body);
  const node = document.querySelector(".gift-letter")!;
  return { actions, letter, node, unwrap: node.querySelector<HTMLButtonElement>(".gift-letter__unwrap")! };
};

describe("GiftLetter", () => {
  it("says the owner's words, with one button and the X", () => {
    const { node } = open();
    expect(node.querySelector(".gift-letter__body")!.textContent).toBe(
      "Dear Bob, here's a Christmas Present from us. Merry Christmas from the Moloch tribe",
    );
    const labels = [...node.querySelectorAll("button")].map((one) => one.getAttribute("aria-label") ?? one.textContent);
    expect(labels).toHaveLength(2);
    expect(labels).toContain("Unwrap now");
    expect(labels.some((label) => label?.startsWith("Close"))).toBe(true);
  });

  it("unwraps once, however often it is pressed", () => {
    const { actions, unwrap } = open();
    unwrap.click();
    unwrap.click();
    expect(actions.onUnwrap).toHaveBeenCalledTimes(1);
  });

  it("the X closes it and unwraps nothing", () => {
    const { actions, node } = open();
    node.querySelector<HTMLButtonElement>('[aria-label^="Close"]')!.click();
    expect(actions.onClose).toHaveBeenCalledTimes(1);
    expect(actions.onUnwrap).not.toHaveBeenCalled();
    expect(document.querySelector(".gift-letter")).toBeNull();
  });
});
