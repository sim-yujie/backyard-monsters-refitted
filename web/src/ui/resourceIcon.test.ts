// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { formatCompact } from "./format";
import {
  costAmounts,
  iconStyle,
  resourceAmount,
  resourceIcon,
  resIconTrialFrom,
  resIconTrialUrl,
  resourceKeyOf,
  spokenText,
} from "./resourceIcon";

/** The one helper every amount on screen is drawn with (#93). */

describe("resource icons", () => {
  it("shows each pile's full width, trims the empty rows, and shows the shiny coins whole", () => {
    const twigs = iconStyle("r1");
    expect(twigs.backgroundImage).toBe('url("/assets/popups/resourcetwigs.png")');
    // 128 x 128 image, 128 x 84 band at (0, 22).
    expect(twigs.backgroundSize).toBe("100% 152.381%");
    expect(twigs.backgroundPosition).toBe("0% 50%");
    expect(twigs.aspectRatio).toBe("128 / 84");

    const shiny = iconStyle("shiny");
    expect(shiny.backgroundImage).toBe('url("/assets/alliances/shiny-icon.png")');
    expect(shiny.backgroundSize).toBe("100% 100%");
    expect(shiny.backgroundPosition).toBe("0% 0%");

    // One band for all four, so the piles are drawn at the same scale.
    for (const key of ["r2", "r3", "r4"] as const) {
      const style = iconStyle(key);
      expect(style.backgroundImage).toMatch(/^url\("\/assets\/popups\/resource[a-z]+\.png"\)$/);
      expect(style.backgroundSize).toBe(twigs.backgroundSize);
      expect(style.backgroundPosition).toBe(twigs.backgroundPosition);
      expect(style.aspectRatio).toBe(twigs.aspectRatio);
    }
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

/** Trial only (res-icons round 1): `?resicons=1|2|3` picks a new painted set. */
describe("resource icon trial switch", () => {
  it("takes 1, 2 or 3 and nothing else", () => {
    expect(resIconTrialFrom("?resicons=2")).toBe("2");
    expect(resIconTrialFrom("?hud=new&resicons=3")).toBe("3");
    expect(resIconTrialFrom("")).toBeNull();
    expect(resIconTrialFrom("?resicons=4")).toBeNull();
    expect(resIconTrialFrom("?resicons=")).toBeNull();
  });

  it("names one file per set, look and resource", () => {
    expect(resIconTrialUrl("1", false, "r1")).toBe("/ui/resicons/d1-modern-r1.webp");
    expect(resIconTrialUrl("3", true, "r4")).toBe("/ui/resicons/d3-classic-r4.webp");
  });

  it("keeps today's piles when no set is asked", () => {
    expect(iconStyle("r3").backgroundImage).toBe('url("/assets/popups/resourceputty.png")');
  });
});
