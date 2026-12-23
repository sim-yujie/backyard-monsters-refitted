// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { spokenText } from "@/ui/resourceIcon";
import { BOMBS, type BombStats } from "@/game/combat/rules";
import { CatapultPanel, defaultTier, puttyText } from "./CatapultPanel";

/** The Catapult picker: what is offered, what is greyed, what arming looks like. */

const tiles = (panel: { element: HTMLElement }, attr: string): HTMLButtonElement[] =>
  [...panel.element.querySelectorAll<HTMLButtonElement>(`button[data-${attr}]`)];

const visible = (buttons: HTMLButtonElement[]): string[] =>
  buttons.filter((button) => !button.hidden).map((button) => button.dataset["bomb"] ?? "");

describe("CatapultPanel", () => {
  const view = (overrides: Partial<Parameters<CatapultPanel["update"]>[0]> = {}) => ({
    pool: { r1: 200_000, r2: 200_000, r3: 200_000, r4: 200_000 },
    used: new Set<number>(),
    creepsAlive: 0,
    live: true,
    armed: null,
    ...overrides,
  });

  const row = (panel: CatapultPanel, resource: number): HTMLElement =>
    panel.element.querySelector<HTMLElement>(`[data-resource="${resource}"]`)!;
  const arm = (panel: CatapultPanel, resource: number): HTMLButtonElement =>
    row(panel, resource).querySelector<HTMLButtonElement>("[data-arm]")!;
  const tier = (panel: CatapultPanel, id: string): HTMLButtonElement =>
    panel.element.querySelector<HTMLButtonElement>(`[data-bomb="${id}"]`)!;
  const selected = (panel: CatapultPanel, resource: number): string[] =>
    [...row(panel, resource).querySelectorAll<HTMLButtonElement>("[data-bomb]")]
      .filter((button) => button.getAttribute("aria-pressed") === "true")
      .map((button) => button.dataset["bomb"] ?? "");

  it("lays out one row per resource with every tier as a segment, not a tile each", () => {
    const panel = new CatapultPanel({ catapultLevel: 3, onPick: () => {} }).mount(document.body);
    panel.update(view());
    const rows = [...panel.element.querySelectorAll<HTMLElement>(".attack-catapult__row")];
    expect(rows.map((one) => one.dataset["resource"])).toEqual(["1", "2", "3", "4"]);
    expect(visible(tiles(panel, "bomb"))).toEqual([
      "tw0", "tw1", "tw2", "pb0", "pb1", "pb2", "pb3", "pu0", "pu1", "pu2", "pu3",
      "gj0", "gj1", "gj2", "gj3",
    ]);
    // Four Arm buttons, one per row, and the cost on each segment.
    expect(panel.element.querySelectorAll("[data-arm]")).toHaveLength(4);
    expect(tier(panel, "pb3").textContent).toBe("Massive10M");
    expect(tier(panel, "tw1").textContent).toBe("Big100K");
    // The putty row tells the truth about what putty does: speed, armour, time.
    expect(panel.element.querySelectorAll(".attack-picker__badge")).toHaveLength(0);
    panel.update(view({ creepsAlive: 3 }));
    // The effect as icons and numbers; the words on hover (owner, desk 18 Dec 2026).
    expect(row(panel, 3).querySelector(".attack-catapult__detail")!.textContent).toBe("x1.440%15s");
    expect(row(panel, 3).querySelector<HTMLElement>(".attack-catapult__detail")!.title).toBe(
      "Enrages your monsters: speed x1.4, armour 40%, 15 s",
    );
    expect(row(panel, 3).textContent).not.toContain("no effect");
    expect(puttyText(BOMBS.find((one) => one.id === "pu3")!)).toBe(
      "Enrages your monsters: speed x2, armour 90%, 40 s",
    );
    expect(tier(panel, "pu1").title).toContain("Enrages your monsters");
    expect(row(panel, 2).querySelector<HTMLElement>(".attack-catapult__detail")!.title).toMatch(/damage per building/);
    panel.destroy();
  });

  it("draws the sizes as the speed switch's pills: shared buttons in a group, the choice pressed (#89)", () => {
    const panel = new CatapultPanel({ catapultLevel: 3, onPick: () => {} }).mount(document.body);
    panel.update(view());
    const group = row(panel, 2).querySelector<HTMLElement>(".attack-catapult__tiers")!;
    expect(group.getAttribute("role")).toBe("group");
    expect(group.getAttribute("aria-label")).toBe("Pebbles bomb size");
    for (const button of group.querySelectorAll("button")) {
      expect(button.classList).toContain("btn");
      expect(button.classList).toContain("btn--ghost");
    }
    // One pressed per row, and the exact figure on hover for a greyed one.
    expect(selected(panel, 2)).toEqual(["pb1"]);
    expect(tier(panel, "pb3").disabled).toBe(true);
    expect(tier(panel, "pb3").title).toBe("Massive pebble bomb: costs 10,000,000");
    panel.destroy();
  });

  it("opens each row on its 100K tier when the pool covers it, else on 10K (owner, 9 Dec)", () => {
    const of = (resource: number) => BOMBS.filter((one) => one.resource === resource);
    // Exactly 100K, and far more: every resource opens on 100K, never 2M/5M/10M.
    expect(defaultTier(of(1), 100_000).id).toBe("tw1");
    expect(defaultTier(of(2), 200_000).id).toBe("pb1");
    expect(defaultTier(of(1), 20_000_000).id).toBe("tw1");
    expect(defaultTier(of(2), 20_000_000).id).toBe("pb1");
    expect(defaultTier(of(3), 20_000_000).id).toBe("pu1");
    // Only 10K affordable: the 10K tier.
    expect(defaultTier(of(1), 99_999).id).toBe("tw0");
    expect(defaultTier(of(2), 10_000).id).toBe("pb0");
    expect(defaultTier(of(3), 50_000).id).toBe("pu0");
    // Only the 10K tier offered: it, even with a rich pool.
    expect(defaultTier(of(2).slice(0, 1), 20_000_000).id).toBe("pb0");
    // Nothing affordable: the smallest, which the row then greys.
    expect(defaultTier(of(1), 5_000).id).toBe("tw0");
    expect(defaultTier(of(1), null).id).toBe("tw0");

    const panel = new CatapultPanel({ catapultLevel: 2, onPick: () => {} }).mount(document.body);
    panel.update(view({ pool: { r1: 50_000, r2: 3_000_000, r3: 0, r4: 0 } }));
    expect(selected(panel, 1)).toEqual(["tw0"]);
    expect(selected(panel, 2)).toEqual(["pb1"]);
    panel.destroy();
  });

  it("locks a row the catapult has not unlocked, and says which level it needs", () => {
    const panel = new CatapultPanel({ catapultLevel: 1, onPick: () => {} }).mount(document.body);
    panel.update(view({ creepsAlive: 3 }));
    expect(arm(panel, 1).disabled).toBe(false);
    for (const resource of [2, 3]) {
      expect(row(panel, resource).classList).toContain("attack-catapult__row--locked");
      expect(arm(panel, resource).disabled).toBe(true);
    }
    expect(row(panel, 2).textContent).toContain("Needs a level 2 Catapult");
    expect(row(panel, 3).textContent).toContain("Needs a level 3 Catapult");
    expect(tier(panel, "pb0").disabled).toBe(true);
    panel.destroy();
  });

  describe("the Goo Jam's row (beta 13)", () => {
    const rich = { r1: 0, r2: 0, r3: 0, r4: 100_000_000 };

    it("unlocks one size a Catapult level and shows the level a later one needs", () => {
      const panel = new CatapultPanel({ catapultLevel: 2, onPick: () => {} }).mount(document.body);
      panel.update(view({ pool: rich }));
      expect(arm(panel, 4).disabled).toBe(false);
      expect(["gj0", "gj1", "gj2", "gj3"].map((id) => tier(panel, id).disabled)).toEqual([false, false, true, true]);
      expect(tier(panel, "gj1").textContent).toBe("Big100K");
      expect(tier(panel, "gj2").textContent).toBe("HugeLv 3");
      expect(tier(panel, "gj2").title).toBe("Huge Goo Jam: needs a level 3 Catapult");
      expect(selected(panel, 4)).toEqual(["gj1"]);
      panel.destroy();
    });

    it("opens on a size the Catapult has at level 1", () => {
      const panel = new CatapultPanel({ catapultLevel: 1, onPick: () => {} }).mount(document.body);
      panel.update(view({ pool: rich }));
      expect(selected(panel, 4)).toEqual(["gj0"]);
      panel.destroy();
    });

    it("says what to tap once it is armed", () => {
      const panel = new CatapultPanel({ catapultLevel: 4, onPick: () => {} }).mount(document.body);
      const hint = (): string | null => panel.element.querySelector(".attack-picker__lead")!.textContent;
      panel.update(view({ pool: rich }));
      expect(hint()).toBe("Pick a size, arm it, then tap the yard.");
      panel.update(view({ pool: rich, armed: "gj3" }));
      expect(hint()).toBe("Tap towers or bunkers to jam them.");
      panel.update(view({ pool: rich, armed: "tw0" }));
      expect(hint()).toBe("Pick a size, arm it, then tap the yard.");
      panel.destroy();
    });

    it("says how long it holds: in full on wild monsters, half as long on a player", () => {
      const detail = (targetKind: "wild" | "main"): HTMLElement => {
        const panel = new CatapultPanel({ catapultLevel: 4, targetKind, onPick: () => {} }).mount(document.body);
        panel.update(view({ pool: rich }));
        tier(panel, "gj2").click();
        const line = row(panel, 4).querySelector<HTMLElement>(".attack-catapult__detail")!;
        panel.destroy();
        return line;
      };
      expect(detail("wild").textContent).toContain("15s");
      expect(detail("wild").title).toBe("Jams towers and bunkers for 15 seconds");
      expect(detail("main").textContent).toContain("7.5s");
      expect(detail("main").title).toBe("Jams towers and bunkers for 7.5 seconds");
    });
  });

  it("greys what cannot be paid for or was already fired, and says why", () => {
    const panel = new CatapultPanel({ catapultLevel: 2, onPick: () => {} }).mount(document.body);
    panel.update(view({ pool: { r1: 50_000, r2: 0, r3: 0, r4: 0 }, used: new Set([2]) }));
    expect(tier(panel, "tw0").disabled).toBe(false);
    expect(tier(panel, "tw1").disabled).toBe(true);
    expect(tier(panel, "tw1").title).toContain("costs");
    // The row is headed by the twig icon and what the attacker holds (#93).
    expect(spokenText(row(panel, 1))).toContain("Twigs 50,000");
    expect(row(panel, 1).querySelector(".attack-catapult__have")?.getAttribute("title")).toBe(
      "You have 50,000 twigs",
    );
    expect(arm(panel, 2).disabled).toBe(true);
    expect(row(panel, 2).textContent).toContain("Already fired");
    // The greyed Arm says it in a bubble on a tap; the effect line stays (window layout, rule 7).
    expect(arm(panel, 2).dataset["why"]).toBe("Already fired this attack.");
    expect(arm(panel, 2).parentElement!.classList.contains("why-wrap")).toBe(true);
    expect(row(panel, 2).querySelector<HTMLElement>(".attack-catapult__detail")!.title).toMatch(/damage per building/);
    panel.update(view({ pool: { r1: 5_000, r2: 0, r3: 0, r4: 0 } }));
    expect(arm(panel, 1).disabled).toBe(true);
    expect(row(panel, 1).textContent).toContain("Not enough");
    panel.update(view({ pool: null }));
    expect(arm(panel, 1).disabled).toBe(true);
    expect(row(panel, 1).textContent).toContain("could not be read");
    panel.destroy();
  });

  it("keeps putty locked until something is on the field", () => {
    const panel = new CatapultPanel({ catapultLevel: 3, onPick: () => {} }).mount(document.body);
    panel.update(view());
    expect(arm(panel, 3).disabled).toBe(true);
    expect(row(panel, 3).textContent).toContain("once your monsters are on the field");
    panel.update(view({ creepsAlive: 2 }));
    expect(arm(panel, 3).disabled).toBe(false);
    panel.destroy();
  });

  it("arms the selected tier, re-arms a new size, and un-arms on a second press", () => {
    const picks: (BombStats | null)[] = [];
    const panel = new CatapultPanel({ catapultLevel: 1, onPick: (bomb) => picks.push(bomb) }).mount(
      document.body,
    );
    panel.update(view());
    // A tier press only selects while nothing is armed.
    tier(panel, "tw0").click();
    expect(picks).toEqual([]);
    expect(selected(panel, 1)).toEqual(["tw0"]);
    arm(panel, 1).click();
    expect(picks[0]?.id).toBe("tw0");
    panel.update(view({ armed: "tw0" }));
    expect(arm(panel, 1).getAttribute("aria-pressed")).toBe("true");
    expect(arm(panel, 1).textContent).toBe("Armed");
    expect(arm(panel, 1).title).toContain("tap the yard to fire");
    // Changing size while armed arms the new size straight away.
    tier(panel, "tw1").click();
    expect(picks[1]?.id).toBe("tw1");
    panel.update(view({ armed: "tw1" }));
    arm(panel, 1).click();
    expect(picks[2]).toBeNull();
    panel.destroy();
  });

  it("says so when there is no catapult", () => {
    const panel = new CatapultPanel({ catapultLevel: 0, onPick: () => {} }).mount(document.body);
    expect(tiles(panel, "bomb")).toHaveLength(0);
    expect(panel.element.textContent).toContain("no Catapult");
    panel.destroy();
  });
});
