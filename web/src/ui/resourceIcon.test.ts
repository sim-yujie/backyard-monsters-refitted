// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { classicLook, setClassicLook } from "../game/classicLook";
import { formatCompact } from "./format";
import {
  costAmounts,
  iconStyle,
  resourceAmount,
  paintedIconUrl,
  resourceIcon,
  resourceKeyOf,
  spokenText,
} from "./resourceIcon";

/** The one helper every amount on screen is drawn with (#93). */

describe("resource icons", () => {
  it("draws the painted icons whole and centred, in the box every layout was made for", () => {
    const twigs = iconStyle("r1");
    expect(twigs.backgroundImage).toBe('url("/ui/resicons/modern/twigs.webp")');
    expect(twigs.backgroundSize).toBe("contain");
    expect(twigs.backgroundPosition).toBe("50% 50%");
    // 256 x 168 files: twice the 128 x 84 box of the piles they replaced.
    expect(twigs.aspectRatio).toBe("256 / 168");

    const files = (["r2", "r3", "r4"] as const).map((key) => iconStyle(key).backgroundImage);
    expect(files).toEqual([
      'url("/ui/resicons/modern/pebbles.webp")',
      'url("/ui/resicons/modern/putty.webp")',
      'url("/ui/resicons/modern/goo.webp")',
    ]);
    for (const key of ["r2", "r3", "r4"] as const) {
      expect(iconStyle(key).backgroundSize).toBe(twigs.backgroundSize);
      expect(iconStyle(key).aspectRatio).toBe(twigs.aspectRatio);
    }

    const shiny = iconStyle("shiny");
    expect(shiny.backgroundImage).toBe('url("/assets/alliances/shiny-icon.png")');
    expect(shiny.backgroundSize).toBe("contain");
    expect(shiny.backgroundPosition).toBe("50% 50%");
  });

  it("keeps the word as the icon's accessible name and tooltip", () => {
    const icon = resourceIcon("r2");
    expect(icon.getAttribute("role")).toBe("img");
    expect(icon.getAttribute("aria-label")).toBe("Pebbles");
    expect(icon.title).toBe("Pebbles");
    expect(icon.textContent).toBe("");

    const quiet = resourceIcon("r2", { tooltip: false });
    expect(quiet.getAttribute("aria-label")).toBe("Pebbles");
    expect(quiet.title).toBe("");

    const decorative = resourceIcon("r2", { decorative: true });
    expect(decorative.getAttribute("aria-hidden")).toBe("true");
    expect(decorative.getAttribute("role")).toBeNull();
    expect(decorative.title).toBe("");
  });

  it("pairs an icon with an amount, and reads out as the name then the amount", () => {
    const amount = resourceAmount("r4", "12.5K", { className: "extra" });
    expect(amount.className).toBe("res-amount extra");
    expect(amount.dataset["resource"]).toBe("r4");
    expect(amount.textContent).toBe("12.5K");
    expect(spokenText(amount)).toBe("Goo 12.5K");
  });

  it("spells a number in full unless the caller opts into short (#134)", () => {
    expect(resourceAmount("r1", 15_000_000).textContent).toBe("15,000,000");
    expect(resourceAmount("r1", 15_000_000, { compact: true }).textContent).toBe("15.0M");
    expect(resourceAmount("r1", 999.9).textContent).toBe("999");
  });

  it("spells a cost without the resources it does not need, or not at all", () => {
    const cost = costAmounts({ r1: 10_000, r2: 0, r3: 2_500, r4: 0 })!;
    expect(spokenText(cost)).toBe("Twigs 10,000 Putty 2,500");
    expect(cost.querySelectorAll(".res-icon")).toHaveLength(2);
    expect(costAmounts({ r1: 0, r2: 0, r3: 0, r4: 0 })).toBeNull();
    expect(costAmounts({})).toBeNull();
    expect(spokenText(costAmounts({ r1: 1_234 })!)).toBe("Twigs 1,234");
    expect(spokenText(costAmounts({ r1: 1_234_567 }, formatCompact)!)).toBe("Twigs 1.2M");
  });

  it("lets a cost row wrap between its pairs, not inside one", () => {
    const cost = costAmounts({ r1: 13_200_000, r2: 13_200_000, r3: 6_600_000 })!;
    expect([...cost.children].map((child) => child.tagName)).toEqual(["SPAN", "WBR", "SPAN", "WBR", "SPAN"]);
    expect(cost.textContent).toBe("13,200,00013,200,0006,600,000");
  });

  it("maps a bomb's resource number onto its key", () => {
    expect([1, 2, 3].map(resourceKeyOf)).toEqual(["r1", "r2", "r3"]);
  });

  it("reads text around icons, and skips anything hidden from a screen reader", () => {
    const line = document.createElement("p");
    const hidden = document.createElement("span");
    hidden.setAttribute("aria-hidden", "true");
    hidden.textContent = "nope";
    line.append("Short ", resourceIcon("r1"), "5.0M", hidden, ".");
    expect(spokenText(line)).toBe("Short Twigs 5.0M.");
  });

  it("signs loot taken red and loot won green, the word said for the sign (owner, 28 Oct)", () => {
    const taken = resourceAmount("r1", 1234, { change: "loss" });
    expect(taken.classList).toContain("res-amount--loss");
    expect(taken.dataset["change"]).toBe("loss");
    expect(taken.querySelector(".res-amount__value")?.textContent).toBe("−1,234");
    expect(spokenText(taken)).toBe("Twigs 1,234 lost");

    const won = resourceAmount("r3", 1_500_000, { change: "gain", compact: true });
    expect(won.classList).toContain("res-amount--gain");
    expect(won.querySelector(".res-amount__value")?.textContent).toBe("+1.5M");
    expect(spokenText(won)).toBe("Putty 1.5M gained");

    // A negative number or an already signed string is the same amount lost.
    expect(resourceAmount("r2", -300, { change: "loss" }).querySelector(".res-amount__value")?.textContent).toBe(
      "−300",
    );
    expect(spokenText(resourceAmount("r2", "-300", { change: "loss" }))).toBe("Pebbles 300 lost");
  });
});

/** Two painted sets, Modern and Classic, following the Look switch (owner, 16 Dec 2026). */
describe("the painted icons in each look", () => {
  const before = classicLook();
  afterEach(() => setClassicLook(before));

  it("draws the Classic set with the Classic look and the Modern set without it", () => {
    setClassicLook(true);
    expect(iconStyle("r4").backgroundImage).toBe('url("/ui/resicons/classic/goo.webp")');
    expect(resourceIcon("r2").style.backgroundImage).toBe('url("/ui/resicons/classic/pebbles.webp")');
    setClassicLook(false);
    expect(iconStyle("r4").backgroundImage).toBe('url("/ui/resicons/modern/goo.webp")');
  });

  it("names one file per look and resource", () => {
    expect(paintedIconUrl("r1", false)).toBe("/ui/resicons/modern/twigs.webp");
    expect(paintedIconUrl("r3", true)).toBe("/ui/resicons/classic/putty.webp");
  });
});
