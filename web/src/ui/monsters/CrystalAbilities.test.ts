// @vitest-environment jsdom
import { existsSync, readdirSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ChampionSaveEntry } from "@/api/types";
import {
  CHAMPION_ABILITIES,
  abilitiesUnlocked,
  canTakeCrystal,
  crystalsHeld,
  crystalsPaidOnLoad,
} from "@/game/events/crystals";
import { QUALITY_KEY } from "@/game/quality";
import { CrystalAbilities, abilityIconUrl, ownedChampion, showCrystalEarned, unlockNote } from "./CrystalAbilities";

/**
 * The Champion tab's Abilities view (Monster Madness crystals, 27 Nov 2026):
 * the counts it reads, each row's states, and Unlock through a confirm.
 */

const rewards = (crystals: number, counts: Record<string, number>, korath = 0) => ({
  mmCrystals: { id: "mmCrystals", value: crystals },
  championAbilities: { id: "championAbilities", value: counts },
  korathPower: { id: "korathPower", value: korath },
});

const gorgo: ChampionSaveEntry = { t: 1, l: 6, hp: 1, pl: 3, status: 0 } as ChampionSaveEntry;
const korath: ChampionSaveEntry = { t: 4, l: 4, hp: 1, pl: 1, status: 1 } as ChampionSaveEntry;

afterEach(() => document.body.replaceChildren());

describe("crystal counts", () => {
  it("reads the crystals and each champion's abilities forgivingly", () => {
    const held = rewards(3, { "1": 2, "2": 9 }, 1);
    expect(crystalsHeld(held)).toBe(3);
    expect(abilitiesUnlocked(held, 1)).toBe(2);
    expect(abilitiesUnlocked(held, 2)).toBe(3);
    expect(abilitiesUnlocked(held, 3)).toBe(0);
    expect(abilitiesUnlocked(held, 4)).toBe(1);
    expect(abilitiesUnlocked(held, 5)).toBe(0);
    expect(crystalsHeld(null)).toBe(0);
  });

  it("says when an ability waits for its champion or his level", () => {
    const fire = { id: "breathOfFire", name: "Breath of Fire", line: "", fromLevel: 4 } as const;
    expect(unlockNote(4, fire, null)).toBe("Get Korath to unlock it.");
    expect(unlockNote(4, fire, { level: 2 })).toBe("Needs Korath at level 4.");
    // Unlocked already, his Breath of Fire still waits for level 4 in a fight (Flash's gate).
    expect(unlockNote(4, fire, { level: 2 }, true)).toBe("Works from Korath level 4.");
    expect(unlockNote(4, fire, { level: 5 })).toBeNull();
    expect(ownedChampion([gorgo, korath], 4)).toEqual({ level: 4, frozen: true });
    expect(ownedChampion([gorgo], 2)).toBeNull();
    // A juiced champion is not owned (status 2), as the server's rule (owner, 29 Nov 2026).
    expect(ownedChampion([{ ...gorgo, status: 2 } as ChampionSaveEntry], 1)).toBeNull();
  });
});

