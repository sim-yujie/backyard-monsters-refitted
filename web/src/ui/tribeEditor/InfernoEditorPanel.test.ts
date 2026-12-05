// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import type { InfernoEditorStatus } from "@/api/tribeEditor";
import type { BaseLoadResponse } from "@/api/types";
import type { InfernoEdit } from "@/game/tribeEditor/tribeEditSession";
import { TribeYardSim } from "@/game/tribeEditor/tribeYardSim";
import { InfernoEditBar, type InfernoSaveRequest } from "./InfernoEditorPanel";

const status = (gauntletSaved: { n: number; label: string }[] = []): InfernoEditorStatus => ({
  error: 0,
  enabled: true,
  sources: [{ key: "blank", label: "Blank (Under Hall only)" }],
  slots: [
    { id: "gauntlet", name: "Gauntlet yard", max: 60, saved: gauntletSaved.map((one) => ({ ...one, from: "blank", savedAt: "" })) },
    { id: "molochTier", name: "Moloch tier yard", max: 99, saved: [] },
  ],
});

const edit = (saved: { n: number; label: string }[] = [], slot: InfernoEdit["slot"] = null): InfernoEdit => ({
  kind: "inferno",
  from: slot ? `${slot.slot}:${slot.n}` : "descent:1",
  name: slot ? `Gauntlet yard ${slot.n}` : "Descent yard 1",
  slot,
  status: status(saved),
  sim: new TribeYardSim({
    baseid: "0",
    type: "inferno",
    buildingdata: { "0": { X: 0, Y: 0, t: 14, id: 0, l: 3 } },
    monsters: {},
    academy: {},
    lockerdata: {},
  } as unknown as BaseLoadResponse),
});

const bar = (
  shown: InfernoEdit,
  onSave: (request: InfernoSaveRequest) => Promise<{ status: InfernoEditorStatus; message: string }> = async () => ({
    status: status(),
    message: "saved",
  }),
) => {
  const host = document.createElement("div");
  document.body.append(host);
  return new InfernoEditBar({ edit: shown, onChanged: () => {}, onSave, onPick: () => {}, onExit: () => {} }).mount(host);
};

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("InfernoEditBar", () => {
  afterEach(() => document.body.replaceChildren());

  it("says the mode and the open slot, and offers the first free Gauntlet number", () => {
    const shown = bar(edit([{ n: 1, label: "sample - replace" }]));
    expect(document.body.textContent).toContain("Mode: Inferno · Gauntlet");
    expect(document.body.textContent).toContain("Open: new yard from Descent yard 1 (not saved yet)");
    expect(shown.saveButton.textContent).toBe("Save as Gauntlet yard 2");
  });

  it("names the Moloch tier slot when that kind is picked", () => {
    const shown = bar(edit());
    shown.slotSelect.value = "molochTier";
    shown.slotSelect.dispatchEvent(new Event("change"));
    expect(shown.saveButton.textContent).toBe("Save as Moloch tier yard 1");
    expect(document.body.textContent).toContain("Mode: Inferno · Moloch tier");
  });

  it("refuses a number past the last slot", () => {
    const shown = bar(edit());
    shown.numberInput.value = "61";
    shown.numberInput.dispatchEvent(new Event("input"));
    expect(shown.saveButton.disabled).toBe(true);
  });

  it("saves an empty slot at once, with the label typed", async () => {
    const onSave = vi.fn(async () => ({ status: status([{ n: 2, label: "spiral" }]), message: "Saved 1 buildings" }));
    const shown = bar(edit([{ n: 1, label: "a" }]), onSave);
    shown.labelInput.value = "  spiral ";
    shown.saveButton.click();
    await flush();
    expect(onSave).toHaveBeenCalledWith({ slot: "gauntlet", n: 2, label: "spiral", overwrite: false });
    expect(document.body.textContent).toContain("Open: Gauntlet yard 2 · spiral");
    // Saved now: the next save of that number asks first.
    expect(document.body.textContent).toContain("Gauntlet yard 2 is saved (spiral)");
  });

  it("asks again before overwriting a saved yard", async () => {
    const onSave = vi.fn(async () => ({ status: status([{ n: 1, label: "b" }]), message: "ok" }));
    const shown = bar(edit([{ n: 1, label: "a" }], { slot: "gauntlet", n: 1, label: "a" }), onSave);
    expect(shown.saveButton.textContent).toBe("Save as Gauntlet yard 1");
    shown.saveButton.click();
    await flush();
    expect(onSave).not.toHaveBeenCalled();
    expect(shown.saveButton.textContent).toBe("Click again to overwrite");
    shown.saveButton.click();
    await flush();
    expect(onSave).toHaveBeenCalledWith({ slot: "gauntlet", n: 1, label: "a", overwrite: true });
  });

  it("lists the eight Inferno defenders with a count and a level each", () => {
    bar(edit());
    expect(document.querySelectorAll(".tribe-editor__housing input")).toHaveLength(16);
    expect(document.body.textContent).toContain("Spurtz");
  });

  it("opens the 2D plan from its button", () => {
    const onPlan2d = vi.fn();
    const host = document.createElement("div");
    document.body.append(host);
    new InfernoEditBar({ edit: edit(), onChanged: () => {}, onSave: async () => ({ status: status(), message: "" }), onPick: () => {}, onExit: () => {}, onPlan2d }).mount(host);
    const plan = [...document.querySelectorAll("button")].find((one) => one.textContent === "2D plan");
    plan!.click();
    expect(onPlan2d).toHaveBeenCalledTimes(1);
  });
});
