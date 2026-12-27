// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";

import { setClassicLook } from "@/game/classicLook";
import { BRUKKARG_INTRO_BUTTON, BRUKKARG_INTRO_LINES, brukkargIntroPopup } from "./BrukkargIntro";
import { scoreSum } from "./yardEventUi";

describe("Brukkarg War's arrival (beta 12, astra direction 1)", () => {
  afterEach(() => {
    document.body.replaceChildren();
    setClassicLook(false);
  });

  it("shows Brukkarg in the player's look, its short lines and one button", () => {
    const host = document.createElement("div");
    document.body.append(host);
    brukkargIntroPopup(() => undefined, () => undefined).mount(host);
    const picture = host.querySelector<HTMLImageElement>(".bruk-intro__portrait");
    expect(picture?.getAttribute("src")).toMatch(/tribes\/brukkarg-mound-modern\.webp$/);
    expect([...host.querySelectorAll(".bruk-intro__line")].map((line) => line.textContent)).toEqual([...BRUKKARG_INTRO_LINES]);
    expect(host.querySelectorAll(".bruk-intro__actions button")).toHaveLength(1);
    expect(host.querySelector(".bruk-intro__view")?.textContent).toBe(BRUKKARG_INTRO_BUTTON);
    expect(BRUKKARG_INTRO_LINES.join(" ")).toMatch(/25 waves.*catapult.*5 yards.*90% damage/);
    // Owner, 13 Dec: no ranking in the intro (the event's card and board keep it).
    expect(host.textContent).not.toMatch(/rank|point|score/i);
  });

  it("uses the Classic painting in the Classic look", () => {
    setClassicLook(true);
    const host = document.createElement("div");
    document.body.append(host);
    brukkargIntroPopup(() => undefined, () => undefined).mount(host);
    expect(host.querySelector(".bruk-intro__portrait")?.getAttribute("src")).toMatch(/tribes\/brukkarg-mound-classic\.webp$/);
  });

  it("View event closes it (marking it seen) and opens the event; the X only closes", () => {
    const host = document.createElement("div");
    document.body.append(host);
    const onView = vi.fn();
    const onClose = vi.fn();
    brukkargIntroPopup(onView, onClose).mount(host);
    host.querySelector<HTMLButtonElement>(".bruk-intro__view")!.click();
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onView).toHaveBeenCalledTimes(1);

    const onView2 = vi.fn();
    const onClose2 = vi.fn();
    const popup = brukkargIntroPopup(onView2, onClose2).mount(host);
    popup.close();
    expect(onClose2).toHaveBeenCalledTimes(1);
    expect(onView2).not.toHaveBeenCalled();
  });
});

describe("the score taken apart (astra r1)", () => {
  it("splits the score into waves and yards", () => {
    expect(scoreSum(3_025, 3)).toBe("25 waves × 1 + 3 yards × 1,000");
    expect(scoreSum(1, 0)).toBe("1 wave × 1 + 0 yards × 1,000");
    expect(scoreSum(1_000, 1)).toBe("0 waves × 1 + 1 yard × 1,000");
  });
});
