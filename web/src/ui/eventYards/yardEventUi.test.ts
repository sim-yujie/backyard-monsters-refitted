// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import type { EventYardLanded, EventYards } from "@/api/eventYards";
import { eventYardLandedOf, isEventYardId } from "@/api/eventYards";
import {
  BLACK_SPURTZ_TYPE,
  GOLD_SPURTZ_TYPE,
  SPURTZ_TYPE,
  spurtzAllowed,
  spurtzCannonsOf,
  spurtzTypesFor,
} from "@/game/yard/spurtzReward";
import { eventYardOutcome } from "@/game/attack/attackSave";
import { clearedRun, eventYardResult, openYardPrizePopup, prizeName, wantsPrizePopup, yardCardBody } from "./yardEventUi";

const NOW = 1_800_000_000;

const brukwar = (over: Partial<EventYards> = {}): EventYards => ({
  event: "brukwar",
  runId: "brukwar-1",
  endsAt: NOW + 86_400,
  beaten: 3,
  locked: null,
  waves: 20,
  prizes: [
    { yards: 1, glimmers: 15 },
    { yards: 2, glimmers: 20 },
    { yards: 3, glimmers: 25 },
    { yards: 4, glimmers: 30 },
    { yards: 5, clear: true },
    { yards: 6, glimmers: 40 },
    { yards: 7, glimmers: 60 },
    { yards: 8, glimmers: 80 },
  ],
  yards: [1, 2, 3, 4, 5, 6, 7, 8].map((index) => ({
    baseid: String(index > 5 ? 910 + index : 900 + index),
    index,
    destroyed: index <= 3,
    damage: index === 4 ? 35 : 0,
    repairsAt: index === 4 ? NOW + 3_600 : 0,
    next: index === 4,
    wavesNeeded: 0,
    copy: index === 5,
    ...(index > 5 ? { bonus: index - 5 } : {}),
  })),
  ...over,
});

/** The run with `count` yards wrecked, the bonus ones after the fifth. */
const beaten = (count: number): EventYards => {
  const run = brukwar({ beaten: count });
  return { ...run, yards: run.yards.map((yard) => ({ ...yard, damage: 0, repairsAt: 0, destroyed: yard.index <= count, next: yard.index === count + 1 })) };
};

