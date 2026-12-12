// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import type { WastelandEditorStatus } from "@/api/tribeEditor";
import type { BaseLoadResponse, YardResponse } from "@/api/types";
import type { WastelandEdit } from "@/game/tribeEditor/tribeEditSession";
import { TribeYardSim } from "@/game/tribeEditor/tribeYardSim";
import { TribePicker } from "./TribeEditorPanel";
import { WastelandEditBar, ringBand } from "./WastelandEditorPanel";

const yard = (frostmaw = true): BaseLoadResponse =>
  ({
    baseid: "0",
    type: "main",
    ...(frostmaw && { frostmaw: true }),
    buildingdata: {
      "0": { X: 0, Y: 0, t: 14, id: 0, l: 6 },
      "1": { X: 100, Y: 0, t: 163, id: 1, l: 2 },
      "2": { X: 200, Y: 0, t: 165, id: 2 },
    },
    monsters: {},
    academy: {},
    lockerdata: {},
  }) as unknown as BaseLoadResponse;

const status: WastelandEditorStatus = {
  error: 0,
  enabled: true,
  yards: [
    { n: 1, baseid: "301", ring: 0, kind: "leaf", toughness: 1, name: "Outer leaf 1, arm 1", label: "Outer leaf 1, arm 1", from: "live TH4 yard", savedAt: "", saved: true },
    { n: 19, baseid: "319", ring: 1, kind: "junction", toughness: 3, name: "Outer junction, arm 1", label: "moat", from: "live TH8 yard", savedAt: "", saved: true },
    { n: 43, baseid: "343", ring: 4, kind: "throne", toughness: 5, name: "Ice Throne", label: "Ice Throne", from: "live TH9 yard", savedAt: "", saved: true },
  ],
};

const edit = (): WastelandEdit => ({
  kind: "wasteland",
  n: 19,
  name: "Outer junction, arm 1",
  toughness: 3,
  frostTowers: [160, 161],
  // Gate's numbers (owner, 11 Dec 2026), as the server sends them.
  towerLevels: [
    { name: "Cannon/Sniper", level: 5, fort: 1 },
    { name: "Tesla/Laser/Aerial/Railgun", level: 4, fort: 1 },
    { name: "Quake/Magma", level: 3, fort: 0 },
    { name: "Bunker", level: 2, fort: 0 },
  ],
  viewOnly: false,
  label: "moat",
  status,
  sim: new TribeYardSim(yard()),
});

const call = (sim: TribeYardSim, path: string, body: Record<string, unknown> = {}) =>
  sim.handle("POST", `/api/:apiVersion/bm/${path}`, body as never);

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("the editor sim in a Wasteland yard", () => {
  it("builds what was asked: Frostmaw's defences straight, a normal defence stays itself, any number", async () => {
    const sim = new TribeYardSim(yard());
    const cannon = (await call(sim, "yard/build", { type: 20, x: 40, y: 60 })) as YardResponse<{ id: number }>;
    expect(sim.building(cannon.report!.id)?.t).toBe(20);
    const lance = (await call(sim, "yard/build", { type: 162, x: 400, y: 60 })) as YardResponse<{ id: number }>;
    expect(sim.building(lance.report!.id)?.t).toBe(162);
    const cells = Array.from({ length: 500 }, (_, index) => [index * 20, 300]);
    await call(sim, "yard/build/walls", { type: 165, cells: JSON.stringify(cells) });
    const types = Object.values(sim.buildings()).map((one) => one.t);
    expect(types.filter((t) => t === 165)).toHaveLength(501);
  });

  it("takes Frostmaw towers to level 5, walls and traps stay at 1", () => {
    const sim = new TribeYardSim(yard());
    expect(sim.setLevel(1, 9)).toBe(5);
    expect(sim.setLevel(2, 3)).toBe(1);
    expect(sim.nameOf(163)).toBe("Snowball Mortar");
  });

  it("leaves a normal yard's builds as they are", async () => {
    const sim = new TribeYardSim(yard(false));
    const cannon = (await call(sim, "yard/build", { type: 20, x: 40, y: 60 })) as YardResponse<{ id: number }>;
    expect(sim.building(cannon.report!.id)?.t).toBe(20);
  });
});

