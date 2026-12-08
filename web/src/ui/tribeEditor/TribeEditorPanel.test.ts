// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import type { BaseLoadResponse } from "@/api/types";
import type { TribeEdit } from "@/game/tribeEditor/tribeEditSession";
import { TribeYardSim } from "@/game/tribeEditor/tribeYardSim";
import { TribeEditBar, TribePicker } from "./TribeEditorPanel";

const edit = (): TribeEdit => ({
  tribe: "abunaki",
  name: "Abunakki",
  level: 31,
  from: 31,
  saved: false,
  sim: new TribeYardSim({
    baseid: "0",
    buildingdata: { "1": { X: 0, Y: 0, t: 14, id: 1, l: 4 } },
    monsters: {},
    academy: {},
    lockerdata: {},
  } as unknown as BaseLoadResponse),
});

const bar = (onReset: () => Promise<string>, onSave: () => Promise<string> = async () => "saved") => {
  const host = document.createElement("div");
  document.body.append(host);
  return new TribeEditBar({ edit: edit(), onChanged: () => {}, onSave, onReset, onPick: () => {}, onExit: () => {} }).mount(
    host,
  );
};

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("TribeEditBar", () => {
  afterEach(() => document.body.replaceChildren());

  it("names the tribe and level on the save button", () => {
    expect(bar(async () => "").saveButton.textContent).toBe("Save as Abunakki level 31");
  });

  it("resets attacked camps only on the second click and shows the answer", async () => {
    const onReset = vi.fn(async () => "Reset 2 attacked camps: they use the saved yard now.");
    const shown = bar(onReset);
    shown.resetButton.click();
    await flush();
    expect(onReset).not.toHaveBeenCalled();
    expect(shown.resetButton.textContent).toBe("Click again to reset");

    shown.resetButton.click();
    await flush();
    expect(onReset).toHaveBeenCalledTimes(1);
    expect(shown.resetButton.textContent).toBe(TribeEditBar.RESET_LABEL);
    expect(document.body.textContent).toContain("Reset 2 attacked camps");
  });

  it("says when a reset fails", async () => {
    const shown = bar(async () => {
      throw new Error("Not found");
    });
    shown.resetButton.click();
    shown.resetButton.click();
    await flush();
    expect(document.body.textContent).toContain("Not reset: Not found");
    expect(shown.resetButton.disabled).toBe(false);
  });
});

describe("TribePicker", () => {
  afterEach(() => document.body.replaceChildren());

  const tribes = {
    error: 0,
    enabled: true as const,
    tribes: [{ id: "kozu" as const, name: "Kozu", levels: [30, 34], originals: [29], saved: [] }],
  };
  const inferno = {
    error: 0,
    enabled: true as const,
    sources: [
      { key: "blank", label: "Blank (Under Hall only)" },
      { key: "descent:1", label: "Descent yard 1" },
      { key: "moloch:214", label: "Moloch easy 1" },
    ],
    slots: [
      { id: "gauntlet" as const, name: "Gauntlet yard", max: 60, saved: [{ n: 4, label: "spiral", from: "blank", savedAt: "" }] },
      { id: "molochTier" as const, name: "Moloch tier yard", max: 99, saved: [] },
    ],
  };

  it("without the Inferno mode it is the Map Room 2 picker alone", () => {
    const picker = new TribePicker({ status: tribes, onOpen: async () => {} }).mount(document.body);
    expect(picker.modeButtons).toBeNull();
    expect(picker.infernoSelect).toBeNull();
  });

  it("lists saved Inferno yards with their number and label, and opens the one picked", async () => {
    const onOpen = vi.fn(async () => {});
    const onOpenInferno = vi.fn(async () => {});
    const picker = new TribePicker({ status: tribes, onOpen, inferno, onOpenInferno, initialMode: "inferno" }).mount(
      document.body,
    );
    const options = [...picker.infernoSelect!.options].map((one) => one.textContent);
    expect(options).toContain("Gauntlet yard 4 · spiral");
    expect(options).toContain("Descent yard 1");
    expect(picker.infernoSelect!.value).toBe("gauntlet:4");
    picker.openButton.click();
    await flush();
    expect(onOpenInferno).toHaveBeenCalledWith("gauntlet:4");
    expect(onOpen).not.toHaveBeenCalled();

    picker.modeButtons!.tribe!.click();
    expect(picker.modeButtons!.tribe!.getAttribute("aria-pressed")).toBe("true");
  });
});