describe("the Events card's yard block", () => {
  it("shows the track, the next yard with its damage and prize, and Attack", () => {
    const onAttack = vi.fn(() => null);
    const body = yardCardBody({ yards: brukwar(), now: NOW, onAttack });
    expect(body.querySelectorAll(".yard-track__yard--won")).toHaveLength(3);
    expect(body.querySelector(".yard-track__yard--next")!.textContent).toContain("4");
    expect(body.querySelectorAll(".yard-track__yard")[4]!.textContent).toContain("5 · Final");
    expect(body.querySelector(".yard-next__kicker")!.textContent).toBe("Next · Yard 4 of 5");
    expect(body.querySelector(".yard-next__damage")!.textContent).toContain("35% damaged");
    expect(body.querySelector(".yard-next__prize")!.textContent).toContain("+30");
    (body.querySelector(".yard-next__attack") as HTMLButtonElement).click();
    expect(onAttack).toHaveBeenCalledWith(expect.objectContaining({ baseid: "904" }));
  });

  it("says why the player cannot attack: waves to beat, or the Town Hall range", () => {
    const waves = brukwar();
    const gated = { ...waves, yards: waves.yards.map((yard) => (yard.next ? { ...yard, wavesNeeded: 2 } : yard)) };
    const body = yardCardBody({ yards: gated, now: NOW, onAttack: () => null });
    expect(body.querySelector(".yard-next__attack")).toBeNull();
    expect(body.querySelector(".yard-next__locked")!.textContent).toBe("Beat 2 more waves first.");
    const hall = yardCardBody({ yards: brukwar({ locked: "For Town Hall 2 to 4." }), now: NOW, onAttack: () => null });
    expect(hall.querySelector(".yard-next__locked")!.textContent).toBe("For Town Hall 2 to 4.");
  });

  it("shows the 3 bonus yards apart, locked until the fifth falls", () => {
    const body = yardCardBody({ yards: brukwar(), now: NOW, onAttack: () => null });
    expect(body.querySelectorAll(".yard-track:not(.yard-track--bonus) .yard-track__yard")).toHaveLength(5);
    const tiles = [...body.querySelectorAll(".yard-track--bonus .yard-track__yard")];
    expect(tiles.map((tile) => tile.textContent)).toEqual(["Bonus 1+40", "Bonus 2+60", "Bonus 3+80"]);
    expect(tiles.every((tile) => tile.classList.contains("yard-track__yard--ahead"))).toBe(true);
    expect(body.textContent).toContain("open after yard 5");
    expect(body.querySelector(".yard-card__done")).toBeNull();
  });

  it("calls the five done, then offers Bonus 1 with its own prize", () => {
    const onAttack = vi.fn(() => null);
    const body = yardCardBody({ yards: beaten(5), now: NOW, onAttack });
    expect(body.querySelector(".yard-card__done")!.textContent).toBe("✓ All 5 yards wrecked!");
    expect(body.querySelector(".yard-next__kicker")!.textContent).toBe("Bonus 1");
    expect(body.querySelector(".yard-next__note")!.textContent).toContain("another player's yard. Towers 1 level up, 5 Strangler Vines.");
    expect(body.querySelector(".yard-next__prize")!.textContent).toBe("Prize:+40");
    (body.querySelector(".yard-next__attack") as HTMLButtonElement).click();
    expect(onAttack).toHaveBeenCalledWith(expect.objectContaining({ baseid: "916" }));
    const all = yardCardBody({ yards: beaten(8), now: NOW, onAttack });
    expect([...all.querySelectorAll(".yard-card__done")].map((one) => one.textContent)).toEqual(["✓ All 5 yards wrecked!", "✓ All 3 bonus yards wrecked!"]);
    expect(all.querySelector(".yard-next")).toBeNull();
  });

  it("shows a refusal from the starter under the box", () => {
    const body = yardCardBody({ yards: brukwar(), now: NOW, onAttack: () => "Build a Flinger to attack." });
    (body.querySelector(".yard-next__attack") as HTMLButtonElement).click();
    expect(body.querySelector(".yard-card__refusal")!.textContent).toBe("Build a Flinger to attack.");
  });
});