describe("WastelandEditBar", () => {
  afterEach(() => document.body.replaceChildren());

  it("names the yard, its ring's levels and its defences, and saves with the label", async () => {
    const onSave = vi.fn(async (label: string) => ({ status, message: `saved ${label}` }));
    const one = edit();
    const bar = new WastelandEditBar({ edit: one, onChanged: () => {}, onSave, onPick: () => {}, onExit: () => {} }).mount(
      document.body,
    );
    expect(bar.saveButton.textContent).toBe("Save Wasteland yard 19");
    expect(document.body.textContent).toContain("19. Outer junction, arm 1 · Frost Spire + Aurora Beacon · toughness 3");
    expect(document.body.textContent).toContain(
      "levels frost 3, Cannon/Sniper 5+F1, Tesla/Laser/Aerial/Railgun 4+F1, Quake/Magma 3, Bunker 2",
    );
    expect(document.body.textContent).toContain("1 Snowball Mortar · 1 Rime Wall");
    expect(bar.labelInput.value).toBe("moat");
    bar.labelInput.value = "ice moat";
    bar.saveButton.click();
    await flush();
    expect(onSave).toHaveBeenCalledWith("ice moat");
    expect(one.label).toBe("ice moat");
    expect(document.body.textContent).toContain("saved ice moat");
  });

  it("sets a selected tower's level with one button per level, and every one of its type at once", () => {
    const one = edit();
    one.sim.buildings()["3"] = { X: 300, Y: 0, t: 163, id: 3, l: 4 } as never;
    const onChanged = vi.fn();
    const bar = new WastelandEditBar({ edit: one, onChanged, onSave: async () => ({ status, message: "" }), onPick: () => {}, onExit: () => {} }).mount(
      document.body,
    );
    expect(document.body.textContent).toContain("Click a building in the yard to set its level.");
    bar.select(1);
    expect(document.body.textContent).toContain("Snowball Mortar (#1)");
    expect(document.body.textContent).toContain("Level 2 (1–5)");
    const levels = [...document.querySelectorAll<HTMLButtonElement>(".tribe-editor__level")];
    expect(levels.map((node) => node.textContent)).toEqual(["1", "2", "3", "4", "5"]);
    expect(levels.map((node) => node.getAttribute("aria-pressed"))).toEqual(["false", "true", "false", "false", "false"]);
    levels[4]!.click();
    expect(one.sim.building(1)?.l).toBe(5);
    expect(onChanged).toHaveBeenCalled();
    const all = document.querySelector<HTMLButtonElement>(".tribe-editor__all")!;
    expect(all.textContent).toBe("All 2 Snowball Mortars → 5");
    all.click();
    expect(one.sim.building(3)?.l).toBe(5);
    expect(document.querySelector<HTMLButtonElement>(".tribe-editor__all")!.disabled).toBe(true);
    // A Rime Wall has one level: no buttons.
    bar.select(2);
    expect(document.body.textContent).toContain("Level 1 (it has one level)");
    expect(document.querySelectorAll(".tribe-editor__level")).toHaveLength(0);
    expect(ringBand(5, [{ name: "Cannon/Sniper", level: 8, fort: 4 }])).toBe("frost 5, Cannon/Sniper 8+F4");
    expect(ringBand(1, [{ name: "Bunker", level: 1, fort: 0 }])).toBe("frost 1, Bunker 1");
    expect(ringBand(1)).toBe("frost 1");
    expect(document.body.textContent).toContain("Frost Spire + Aurora Beacon");
  });

  it("a pool yard: view only, with steps through the pool", () => {
    const onPool = vi.fn();
    const pooled: WastelandEdit = { ...edit(), viewOnly: true, pool: { pick: 0, size: 79, th: 6 } };
    const bar = new WastelandEditBar({ edit: pooled, onChanged: () => {}, onSave: async () => ({ status, message: "" }), onPick: () => {}, onExit: () => {}, onPool }).mount(
      document.body,
    );
    expect(bar.saveButton.disabled).toBe(true);
    expect(bar.saveButton.textContent).toBe("View only: dealt per player");
    expect(document.body.textContent).toContain("Pool yard 1 of 79 (live TH6)");
    const [back, next] = [...document.querySelectorAll<HTMLButtonElement>(".tribe-editor__pool-step")];
    next!.click();
    back!.click();
    expect(onPool.mock.calls).toEqual([[1], [78]]);
  });

  it("switches to the 2D plan, and shows which view is on", () => {
    const onPlan2d = vi.fn();
    const bar = new WastelandEditBar({ edit: edit(), onChanged: () => {}, onSave: async () => ({ status, message: "" }), onPick: () => {}, onExit: () => {}, onPlan2d }).mount(
      document.body,
    );
    expect(bar.viewButtons["3d"].getAttribute("aria-pressed")).toBe("true");
    bar.viewButtons["2d"].click();
    expect(onPlan2d).toHaveBeenCalledOnce();
    bar.setView("2d");
    expect(bar.viewButtons["2d"].getAttribute("aria-pressed")).toBe("true");
    expect(bar.viewButtons["3d"].getAttribute("aria-pressed")).toBe("false");
  });
});

describe("TribePicker's Wasteland mode", () => {
  afterEach(() => document.body.replaceChildren());

  it("lists the 43 yards by ring and opens the one picked", async () => {
    const onOpenWasteland = vi.fn(async () => {});
    const picker = new TribePicker({
      status: { error: 0, enabled: true, tribes: [] },
      onOpen: async () => {},
      wasteland: status,
      onOpenWasteland,
      initialMode: "wasteland",
      initialWasteland: 19,
    }).mount(document.body);
    expect(picker.modeButtons?.wasteland?.getAttribute("aria-pressed")).toBe("true");
    const options = [...picker.wastelandSelect!.options].map((one) => one.textContent);
    expect(options).toEqual(["1. Outer leaf 1, arm 1", "19. Outer junction, arm 1 · moat", "43. Ice Throne"]);
    picker.openButton.click();
    await flush();
    expect(onOpenWasteland).toHaveBeenCalledWith(19);
  });
});
