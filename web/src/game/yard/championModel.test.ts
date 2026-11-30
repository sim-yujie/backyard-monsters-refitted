import { describe, expect, it } from "vitest";
import type { BaseLoadResponse, ChampionSaveEntry } from "@/api/types";
import {
  cageView,
  chamberCards,
  chamberLockLine,
  chamberView,
  championPicture,
  freezeGate,
  predictedHealth,
  thawGate,
  thawProblem,
  withChampionsHealed,
} from "./championModel";
import { championEntry } from "./championCatalogue";

/**
 * What the Champion Cage panel is drawn from (`championModel.ts`): the cage's
 * state, hunger, the recipe against housing, the Shiny prices and the health
 * the passive heal has reached. The rules match `server/src/services/yard/champion.ts`.
 */

const NOW = 1_800_000_000;
const HOUR = 3_600;

const gorgo = (overrides: Partial<ChampionSaveEntry> = {}): ChampionSaveEntry => ({
  t: 1,
  hp: 40_000,
  l: 1,
  ft: NOW + HOUR,
  fd: 0,
  fb: 0,
  pl: 1,
  status: 0,
  ...overrides,
});

const saveOf = (champion: ChampionSaveEntry[], extra: Partial<BaseLoadResponse> = {}): BaseLoadResponse =>
  ({
    savetime: NOW,
    buildingdata: { "3": { id: 3, t: 114, X: 0, Y: 0, l: 1 } },
    monsters: { housed: { C2: 12, C6: 30 } },
    champion,
    ...extra,
  }) as unknown as BaseLoadResponse;

const active = (save: BaseLoadResponse, now = NOW) => {
  const view = cageView(save, now);
  if (view.kind !== "active") throw new Error(`expected a champion, got ${view.kind}`);
  return view.view;
};

describe("cageView", () => {
  it("says when there is no cage or it is still being built", () => {
    expect(cageView(saveOf([], { buildingdata: {} }), NOW).kind).toBe("noCage");
    const building = { "3": { id: 3, t: 114, X: 0, Y: 0, l: 0, cB: 500 } };
    expect(cageView(saveOf([], { buildingdata: building } as never), NOW).kind).toBe("building");
  });

  it("offers Gorgo, Drull and Fomor with no champion, leaving a frozen one out (owner, 30 Nov 2026)", () => {
    const view = cageView(saveOf([gorgo({ t: 3, status: 1, ft: HOUR })]), NOW);
    expect(view.kind).toBe("empty");
    if (view.kind !== "empty") return;
    expect(view.choices.map((one) => one.entry.name)).toEqual(["Gorgo", "Drull"]);
    expect(view.frozen.map((one) => one.name)).toEqual(["Fomor"]);
  });

  it("has nothing to raise when every raisable champion is frozen; Krallen does not count", () => {
    const all = [gorgo({ status: 1 }), gorgo({ t: 2, status: 1 }), gorgo({ t: 3, status: 1 }), gorgo({ t: 5, status: 1 })];
    const view = cageView(saveOf(all), NOW);
    if (view.kind !== "empty") throw new Error(view.kind);
    expect(view.choices).toEqual([]);
    expect(view.frozen.map((one) => one.name)).toEqual(["Gorgo", "Drull", "Fomor"]);
  });

  it("offers Korath too once he is unlocked (Inferno WP 5.1): the load's infernostate says so", () => {
    const names = (save: BaseLoadResponse) => {
      const view = cageView(save, NOW);
      return view.kind === "empty" ? view.choices.map((one) => one.entry.name) : [];
    };
    const state = (korathUnlocked?: boolean) =>
      ({ infernostate: { korathUnlocked } }) as unknown as Partial<BaseLoadResponse>;
    expect(names(saveOf([]))).toEqual(["Gorgo", "Drull", "Fomor"]);
    expect(names(saveOf([], state(false)))).toEqual(["Gorgo", "Drull", "Fomor"]);
    expect(names(saveOf([], state(undefined)))).toEqual(["Gorgo", "Drull", "Fomor"]);
    expect(names(saveOf([], state(true)))).toEqual(["Gorgo", "Drull", "Fomor", "Korath"]);
    // One champion at a time: with Gorgo in the cage there is nothing to pick.
    expect(cageView(saveOf([gorgo()], state(true)), NOW).kind).toBe("active");
  });

  it("a juiced champion leaves the cage empty", () => {
    expect(cageView(saveOf([gorgo({ status: 2 })]), NOW).kind).toBe("empty");
  });
});

describe("no eggs (owner 2026-10-28)", () => {
  it("never shows an egg: an older save's egg is not a champion, and the server hatches it", () => {
    expect(cageView(saveOf([gorgo({ t: 3, status: 3, ft: NOW + 5 * HOUR })]), NOW).kind).toBe("empty");
  });
});