describe("the Abilities view", () => {
  const view = (crystals: number, crystal = vi.fn()) => {
    const save = { rewards: rewards(crystals, { "1": 2 }, 1), champion: [gorgo, korath] };
    const panel = new CrystalAbilities({ read: () => save, actions: { crystal }, popups: () => document.body });
    document.body.append(panel.element);
    panel.render();
    return { panel, save, crystal };
  };

  it("shows the crystals, four champions and their slots' states", () => {
    view(2);
    expect(document.querySelector(".crystal-abilities__count")?.textContent).toBe("2");
    expect(document.querySelector(".crystal-abilities__total")?.textContent).toBe("3 / 12 unlocked");
    const rows = [...document.querySelectorAll(".crystal-row")];
    expect(rows.map((row) => (row as HTMLElement).dataset.type)).toEqual(["1", "2", "3", "4"]);
    const states = (row: Element) =>
      [...row.querySelectorAll(".crystal-slot")].map((slot) => slot.className.match(/--(unlocked|next|locked)/)?.[1]);
    expect(states(rows[0]!)).toEqual(["unlocked", "unlocked", "next"]);
    // Drull not owned: no Next, his first slot says "Not owned" (owner, 29 Nov 2026).
    expect(states(rows[1]!)).toEqual(["locked", "locked", "locked"]);
    expect(rows[1]!.querySelector(".crystal-slot__next")?.textContent).toBe("Not owned");
    expect(rows[1]!.querySelector(".crystal-slot__next")?.classList.contains("crystal-slot__next--unowned")).toBe(true);
    expect(rows[1]!.classList.contains("crystal-row--unowned")).toBe(true);
    // Every slot shows the level it needs: 3, 4, 5 (owner, 29 Nov 2026).
    expect([...rows[3]!.querySelectorAll(".crystal-slot__gate")].map((gate) => gate.textContent)).toEqual([
      "Lv 3+",
      "Lv 4+",
      "Lv 5+",
    ]);
  });

  it("shows an ability grey until it is unlocked, then in colour in its champion's crystal colour, with no tick (owner, 30 Nov 2026)", () => {
    view(2);
    const gorgoRow = document.querySelectorAll<HTMLElement>(".crystal-row")[0]!;
    expect(gorgoRow.style.getPropertyValue("--crystal-shade")).toBe("40 86 226");
    const icons = [...gorgoRow.querySelectorAll<HTMLImageElement>(".crystal-slot__icon")].map((one) => one.getAttribute("src"));
    // Two unlocked in colour; the next one still grey.
    expect(icons[0]).toMatch(/stone-skin\.webp$/);
    expect(icons[1]).toMatch(/chest-pound\.webp$/);
    expect(icons[2]).toMatch(/ground-slam\.locked\.webp$/);
    expect(document.querySelector(".crystal-slot__tick")).toBeNull();
    expect(document.querySelectorAll<HTMLElement>(".crystal-row")[2]!.style.getPropertyValue("--crystal-shade")).toBe("148 66 238");
  });

  it("offers Unlock only on a champion the player owns: the others say Not owned (owner, 29 Nov 2026)", () => {
    view(2);
    const unlocks = [...document.querySelectorAll<HTMLButtonElement>(".crystal-row__unlock")];
    // Gorgo in the cage and frozen Korath: Unlock on; Drull and Fomor, never had: off.
    expect(unlocks.map((one) => one.disabled)).toEqual([false, true, true, false]);
    expect(unlocks[1]!.title).toBe("Not owned");
    expect(document.querySelectorAll(".crystal-row")[1]!.querySelector(".crystal-pill")?.textContent).toBe("Not owned");
  });

  it("keeps Unlock off until the champion has the next ability's level: 3, 4, 5 (owner, 29 Nov 2026)", () => {
    const drull = (l: number) => ({ t: 2, l, hp: 1, pl: 1, status: 0 }) as ChampionSaveEntry;
    for (const [level, off] of [[2, true], [3, false]] as const) {
      const save = { rewards: rewards(2, {}, 0), champion: [drull(level)] };
      const panel = new CrystalAbilities({ read: () => save, actions: { crystal: vi.fn() }, popups: () => document.body });
      document.body.replaceChildren(panel.element);
      panel.render();
      const row = document.querySelectorAll(".crystal-row")[1]!;
      const unlock = row.querySelector<HTMLButtonElement>(".crystal-row__unlock")!;
      expect(unlock.disabled).toBe(off);
      if (off) expect(unlock.title).toBe("Needs level 3");
      const gate = row.querySelector(".crystal-slot__gate")!;
      expect(gate.textContent).toBe("Lv 3+");
      expect(gate.classList.contains("crystal-slot__gate--met")).toBe(!off);
    }
  });

  it("offers no Unlock without a crystal, and none for a champion with all three", () => {
    view(0);
    const unlocks = [...document.querySelectorAll<HTMLButtonElement>(".crystal-row__unlock")];
    expect(unlocks).toHaveLength(4);
    expect(unlocks.every((one) => one.disabled)).toBe(true);
  });

  it("asks before spending, and spends on Unlock", async () => {
    // High Quality, no less-motion wish: the unlock moves.
    localStorage.setItem(QUALITY_KEY, "high");
    let held: { rewards: unknown } | null = null;
    const crystal = vi.fn(async () => {
      // The yard as the spend leaves it: Gorgo's third unlocked.
      if (held) held.rewards = rewards(0, { "1": 3 }, 1);
      return {
        ok: true as const,
        report: { type: 1, abilities: 3, crystals: 0, hasChampion: true, rewards: {} },
        completed: [],
      };
    });
    held = view(1, crystal).save;
    document.querySelectorAll<HTMLButtonElement>(".crystal-row__unlock")[0]!.click();
    await Promise.resolve();
    expect(document.querySelector(".crystal-dialog")?.textContent).toContain("Gorgo · Ground Slam");
    document.querySelector<HTMLButtonElement>(".crystal-dialog__go")!.click();
    await vi.waitFor(() => expect(crystal).toHaveBeenCalledWith(1));
    await vi.waitFor(() => expect(document.querySelector(".crystal-dialog--unlocked")).not.toBeNull());
    expect(document.querySelector(".crystal-dialog--unlocked .crystal-dialog__name")?.textContent).toBe("Ground Slam");
    // The crystal goes into the ability's gem: grey under, lit over, in Gorgo's colour.
    const embed = document.querySelector<HTMLElement>(".crystal-dialog--unlocked .crystal-embed")!;
    expect(embed.style.getPropertyValue("--crystal-shade")).toBe("40 86 226");
    expect(embed.querySelector(".crystal-embed__grey")?.getAttribute("src")).toMatch(/ground-slam\.locked\.webp$/);
    expect(embed.querySelector(".crystal-embed__lit")?.getAttribute("src")).toMatch(/ground-slam\.webp$/);
    // Behind it the slot stays grey; closing it turns the slot from grey to colour, once.
    expect(document.querySelector(".crystal-slot--fresh")).toBeNull();
    const holding = document.querySelector(".crystal-slot--holding");
    expect(holding?.querySelector(".crystal-slot__icon")?.getAttribute("src")).toMatch(/ground-slam\.locked\.webp$/);
    document.querySelector<HTMLButtonElement>(".crystal-dialog--unlocked .btn--primary")!.click();
    expect(document.querySelectorAll(".crystal-slot--fresh")).toHaveLength(1);
    expect(document.querySelector(".crystal-slot--holding")).toBeNull();
    expect(document.querySelector(".crystal-slot--fresh .crystal-slot__icon")?.getAttribute("src")).toMatch(/ground-slam\.webp$/);
    localStorage.removeItem(QUALITY_KEY);
  });

  it("on Low Quality shows the unlocked ability in colour at once: no crystal coming down, no turn", async () => {
    localStorage.setItem(QUALITY_KEY, "low");
    const crystal = spent(3);
    view(2, crystal);
    document.querySelectorAll<HTMLButtonElement>(".crystal-row__unlock")[0]!.click();
    await Promise.resolve();
    document.querySelector<HTMLButtonElement>(".crystal-dialog__go")!.click();
    await vi.waitFor(() => expect(document.querySelector(".crystal-dialog--unlocked")).not.toBeNull());
    expect(document.querySelector(".crystal-embed")?.classList.contains("crystal-embed--still")).toBe(true);
    expect(document.querySelector(".crystal-embed__fly")).toBeNull();
    document.querySelector<HTMLButtonElement>(".crystal-dialog--unlocked .btn--primary")!.click();
    expect(document.querySelector(".crystal-slot--fresh")).toBeNull();
    localStorage.removeItem(QUALITY_KEY);
  });

  const spent = (abilities: number) =>
    vi.fn(async () => ({
      ok: true as const,
      report: { type: 1, abilities, crystals: 1, hasChampion: true, rewards: {} },
      completed: [],
    }));

  it("asks once on a double click, and spends one crystal (B10-29)", async () => {
    const crystal = spent(3);
    view(2, crystal);
    const unlock = document.querySelectorAll<HTMLButtonElement>(".crystal-row__unlock")[0]!;
    unlock.click();
    unlock.click();
    await Promise.resolve();
    expect(document.querySelectorAll(".crystal-dialog")).toHaveLength(1);
    // Every Unlock waits while the confirm is up, another row's too.
    const rows = [...document.querySelectorAll<HTMLButtonElement>(".crystal-row__unlock")];
    expect(rows.every((one) => one.disabled)).toBe(true);
    rows[3]!.click();
    await Promise.resolve();
    expect(document.querySelectorAll(".crystal-dialog")).toHaveLength(1);
    document.querySelector<HTMLButtonElement>(".crystal-dialog__go")!.click();
    await vi.waitFor(() => expect(document.querySelector(".crystal-dialog--unlocked")).not.toBeNull());
    expect(crystal).toHaveBeenCalledTimes(1);
  });

  it("frees Unlock again when the confirm is cancelled", async () => {
    const crystal = spent(3);
    view(2, crystal);
    document.querySelectorAll<HTMLButtonElement>(".crystal-row__unlock")[0]!.click();
    await Promise.resolve();
    document.querySelector<HTMLButtonElement>(".crystal-dialog__cancel")!.click();
    await vi.waitFor(() =>
      expect(document.querySelectorAll<HTMLButtonElement>(".crystal-row__unlock")[0]!.disabled).toBe(false),
    );
    expect(crystal).not.toHaveBeenCalled();
  });

  it("shows the ability the server unlocked, not the one the row showed when clicked", async () => {
    // Korath reads none unlocked here, but another tab spent one first: the server unlocks his second.
    const crystal = vi.fn(async () => ({
      ok: true as const,
      report: { type: 4, abilities: 2, crystals: 1, hasChampion: true, rewards: {} },
      completed: [],
    }));
    view(2, crystal);
    document.querySelectorAll<HTMLButtonElement>(".crystal-row__unlock")[3]!.click();
    await Promise.resolve();
    document.querySelector<HTMLButtonElement>(".crystal-dialog__go")!.click();
    await vi.waitFor(() => expect(document.querySelector(".crystal-dialog--unlocked")).not.toBeNull());
    expect(document.querySelector(".crystal-dialog--unlocked .crystal-dialog__name")?.textContent).toBe("Breath of Fire");
  });
});

