// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { helpedNote } from "./HelpedNote";

afterEach(() => {
  document.body.replaceChildren();
});

describe("the \"who helped\" note (patch 11.9)", () => {
  it("shows one line a help and closes on OK", () => {
    const host = document.createElement("div");
    document.body.append(host);
    const closed = vi.fn();
    helpedNote(host, ["Shiro helped on Drift 3 (+34%)", "Kuro helped on Drift 3 (+21%)"], closed);
    expect(document.querySelector(".wl-helped-note .panel__title")!.textContent).toBe("Friends helped");
    expect([...document.querySelectorAll(".wl-helped-note__line")].map((line) => line.textContent)).toEqual([
      "Shiro helped on Drift 3 (+34%)",
      "Kuro helped on Drift 3 (+21%)",
    ]);
    (document.querySelector(".wl-helped-note__ok") as HTMLButtonElement).click();
    expect(document.querySelector(".wl-helped-note")).toBeNull();
    expect(closed).toHaveBeenCalledTimes(1);
  });

  it("thanks the helper in the same note (patch 11.10)", () => {
    const host = document.createElement("div");
    document.body.append(host);
    helpedNote(host, ["Your help on uwupeasant's Gate 2 did +34%"], undefined, "thanks");
    expect(document.querySelector(".wl-helped-note--thanks .panel__title")!.textContent).toBe("Thanks for helping");
    expect(document.querySelector(".wl-helped-note__lead")!.textContent).toBe("Thank you for answering the call for help:");
    expect(document.querySelector(".wl-helped-note__line")!.textContent).toBe("Your help on uwupeasant's Gate 2 did +34%");
    (document.querySelector(".wl-helped-note__ok") as HTMLButtonElement).click();
    expect(document.querySelector(".wl-helped-note")).toBeNull();
  });
});
