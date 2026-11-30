// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ClearPickReport, ClearPrize, EventClearView, UpgradeTarget } from "@/api/eventClears";
import { cannonOffer, cannonSlots, crystalOnly } from "@/game/events/clearPicks";
import { BLACK_SPURTZ_TYPE, GOLD_SPURTZ_TYPE, SPURTZ_TYPE } from "@/game/yard/spurtzReward";
import { openClearPick, prizeCards, type ClearPickOptions } from "./ClearPrizePopup";

/**
 * The pick pop-up of a battle event clear's prize (owner, 30 Nov 2026: look
 * B, always three cards, cannon 1, cannon 2, the crystal; a Black cannon's
 * card shown but not selectable; the player picks which cannon goes up; the
 * button just says Claim).
 */

const CLEAR: EventClearView = { run: "brukwar-1", event: "brukwar", clearedAt: 1, pick: null };
const won = (...value: number[]) => ({ spurtzCannons: { id: "spurtzCannons", value } });
const plainAt3 = [{ id: 5, type: SPURTZ_TYPE, level: 3 }];

const reportOf = (prize: ClearPrize): ClearPickReport => ({
  run: CLEAR.run,
  event: CLEAR.event,
  prize,
  cannons: prize === "upgrade" ? [2] : prize === "cannon" ? [1, 1] : [1],
  cannon: prize === "upgrade" ? GOLD_SPURTZ_TYPE : prize === "cannon" ? SPURTZ_TYPE : null,
  upgraded: prize === "upgrade" ? ["5"] : [],
  crystals: prize === "crystal" ? 3 : 2,
  rewards: {},
  clears: { total: 1, waiting: [] },
});

const open = (over: Partial<ClearPickOptions> = {}) => {
  const container = document.createElement("div");
  document.body.append(container);
  const onPick = vi.fn(async (prize: ClearPrize, _target?: UpgradeTarget) => ({ ok: true as const, report: reportOf(prize) }));
  const options: ClearPickOptions = {
    container,
    clear: CLEAR,
    waiting: 1,
    offer: cannonOffer(won(1), plainAt3),
    crystals: 2,
    canSpend: true,
    onPick,
    onBuild: vi.fn(),
    onSpend: vi.fn(),
    ...over,
  };
  openClearPick(options);
  return { container, onPick, options };
};

const buttonNamed = (root: HTMLElement, words: string): HTMLButtonElement =>
  [...root.querySelectorAll<HTMLButtonElement>("button")].find((one) => one.textContent?.trim() === words)!;
const tiles = (root: HTMLElement) => [...root.querySelectorAll<HTMLButtonElement>(".clear-pick__tile")];

afterEach(() => {
  document.body.replaceChildren();
});

describe("the cannon cards for this yard", () => {
  it("matches each cannon won to a standing one, the higher level first", () => {
    const yard = [
      { id: 9, type: SPURTZ_TYPE, level: 2 },
      { id: 5, type: SPURTZ_TYPE, level: 5 },
      { id: 7, type: GOLD_SPURTZ_TYPE, level: 1 },
    ];
    expect(cannonSlots([1, 1], yard)).toEqual([
      { slot: 0, tier: 1, building: { id: 5, level: 5 } },
      { slot: 1, tier: 1, building: { id: 9, level: 2 } },
    ]);
    expect(cannonSlots([2, 3], yard)).toEqual([
      { slot: 0, tier: 2, building: { id: 7, level: 1 } },
      { slot: 1, tier: 3, building: null },
    ]);
  });

  it("always two cannon cards: build / 2nd-after-first; upgrade / build another; upgrade / upgrade; Black off", () => {
    expect(cannonOffer({}, []).cards.map((card) => card.kind)).toEqual(["build", "needsFirst"]);
    expect(cannonOffer(won(1), plainAt3).cards).toEqual([
      { kind: "upgrade", slot: 0, from: 1, to: 2, building: { id: 5, level: 3 } },
      { kind: "build", tier: 1, type: SPURTZ_TYPE, nth: 2 },
    ]);
    expect(cannonOffer(won(3), []).cards.map((card) => card.kind)).toEqual(["top", "build"]);
    expect(cannonOffer(won(2, 1), []).cards.map((card) => card.kind)).toEqual(["upgrade", "upgrade"]);
    expect(cannonOffer(won(3, 1), []).cards.map((card) => card.kind)).toEqual(["top", "upgrade"]);
    const black = cannonOffer(won(3, 3), [{ id: 5, type: BLACK_SPURTZ_TYPE, level: 5 }]);
    expect(black.cards.map((card) => card.kind)).toEqual(["top", "top"]);
    expect(crystalOnly(black)).toBe(true);
    expect(prizeCards(black, 0).map((card) => [card.label, card.disabled])).toEqual([
      ["Cannon 1", true],
      ["Cannon 2", true],
      ["Crystal", false],
    ]);
  });
});