describe("crystals paid on a load (owner, 29 Nov 2026: a clear is never lost)", () => {
  it("adds up the clears paid and keeps the last count held", () => {
    expect(crystalsPaidOnLoad(undefined)).toBeNull();
    expect(crystalsPaidOnLoad([])).toBeNull();
    expect(crystalsPaidOnLoad([{ count: 1, held: 3 }])).toEqual({ count: 1, held: 3 });
    expect(crystalsPaidOnLoad([{ count: 1, held: 1 }, { count: 1, held: 2 }])).toEqual({ count: 2, held: 2 });
  });

  it("shows the usual Crystal earned pop-up, with how many", () => {
    const onSpend = vi.fn();
    showCrystalEarned(document.body, 2, onSpend, 2);
    const dialog = document.querySelector<HTMLElement>(".crystal-dialog--earned")!;
    expect(dialog.querySelector(".crystal-dialog__earned")?.textContent).toBe("+2 Crystals");
    expect(dialog.textContent).toContain("You hold 2.");
    [...dialog.querySelectorAll<HTMLButtonElement>("button")].find((one) => one.textContent === "Spend now")!.click();
    expect(onSpend).toHaveBeenCalledOnce();
  });
});

describe("when no owned champion can take a crystal (owner, 29 Nov 2026)", () => {
  const champ = (t: number, l: number, status = 0) => ({ t, l, hp: 1, pl: 1, status }) as ChampionSaveEntry;

  it("knows whether any owned champion has a locked ability at its level", () => {
    expect(canTakeCrystal({ rewards: rewards(1, {}), champion: [] })).toBe(false);
    expect(canTakeCrystal({ rewards: rewards(1, {}), champion: [champ(1, 2)] })).toBe(false);
    expect(canTakeCrystal({ rewards: rewards(1, {}), champion: [champ(1, 3)] })).toBe(true);
    expect(canTakeCrystal({ rewards: rewards(1, {}), champion: [champ(1, 3, 2)] })).toBe(false);
    expect(canTakeCrystal({ rewards: rewards(1, { "1": 3 }), champion: [champ(1, 6)] })).toBe(false);
    expect(canTakeCrystal({ rewards: rewards(1, { "1": 1 }), champion: [champ(1, 3)] })).toBe(false);
    expect(canTakeCrystal({ rewards: rewards(1, { "1": 1 }), champion: [champ(1, 3), champ(3, 3, 1)] })).toBe(true);
  });

  it("the Crystal earned pop-up says the next ability, and shows OK only when none can take it", () => {
    showCrystalEarned(document.body, 2, vi.fn());
    const spendable = document.querySelector<HTMLElement>(".crystal-dialog--earned")!;
    expect(spendable.querySelector(".crystal-dialog__line")?.textContent).toBe("Unlock your champion's next ability.");
    expect([...spendable.querySelectorAll("button.btn")].map((one) => one.textContent)).toContain("Spend now");
    document.body.replaceChildren();

    showCrystalEarned(document.body, 2, vi.fn(), 1, false);
    const saved = document.querySelector<HTMLElement>(".crystal-dialog--earned")!;
    expect([...saved.querySelectorAll(".crystal-dialog__actions button")].map((one) => one.textContent)).toEqual(["OK"]);
    saved.querySelector<HTMLButtonElement>(".crystal-dialog__ok")!.click();
    expect(document.querySelector(".crystal-dialog--earned")).toBeNull();
  });
});