describe("championView", () => {
  it("fed: not hungry, Evolve on offer, no Shiny feed", () => {
    const view = active(saveOf([gorgo({ fd: 1 })]));
    expect(view.hunger).toBe("fed");
    expect(view.feedCount).toBe(3);
    expect(view.feedShiny).toBeNull();
    expect(view.evolveShiny).toBe(26 * 2 * 2);
  });

  it("hungry: the recipe against housing and the Shiny feed", () => {
    const view = active(saveOf([gorgo({ ft: NOW - 10 })]));
    expect(view.hunger).toBe("hungry");
    expect(view.starvesAt).toBe(NOW - 10 + 24 * HOUR);
    expect(view.recipe).toEqual([{ monster: "C2", name: "Octo-ooze", need: 15, have: 12 }]);
    expect(view.canFeedMonsters).toBe(false);
    expect(view.feedShiny).toBe(26);
  });

  it("starving once the grace has run out", () => {
    expect(active(saveOf([gorgo({ ft: NOW - 25 * HOUR })])).hunger).toBe("starving");
  });

  it("at the top level: the food-bonus recipe, doubled Shiny while fed, none at rank 3", () => {
    const fed = active(saveOf([gorgo({ l: 6, hp: 212_500, fb: 1 })]));
    expect(fed.top).toBe(true);
    expect(fed.evolveShiny).toBeNull();
    expect(fed.recipe.map((row) => [row.monster, row.need])).toEqual([["C10", 20]]);
    expect(fed.feedShiny).toBe(272);
    expect(fed.maxHealth).toBe(212_500);
    expect(active(saveOf([gorgo({ l: 6, hp: 250_000, fb: 3 })])).feedShiny).toBeNull();
  });

  it("uses the player's name when there is one", () => {
    expect(active(saveOf([gorgo({ nm: "Kong" })])).name).toBe("Kong");
    expect(active(saveOf([gorgo({ nm: "  " })])).name).toBe("Gorgo");
  });
});

describe("health", () => {
  it("heals int(max × 5 / healtime) every 5 seconds from savetime, as the server does", () => {
    const entry = championEntry(1)!;
    expect(predictedHealth(gorgo({ hp: 10_000 }), entry, NOW, NOW + 50)).toBe(10_000 + 55 * 10);
    expect(predictedHealth(gorgo({ hp: 10_000 }), entry, NOW, NOW + 10 * HOUR)).toBe(40_000);
  });

  it("prices Heal from the health reached and says when it is full", () => {
    const view = active(saveOf([gorgo({ hp: 20_000 })]));
    // Half health at level 1: 1,800 s → 10 Shiny.
    expect(view.healShiny).toBe(10);
    expect(view.fullAt).toBe(NOW + Math.ceil(20_000 / 55) * 5);
    const full = active(saveOf([gorgo()]));
    expect(full.healShiny).toBe(0);
    expect(full.fullAt).toBeNull();
  });
});

describe("championPicture", () => {
  it("shows the painting for the level, clamped to the champion's levels, the original behind it", () => {
    expect(championPicture(championEntry(2)!, 4)).toEqual({
      src: "/portraits/G2-L4.webp",
      fallback: "/assets/monsters/G2_L4-150.png",
    });
    expect(championPicture(championEntry(2)!, 9)).toEqual({
      src: "/portraits/G2-L6.webp",
      fallback: "/assets/monsters/G2_L6-150.png",
    });
    expect(championPicture(championEntry(2)!, 0).src).toBe("/portraits/G2-L1.webp");
  });
});

