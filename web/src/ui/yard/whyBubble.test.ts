// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { hideWhy, whyWrap, WHY_SHOW_MS } from "./whyBubble";

const button = (disabled: boolean, title = ""): HTMLButtonElement => {
  const one = document.createElement("button");
  one.disabled = disabled;
  one.title = title;
  return one;
};

afterEach(() => {
  hideWhy();
  document.body.replaceChildren();
  vi.useRealTimers();
});

describe("whyWrap: a greyed button says why on a tap (desk win-layout1)", () => {
  it("shows the disabled button's reason in one bubble, which goes after a few seconds", () => {
    vi.useFakeTimers();
    const wrap = whyWrap(button(true, "Repair first."));
    document.body.append(wrap);
    wrap.click();
    wrap.click();
    const bubbles = document.querySelectorAll(".why-bubble");
    expect(bubbles).toHaveLength(1);
    expect(bubbles[0]?.textContent).toBe("Repair first.");
    expect(bubbles[0]?.getAttribute("role")).toBe("status");
    vi.advanceTimersByTime(WHY_SHOW_MS + 1);
    expect(document.querySelector(".why-bubble")).toBeNull();
  });

  it("says nothing for a button that works, or one with no reason", () => {
    const live = button(false, "Upgrade");
    const onClick = vi.fn();
    live.addEventListener("click", onClick);
    const quiet = button(true);
    document.body.append(whyWrap(live), whyWrap(quiet));
    live.click();
    quiet.parentElement!.click();
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(document.querySelector(".why-bubble")).toBeNull();
  });

  it("closes on the next press anywhere", () => {
    vi.useFakeTimers();
    const wrap = whyWrap(button(true, "Take the monsters out of this hatchery first."));
    document.body.append(wrap);
    wrap.click();
    vi.advanceTimersByTime(1);
    document.body.dispatchEvent(new Event("pointerdown", { bubbles: true }));
    expect(document.querySelector(".why-bubble")).toBeNull();
  });
});