describe("ability icons", () => {
  const all = Object.values(CHAMPION_ABILITIES).flat();
  const file = (ability: (typeof all)[number], locked = false) =>
    abilityIconUrl(ability, locked).replace(/^.*?\/(?=ui\/|status-icons\/)/, "");

  it("gives every ability its gem, lit and locked, on disk", () => {
    for (const ability of all) {
      for (const locked of [false, true]) {
        const onDisk = path.resolve(__dirname, "../../../public", file(ability, locked));
        expect(existsSync(onDisk), `${ability.id}${locked ? " (locked)" : ""}: ${onDisk}`).toBe(true);
      }
    }
  });

  it("gives every ability its own gem (Obsidian Hide no longer borrows Stone Skin's)", () => {
    const files = all.map((ability) => file(ability));
    expect(new Set(files).size).toBe(files.length);
    expect(file(all.find((a) => a.id === "obsidianHide")!)).toBe("ui/abilities/gem-c/obsidian-hide.webp");
  });

  it("keeps all twelve in the one gem set (owner's pick C), not the fight's status stickers", () => {
    for (const ability of all) {
      expect(file(ability), ability.id).toMatch(/^ui\/abilities\/gem-c\/[a-z-]+\.webp$/);
      expect(file(ability, true), ability.id).toMatch(/^ui\/abilities\/gem-c\/[a-z-]+\.locked\.webp$/);
    }
  });

  it("ships only the gem set: no square icons or other framings left in the folder", () => {
    const folder = path.resolve(__dirname, "../../../public/ui/abilities");
    expect(readdirSync(folder)).toEqual(["gem-c"]);
    const wanted = all.flatMap((ability) => [false, true].map((locked) => file(ability, locked).replace(/^.*\//, "")));
    expect(readdirSync(path.join(folder, "gem-c")).sort()).toEqual(wanted.sort());
  });
});
