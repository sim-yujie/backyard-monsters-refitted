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
  label: "moat",
  status,
  sim: new TribeYardSim(yard()),
});

const call = (sim: TribeYardSim, path: string, body: Record<string, unknown> = {}) =>
  sim.handle("POST", `/api/:apiVersion/bm/${path}`, body as never);

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("the editor sim in a Wasteland yard", () => {
  it("builds a defence as Frostmaw's, by its role", async () => {
    const sim = new TribeYardSim(yard());
    const cannon = (await call(sim, "yard/build", { type: 20, x: 40, y: 60 })) as YardResponse<{ id: number }>;
    expect(sim.building(cannon.report!.id)?.t).toBe(163);
    await call(sim, "yard/build", { type: 115, x: 400, y: 60 });
    await call(sim, "yard/build/walls", { type: 17, cells: JSON.stringify([[0, 300], [20, 300]]) });
    const types = Object.values(sim.buildings()).map((one) => one.t);
    expect(types).toContain(161);
    expect(types.filter((t) => t === 165)).toHaveLength(3);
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
    expect(document.body.textContent).toContain("Open: 19. Outer junction, arm 1");
    expect(document.body.textContent).toContain("Towers here are level 3-4");
    expect(document.body.textContent).toContain("1 Snowball Mortar · 1 Rime Wall");
    expect(bar.labelInput.value).toBe("moat");
    bar.labelInput.value = "ice moat";
    bar.saveButton.click();
    await flush();
    expect(onSave).toHaveBeenCalledWith("ice moat");
    expect(one.label).toBe("ice moat");
    expect(document.body.textContent).toContain("saved ice moat");
  });

  it("sets a selected tower's level within 1-5", () => {
    const one = edit();
    const bar = new WastelandEditBar({ edit: one, onChanged: () => {}, onSave: async () => ({ status, message: "" }), onPick: () => {}, onExit: () => {} }).mount(
      document.body,
    );
    bar.select(1);
    expect(document.body.textContent).toContain("Snowball Mortar (#1)");
    expect(document.body.textContent).toContain("Level (1–5)");
    expect(ringBand(5)).toBe("5");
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