describe("after the attack", () => {
  const landed: EventYardLanded = { event: "brukwar", baseid: "903", won: true, damage: 99, beaten: 3, total: 5, prizes: [{ yards: 3, glimmers: 25 }] };
  const cleared: EventYardLanded = { ...landed, baseid: "905", beaten: 5, prizes: [{ yards: 5, clear: true }] };

  it("reads the landing off the save answer", () => {
    expect(eventYardLandedOf({ eventyard: landed })).toEqual(landed);
    expect(eventYardLandedOf({ error: 0 })).toBeNull();
    expect(isEventYardId("905")).toBe(true);
    expect(isEventYardId("918")).toBe(true);
    expect(isEventYardId("919")).toBe(false);
    expect(isEventYardId("214")).toBe(false);
  });

  it("the end panel's box says the yard is wrecked and what it paid", () => {
    const box = eventYardResult(landed, "brukwar");
    expect(box.textContent).toContain("3 of 5 yards wrecked!");
    expect(box.textContent).toContain("+25");
    expect(eventYardResult(cleared, "brukwar").textContent).toContain("Cannon or crystal");
    const standing = { ...landed, won: false, prizes: [] };
    // The panel's first line says "Deal 90% damage to win.": the box does not repeat it.
    expect(eventYardResult(standing, "brukwar").textContent).toBe("Its damage stays for a day. Attack again!");
    expect(eventYardResult(standing, "carnage").textContent).toContain("Town Hall still standing.");
  });

  it("says which bonus yard a win opened, and which one it wrecked", () => {
    expect(eventYardResult({ ...cleared, bonusOpen: 1 }, "brukwar").textContent).toContain("5 of 5 yards wrecked!");
    expect(eventYardOutcome("brukwar", "Brukkarg", true, 1).outcome).toBe("Victory! Bonus 1 is open.");
    expect(eventYardOutcome("brukwar", "Brukkarg", true).outcome).toBe("Victory! Brukkarg's yard is destroyed.");
    const first = eventYardResult({ ...cleared, baseid: "916", bonus: 1, bonusOpen: 2, prizes: [{ yards: 6, glimmers: 40 }] }, "brukwar").textContent;
    expect(first).toContain("Bonus 1 wrecked!");
    expect(first).toContain("+40");
  });

  it("only the trophy earns the prize pop-up; the 5th yard's clear asks for the pick instead", () => {
    expect(wantsPrizePopup(landed)).toBe(false);
    expect(wantsPrizePopup(cleared)).toBe(false);
    expect(clearedRun(cleared)).toBe(true);
    expect(clearedRun(landed)).toBe(false);
    const trophy: EventYardLanded = { ...landed, event: "carnage", prizes: [{ yards: 10, glimmers: 50, decoration: 240 }] };
    expect(wantsPrizePopup(trophy)).toBe(true);
    const container = document.createElement("div");
    openYardPrizePopup(container, trophy);
    expect(container.textContent).toContain("Creature Carnage trophy!");
    expect(prizeName({ yards: 5, clear: true })).toBe("Pick a prize");
  });
});

describe("the Spurtz build gate (the server's SpurtzConfig numbers)", () => {
  it("as many of each tier as won, two at most; the first prizes read as cannons won", () => {
    const won = (...value: number[]) => ({ spurtzCannons: { id: "spurtzCannons", value } });
    expect(spurtzTypesFor({})).toEqual([]);
    expect(spurtzTypesFor(won(1))).toEqual([SPURTZ_TYPE]);
    expect(spurtzTypesFor(won(2, 1))).toEqual([SPURTZ_TYPE, GOLD_SPURTZ_TYPE]);
    expect(spurtzTypesFor(won(3, 3))).toEqual([BLACK_SPURTZ_TYPE]);
    expect(spurtzAllowed(GOLD_SPURTZ_TYPE, won(2, 2))).toBe(2);
    expect(spurtzAllowed(SPURTZ_TYPE, won(2, 2))).toBe(0);
    expect(spurtzCannonsOf(won(9, 1, 1))).toEqual([3, 1]);
    expect(spurtzAllowed(SPURTZ_TYPE, { brukwarSpurtz1: {}, brukwarSpurtz2: {} })).toBe(2);
    expect(spurtzTypesFor({ brukwarSpurtz1: {}, brukwarSpurtz2: {}, brukwarSpurtz3: {} })).toEqual([BLACK_SPURTZ_TYPE]);
    expect(spurtzTypesFor({ spurtzCannonReward: {}, spurtzCannonReward3: {} })).toEqual([]);
  });
});

describe("Flash pictures on the steel windows (owner, 17 Dec 2026: one interface)", () => {
  it("shows Classic's build-button picture as a rounded card, and Modern's on its own", async () => {
    const { setClassicLook } = await import("@/game/classicLook");
    const { prizeChips } = await import("./yardEventUi");
    try {
      setClassicLook(true);
      expect(prizeChips({ yards: 10, decoration: 240 }).querySelector("img.yard-prize__building")!.classList).toContain("flash-card");
      setClassicLook(false);
      const modern = prizeChips({ yards: 10, decoration: 240 }).querySelector("img.yard-prize__building")!;
      expect(modern.classList).not.toContain("flash-card");
    } finally {
      setClassicLook(false);
    }
  });
});