describe("the Champion Chamber (#125)", () => {
  const CHAMBER = { id: 4, t: 119, X: 0, Y: 0, l: 1 };
  const withChamber = (champion: ChampionSaveEntry[], chamber: Record<string, unknown> = {}) =>
    saveOf(champion, {
      buildingdata: { "3": { id: 3, t: 114, X: 0, Y: 0, l: 1 }, "4": { ...CHAMBER, ...chamber } },
    } as never);

  it("lists the champion in the cage and the frozen ones, with their stopped clock", () => {
    const view = chamberView(withChamber([gorgo(), gorgo({ t: 3, status: 1, ft: 2 * HOUR, hp: 20_000, l: 3 })]), NOW);
    if (view.kind !== "ready") throw new Error(view.kind);
    expect(view.active?.entry.id).toBe("G1");
    expect(view.frozen.map((one) => [one.entry.id, one.level, one.fedFor, one.maxHealth])).toEqual([
      ["G3", 3, 2 * HOUR, 20_000],
    ]);
    expect(thawGate(view)).toMatch(/^Freeze Gorgo first/);
  });

  it("freezes only a champion at full health and fed, with a chamber", () => {
    const fed = active(withChamber([gorgo()]));
    expect(freezeGate(withChamber([gorgo()]), fed)).toBeNull();
    expect(freezeGate(saveOf([gorgo()]), fed)).toMatch(/Build a Champion Chamber/);
    const hurt = active(withChamber([gorgo({ hp: 1 })]));
    expect(freezeGate(withChamber([gorgo({ hp: 1 })]), hurt)).toMatch(/full health/);
    const hungry = active(withChamber([gorgo({ ft: NOW - 1 })]));
    expect(freezeGate(withChamber([gorgo({ ft: NOW - 1 })]), hungry)).toMatch(/^Feed Gorgo/);
  });

  it("lets Krallen thaw beside the champion in the cage", () => {
    const view = chamberView(withChamber([gorgo(), gorgo({ t: 5, l: 5, status: 1, ft: HOUR })]), NOW);
    expect(thawGate(view)).toMatch(/^Freeze Gorgo first/);
    expect(thawGate(view, true)).toBeNull();
  });

  it("does not block a thaw on an older save's egg (the server hatches it first and says why)", () => {
    const egg = gorgo({ t: 2, status: 3, ft: NOW + HOUR });
    const view = chamberView(withChamber([egg, gorgo({ status: 1 })]), NOW);
    if (view.kind !== "ready") throw new Error(view.kind);
    expect(view.active).toBeNull();
    expect(thawGate(view)).toBeNull();
  });

  it("thaws nothing while the chamber is damaged", () => {
    const view = chamberView(withChamber([gorgo({ status: 1 })], { hp: 10 }), NOW);
    expect(thawGate(view)).toMatch(/damaged/);
    expect(thawGate(chamberView(withChamber([gorgo({ status: 1 })]), NOW))).toBeNull();
    expect(chamberView(saveOf([]), NOW).kind).toBe("noChamber");
  });

  it("lines the row up caged champion first, then the frozen ones in catalogue order", () => {
    const view = chamberView(
      withChamber([gorgo({ t: 5, status: 1 }), gorgo({ t: 3, status: 1 }), gorgo({ t: 2 }), gorgo({ t: 1, status: 1 })]),
      NOW,
    );
    expect(chamberCards(view).map((card) => [card.kind, (card.kind === "caged" ? card.view : card.frozen).entry.id])).toEqual([
      ["caged", "G2"],
      ["frozen", "G1"],
      ["frozen", "G3"],
      ["frozen", "G5"],
    ]);
    expect(chamberCards(chamberView(saveOf([]), NOW))).toEqual([]);
  });

  it("says the cage is full once, for the row, and leaves Krallen's Thaw open", () => {
    const full = chamberView(withChamber([gorgo(), gorgo({ t: 2, status: 1 }), gorgo({ t: 5, status: 1 })]), NOW);
    const cards = chamberCards(full);
    expect(cards.map((card) => (card.kind === "frozen" ? card.problem : "caged"))).toEqual(["caged", "cageFull", null]);
    expect(chamberLockLine(full)).toEqual({
      problem: "cageFull",
      text: "Cage is full: freeze Gorgo to thaw another. Krallen doesn't need the cage.",
    });
    expect(chamberLockLine(chamberView(withChamber([gorgo(), gorgo({ t: 2, status: 1 })]), NOW))!.text).toBe(
      "Cage is full: freeze Gorgo to thaw another.",
    );
    // Only Krallen on ice, or an empty cage: nothing is locked, no line.
    expect(chamberLockLine(chamberView(withChamber([gorgo(), gorgo({ t: 5, status: 1 })]), NOW))).toBeNull();
    expect(chamberLockLine(chamberView(withChamber([gorgo({ t: 2, status: 1 })]), NOW))).toBeNull();
    // A damaged chamber locks every Thaw, Krallen's too: its own sentence.
    const damaged = chamberView(withChamber([gorgo({ t: 5, status: 1 })], { hp: 10 }), NOW);
    expect(chamberLockLine(damaged)).toEqual({ problem: "damaged", text: expect.stringMatching(/damaged/) });
  });

  it("names each thaw problem as a key, in thawGate's order, and gives frozen champions their stats", () => {
    const full = chamberView(withChamber([gorgo(), gorgo({ t: 3, status: 1, ft: HOUR, l: 3 })]), NOW);
    expect(thawProblem(full)).toBe("cageFull");
    expect(thawProblem(full, true)).toBeNull();
    const damaged = chamberView(withChamber([gorgo(), gorgo({ t: 3, status: 1 })], { hp: 10 }), NOW);
    expect(thawProblem(damaged)).toBe("damaged");
    expect(thawProblem(chamberView(saveOf([]), NOW))).toBe("noChamber");
    if (full.kind !== "ready") throw new Error(full.kind);
    const [frozen] = full.frozen;
    expect(frozen!.stats.health).toBe(frozen!.maxHealth);
    expect(frozen!.stats.damage).toBeGreaterThan(0);
  });
});

describe("withChampionsHealed: what a practice attack on the own yard defends with", () => {
  it("the caged champion comes out at the health the cage panel shows, not the stored one", () => {
    // Stored at 10,000 an hour ago: a level 1 Gorgo is back to its full 40,000.
    const save = saveOf([gorgo({ hp: 10_000 })], { savetime: NOW - HOUR });
    const healed = withChampionsHealed(save, NOW);
    expect(healed.champion?.[0]?.hp).toBe(40_000);
    expect(save.champion?.[0]?.hp).toBe(10_000);
  });

  it("a frozen champion, or one already at its health, leaves the save as it is", () => {
    const save = saveOf([gorgo({ t: 2, hp: 1, status: 1 }), gorgo()], { savetime: NOW - HOUR });
    expect(withChampionsHealed(save, NOW)).toBe(save);
  });
});
