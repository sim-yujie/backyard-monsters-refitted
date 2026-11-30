// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ClearPickReport, ClearPrize, EventClearView } from "@/api/eventClears";
import { cannonOffer, crystalOnly } from "@/game/events/clearPicks";
import { BLACK_SPURTZ_TYPE, GOLD_SPURTZ_TYPE, SPURTZ_TYPE } from "@/game/yard/spurtzReward";
import { openClearPick, prizeCards, type ClearPickLook, type ClearPickOptions } from "./ClearPrizePopup";

/**
 * The pick pop-up of a battle event clear's prize (owner, 30 Nov 2026): up to
 * two Spurtz Cannons, so another cannon, a tier up or a crystal, in each of
 * neon's three looks; only the crystal once both are Black; what came after
 * the pick.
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

const open = (look: ClearPickLook, over: Partial<ClearPickOptions> = {}) => {
  const container = document.createElement("div");
  document.body.append(container);
  const onPick = vi.fn(async (prize: ClearPrize) => ({ ok: true as const, report: reportOf(prize) }));
  const options: ClearPickOptions = {
    container,
    clear: CLEAR,
    waiting: 1,
    offer: cannonOffer(won(1), plainAt3),
    crystals: 2,
    canSpend: true,
    look,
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

afterEach(() => {
  document.body.replaceChildren();
});

describe("the cannon prizes for this yard", () => {
  it("none won: a first cannon; one: another or a tier up; two: the lower one up; two Black: the crystal only", () => {
    expect(cannonOffer({}, [])).toMatchObject({ cannons: [], add: { tier: 1, type: SPURTZ_TYPE }, upgrade: null });
    expect(cannonOffer(won(1), plainAt3)).toMatchObject({
      add: { tier: 1 },
      upgrade: { from: 1, to: 2, toType: GOLD_SPURTZ_TYPE, name: "Gold Spurtz Cannon", placed: { id: 5, level: 3 } },
    });
    expect(cannonOffer(won(3, 1), [])).toMatchObject({ add: null, upgrade: { from: 1, to: 2, placed: null } });
    expect(cannonOffer(won(3), [])).toMatchObject({ add: { tier: 1 }, upgrade: null });
    const black = cannonOffer(won(3, 3), [{ id: 5, type: BLACK_SPURTZ_TYPE, level: 5 }]);
    expect(crystalOnly(black)).toBe(true);
    expect(prizeCards(cannonOffer(won(1), plainAt3), 0).map((card) => card.prize)).toEqual(["cannon", "upgrade", "crystal"]);
    expect(prizeCards(cannonOffer({}, []), 0).map((card) => card.prize)).toEqual(["cannon", "crystal"]);
    expect(prizeCards(cannonOffer(won(2, 1), []), 0).map((card) => card.prize)).toEqual(["upgrade", "crystal"]);
  });
});

describe("the pick pop-up", () => {
  it("A: three cards, each takes its prize at once", async () => {
    const { container, onPick } = open("A");
    expect(container.querySelectorAll(".clear-pick__card")).toHaveLength(3);
    expect(container.querySelector(".clear-pick--three")).not.toBeNull();
    expect(container.textContent).toContain("Brukkarg War cleared");
    expect(container.textContent).toContain("+1 Spurtz");
    expect(container.textContent).toContain("Free Lv 1 · 2 of 2");
    expect(container.textContent).toContain("Lv 3 · same spot");
    buttonNamed(container, "Upgrade").click();
    await vi.waitFor(() => expect(container.textContent).toContain("kept its spot"));
    expect(onPick).toHaveBeenCalledWith("upgrade");
  });

  it("B: nothing taken until a tile is chosen; Take then takes it", async () => {
    const { container, onPick } = open("B");
    const take = buttonNamed(container, "Pick one");
    expect(take.disabled).toBe(true);
    container.querySelector<HTMLButtonElement>(".clear-pick__tile--cannon")!.click();
    expect(take.textContent).toBe("Build another");
    expect(container.querySelector(".clear-pick__readout")!.textContent).toContain("A second cannon");
    container.querySelector<HTMLButtonElement>(".clear-pick__tile--crystal")!.click();
    expect(take.textContent).toBe("Take crystal");
    expect(container.querySelector(".clear-pick__readout")!.textContent).toContain("Held 2 → 3");
    take.click();
    await vi.waitFor(() => expect(container.textContent).toContain("You hold 3."));
    expect(onPick).toHaveBeenCalledWith("crystal");
    expect(buttonNamed(container, "Spend now")).toBeTruthy();
  });

  it("C: one row a prize, the tier's jump, plain to Gold", () => {
    const { container } = open("C");
    expect(container.querySelectorAll(".clear-pick__row")).toHaveLength(3);
    expect(container.querySelectorAll(".clear-pick__row--upgrade img")).toHaveLength(2);
    expect(container.textContent).toContain("Held: 2 → 3");
  });

  it("two Black: the crystal alone, one button", () => {
    const { container } = open("B", { offer: cannonOffer(won(3, 3), []) });
    expect(container.querySelector(".clear-pick__tile")).toBeNull();
    expect(container.textContent).toContain("every clear gives a crystal");
    expect(buttonNamed(container, "Take crystal")).toBeTruthy();
  });

  it("a cannon to build: Build now; more waiting: Next prize; a refusal shows and the buttons come back", async () => {
    const onNext = vi.fn();
    const onBuild = vi.fn();
    const { container } = open("A", { offer: cannonOffer({}, []), waiting: 2, onNext, onBuild });
    expect(container.textContent).toContain("1 of 2");
    expect(container.querySelector(".clear-pick--two")).not.toBeNull();
    buttonNamed(container, "Get cannon").click();
    await vi.waitFor(() => expect(buttonNamed(container, "Build now")).toBeTruthy());
    expect(buttonNamed(container, "Next prize (1)")).toBeTruthy();
    buttonNamed(container, "Build now").click();
    expect(onBuild).toHaveBeenCalledWith(SPURTZ_TYPE);

    const refused = open("A", { onPick: async () => ({ ok: false, message: "That prize has been picked already." }) });
    buttonNamed(refused.container, "Take\u00a0+1").click();
    await vi.waitFor(() => expect(refused.container.textContent).toContain("picked already"));
    expect(buttonNamed(refused.container, "Take\u00a0+1").disabled).toBe(false);
  });
});
