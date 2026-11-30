// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ClearPickReport, EventClearView } from "@/api/eventClears";
import { cannonOffer } from "@/game/events/clearPicks";
import { BLACK_SPURTZ_TYPE, GOLD_SPURTZ_TYPE, SPURTZ_TYPE } from "@/game/yard/spurtzReward";
import { openClearPick, type ClearPickLook, type ClearPickOptions } from "./ClearPrizePopup";

/**
 * The pick pop-up of a battle event clear's prize (owner, 30 Nov 2026): the
 * cannon's next tier or a crystal, in each of neon's three looks; only the
 * crystal once the cannon is Black; what came after the pick.
 */

const CLEAR: EventClearView = { run: "brukwar-1", event: "brukwar", clearedAt: 1, pick: null };
const tier = (value: number) => ({ spurtzTier: { id: "spurtzTier", value } });
const plainAt3 = [{ id: 5, type: SPURTZ_TYPE, level: 3 }];

const reportOf = (over: Partial<ClearPickReport>): ClearPickReport => ({
  run: CLEAR.run,
  event: CLEAR.event,
  prize: "cannon",
  tier: 2,
  cannon: GOLD_SPURTZ_TYPE,
  upgraded: ["5"],
  crystals: 2,
  rewards: {},
  clears: { total: 1, waiting: [] },
  ...over,
});

const open = (look: ClearPickLook, over: Partial<ClearPickOptions> = {}) => {
  const container = document.createElement("div");
  document.body.append(container);
  const onPick = vi.fn(async (prize: "cannon" | "crystal") => ({
    ok: true as const,
    report: prize === "cannon" ? reportOf({}) : reportOf({ prize: "crystal", tier: 1, cannon: SPURTZ_TYPE, upgraded: [], crystals: 3 }),
  }));
  const options: ClearPickOptions = {
    container,
    clear: CLEAR,
    waiting: 1,
    offer: cannonOffer(tier(1), plainAt3),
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

describe("the cannon prize for this yard", () => {
  it("is the next tier, at the standing cannon's level, or the plain one to build", () => {
    expect(cannonOffer({}, [])).toMatchObject({ tier: 0, next: 1, nextType: SPURTZ_TYPE, placed: null });
    expect(cannonOffer(tier(1), plainAt3)).toMatchObject({ next: 2, nextType: GOLD_SPURTZ_TYPE, nextName: "Gold Spurtz Cannon", placed: { level: 3 } });
    expect(cannonOffer(tier(2), [])).toMatchObject({ next: 3, nextType: BLACK_SPURTZ_TYPE });
    expect(cannonOffer(tier(3), [{ id: 5, type: BLACK_SPURTZ_TYPE, level: 5 }])).toMatchObject({ next: null, nextType: null });
  });
});

describe("the pick pop-up", () => {
  it("A: two cards, each takes its prize at once", async () => {
    const { container, onPick } = open("A");
    expect(container.querySelectorAll(".clear-pick__card")).toHaveLength(2);
    expect(container.textContent).toContain("Brukkarg War cleared");
    expect(container.textContent).toContain("Gold Spurtz Cannon");
    expect(container.textContent).toContain("Lv 3 · same spot");
    buttonNamed(container, "Upgrade").click();
    await vi.waitFor(() => expect(container.textContent).toContain("kept its spot"));
    expect(onPick).toHaveBeenCalledWith("cannon");
  });

  it("B: nothing taken until a tile is chosen; Take then takes it", async () => {
    const { container, onPick } = open("B");
    const take = buttonNamed(container, "Pick one");
    expect(take.disabled).toBe(true);
    container.querySelector<HTMLButtonElement>(".clear-pick__tile--crystal")!.click();
    expect(take.textContent).toBe("Take crystal");
    expect(container.querySelector(".clear-pick__readout")!.textContent).toContain("Held 2 → 3");
    take.click();
    await vi.waitFor(() => expect(container.textContent).toContain("You hold 3."));
    expect(onPick).toHaveBeenCalledWith("crystal");
    expect(buttonNamed(container, "Spend now")).toBeTruthy();
  });

  it("C: the tier's jump, plain to Gold, over the crystal", () => {
    const { container } = open("C");
    expect(container.querySelectorAll(".clear-pick__row")).toHaveLength(2);
    expect(container.querySelectorAll(".clear-pick__row--cannon img")).toHaveLength(2);
    expect(container.textContent).toContain("Held: 2 → 3");
  });

  it("Black: the crystal alone, one button", () => {
    const { container } = open("B", { offer: cannonOffer(tier(3), []) });
    expect(container.querySelector(".clear-pick__tile")).toBeNull();
    expect(container.textContent).toContain("every clear gives a crystal");
    expect(buttonNamed(container, "Take crystal")).toBeTruthy();
  });

  it("a cannon still to build: Build now; more waiting: Next prize; a refusal shows and the buttons come back", async () => {
    const onNext = vi.fn();
    const onBuild = vi.fn();
    const { container } = open("A", { offer: cannonOffer({}, []), waiting: 2, onNext, onBuild });
    expect(container.textContent).toContain("1 of 2");
    buttonNamed(container, "Unlock").click();
    await vi.waitFor(() => expect(buttonNamed(container, "Build now")).toBeTruthy());
    buttonNamed(container, "Build now").click();
    expect(onBuild).toHaveBeenCalledWith(GOLD_SPURTZ_TYPE);

    const refused = open("A", { onPick: async () => ({ ok: false, message: "That prize has been picked already." }) });
    buttonNamed(refused.container, "Take +1").click();
    await vi.waitFor(() => expect(refused.container.textContent).toContain("picked already"));
    expect(buttonNamed(refused.container, "Take +1").disabled).toBe(false);
  });
});