describe("the pick pop-up", () => {
  it("three cards; nothing claimed until one is chosen; Claim names no prize", async () => {
    const { container, onPick } = open();
    expect(tiles(container)).toHaveLength(3);
    expect(container.textContent).toContain("Brukkarg War cleared");
    const claim = buttonNamed(container, "Claim");
    expect(claim.disabled).toBe(true);
    // Cannon 1: plain Lv 3 -> Gold, in place.
    expect(tiles(container)[0]!.textContent).toContain("Plain\u00a0→\u00a0Gold");
    expect(container.textContent).not.toMatch(/Lv\s?\d/);
    tiles(container)[0]!.click();
    expect(container.querySelector(".clear-pick__readout")!.textContent).toBe("Your plain cannon turns Gold where it stands.");
    expect(claim.textContent).toBe("Claim");
    claim.click();
    await vi.waitFor(() => expect(container.textContent).toContain("Kept its spot"));
    expect(onPick).toHaveBeenCalledWith("upgrade", { slot: 0, cannon: 5 });
  });

  it("build another, then Build now; the crystal, then Spend now", async () => {
    const onBuild = vi.fn();
    const first = open({ onBuild, waiting: 2, onNext: vi.fn() });
    expect(first.container.textContent).toContain("Prize 1 of 2");
    tiles(first.container)[1]!.click();
    buttonNamed(first.container, "Claim").click();
    await vi.waitFor(() => expect(buttonNamed(first.container, "Build now")).toBeTruthy());
    expect(first.onPick).toHaveBeenCalledWith("cannon", undefined);
    expect(buttonNamed(first.container, "Next prize (1)")).toBeTruthy();
    buttonNamed(first.container, "Build now").click();
    expect(onBuild).toHaveBeenCalledWith(SPURTZ_TYPE);

    const second = open();
    tiles(second.container)[2]!.click();
    buttonNamed(second.container, "Claim").click();
    await vi.waitFor(() => expect(second.container.textContent).toContain("You hold 3."));
    expect(second.onPick).toHaveBeenCalledWith("crystal", undefined);
  });

  it("names the Gold and Black tiers with a capital in the hint", () => {
    const { container } = open({ offer: cannonOffer(won(2), [{ id: 5, type: GOLD_SPURTZ_TYPE, level: 1 }]) });
    tiles(container)[0]!.click();
    expect(container.querySelector(".clear-pick__readout")!.textContent).toBe("Your Gold cannon turns Black where it stands.");
  });

  it("no cannon: the 2nd cannon's card shows but cannot be chosen; two Black: only the crystal", () => {
    const none = open({ offer: cannonOffer({}, []) });
    expect(tiles(none.container)[1]!.disabled).toBe(true);
    expect(tiles(none.container)[1]!.textContent).toContain("After the 1st");
    const black = open({ offer: cannonOffer(won(3, 3), []) });
    expect(tiles(black.container).map((tile) => tile.disabled)).toEqual([true, true, false]);
  });

  it("draws the crystal card with the champion crystal used everywhere (crystalArt)", () => {
    const { container } = open();
    const crystal = tiles(container)[2]!.querySelector(".clear-pick__crystal");
    expect(crystal?.classList.contains("crystal-art")).toBe(true);
    expect(crystal?.querySelector("img")).not.toBeNull();
  });

  it("a refusal shows under the cards and the cards come back", async () => {
    const { container } = open({ onPick: async () => ({ ok: false, message: "Your yard has changed: open the prize again." }) });
    tiles(container)[0]!.click();
    buttonNamed(container, "Claim").click();
    await vi.waitFor(() => expect(container.textContent).toContain("Your yard has changed"));
    expect(tiles(container)[0]!.disabled).toBe(false);
    expect(buttonNamed(container, "Claim").disabled).toBe(false);
  });
});
