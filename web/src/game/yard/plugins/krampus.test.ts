// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BaseLoadResponse, ChampionSaveEntry } from "@/api/types";
import {
  KRAMPUS_CLAIM_TEXT,
  KRAMPUS_UNLOCKED_LINE,
  KRAMPUS_UNLOCKED_TITLE,
  krampusClaimedStep,
  krampusNoRoomStep,
  krampusStepText,
  type KrampusStep,
} from "@/game/wasteland/krampusNotice";
import type { YardMounts } from "@/game/yard/yardPlugins";
import { setQuietLogin } from "@/game/quietLogin";
import { krampusPlugin, resetKrampusPlugin } from "./krampus";

/**
 * "Krampus unlocked" (patch 11.10): where the claim put him and what the
 * pop-up says, and the plugin that shows it once on the main yard when the
 * load asks, claims him from its button, then goes where he went.
 */

const NOW = 1_800_000_000;
const CAGE = { id: 3, t: 114, X: 0, Y: 0, l: 1 };
const CHAMBER = { id: 9, t: 119, X: 100, Y: 0, l: 1 };

const fomor = (overrides: Partial<ChampionSaveEntry> = {}): ChampionSaveEntry => ({
  t: 3,
  hp: 40_000,
  l: 6,
  ft: NOW + 3_600,
  fd: 0,
  fb: 0,
  pl: 1,
  status: 0,
  ...overrides,
});

const saveOf = (buildings: object[], champion: ChampionSaveEntry[] = [], krampusnotice = true): BaseLoadResponse =>
  ({
    buildingdata: Object.fromEntries(buildings.map((one) => [String((one as { id: number }).id), one])),
    champion,
    krampusnotice,
  }) as unknown as BaseLoadResponse;

describe("where the claim put Krampus, and what the pop-up says", () => {
  it("in the cage: open it; no cage yet: build one; one going up: wait", () => {
    expect(krampusClaimedStep(saveOf([CAGE]), "cage")).toEqual({ kind: "openCage", cage: 3 });
    expect(krampusClaimedStep(saveOf([]), "cage")).toEqual({ kind: "buildCage" });
    expect(krampusClaimedStep(saveOf([{ ...CAGE, cB: 500 }]), "cage")).toEqual({ kind: "cageBuilding" });
  });

  it("frozen in the Chamber: open it", () => {
    expect(krampusClaimedStep(saveOf([CAGE, CHAMBER], [fomor()]), "chamber")).toEqual({ kind: "openChamber", chamber: 9 });
  });

  it("no room: names the caged champion, and builds a Chamber or waits for one", () => {
    expect(krampusNoRoomStep(saveOf([CAGE], [fomor()]))).toEqual({ kind: "noRoomBuild", champion: "Fomor" });
    expect(krampusNoRoomStep(saveOf([CAGE, { ...CHAMBER, cB: 900 }], [fomor({ nm: "Frosty" })]))).toEqual({
      kind: "noRoomWait",
      champion: "Frosty",
    });
    const { line, button } = krampusStepText({ kind: "noRoomBuild", champion: "Fomor" });
    expect(line).toBe("No room: Fomor is in your cage. Build a Champion Chamber, then claim him on the Ice Throne's card.");
    expect(button).toBe("Build Chamber");
  });

  it("keeps the text short (the owner wants little text)", () => {
    const steps: KrampusStep[] = [
      { kind: "openCage", cage: 3 },
      { kind: "buildCage" },
      { kind: "cageBuilding" },
      { kind: "openChamber", chamber: 9 },
      { kind: "noRoomBuild", champion: "Fomor" },
      { kind: "noRoomWait", champion: "Fomor" },
    ];
    for (const step of steps) {
      const { line, button } = krampusStepText(step);
      expect(line.split(" ").length).toBeLessThanOrEqual(20);
      expect(button.length).toBeLessThanOrEqual(13);
    }
    expect(KRAMPUS_UNLOCKED_LINE.split(" ").length).toBeLessThanOrEqual(8);
  });
});

describe("the Krampus plugin", () => {
  let modal: HTMLDivElement;
  const seen = vi.fn(async () => ({ error: 0 }));

  const mount = (
    save: BaseLoadResponse,
    run: (save: BaseLoadResponse) => unknown = () => ({ ok: true, report: { added: true, into: "cage" }, completed: [] }),
    kind = "main",
  ) => {
    const scene = {
      plannerOpen: () => false,
      carrying: () => false,
      focusBuilding: vi.fn(),
      openBuildMenu: vi.fn(),
    };
    const store = { kind, save, run: vi.fn(async () => run(save)) };
    const mounts = { store, overlay: { modal }, scene } as unknown as YardMounts;
    const teardown = krampusPlugin(mounts, seen);
    return { scene, store, teardown };
  };
  const title = () => modal.querySelector(".panel__title, h2")?.textContent ?? "";
  const button = (text: string) => [...modal.querySelectorAll("button")].find((one) => one.textContent === text);
  const settle = async () => {
    for (let i = 0; i < 5; i++) await Promise.resolve();
  };

  beforeEach(() => {
    vi.useFakeTimers();
    resetKrampusPlugin();
    seen.mockClear();
    modal = document.createElement("div");
    document.body.append(modal);
  });
  afterEach(() => {
    vi.useRealTimers();
    document.body.replaceChildren();
  });

  it("shows once, tells the server, claims him from its button, then opens the cage", async () => {
    const { scene, store } = mount(saveOf([CAGE]));
    expect(modal.textContent).toBe("");
    vi.advanceTimersByTime(1_500);
    expect(title()).toContain(KRAMPUS_UNLOCKED_TITLE);
    expect(modal.textContent).toContain(KRAMPUS_UNLOCKED_LINE);
    expect(seen).toHaveBeenCalledTimes(1);

    button(KRAMPUS_CLAIM_TEXT.button)!.click();
    await settle();
    expect(store.run).toHaveBeenCalledTimes(1);
    expect(modal.textContent).toContain("He is in your Champion Cage.");
    button("Open Cage")!.click();
    expect(scene.focusBuilding).toHaveBeenCalledWith(3, true);
    expect(modal.querySelector(".popup-backdrop")).toBeNull();

    mount(saveOf([CAGE]));
    vi.advanceTimersByTime(5_000);
    expect(modal.textContent).toBe("");
    expect(seen).toHaveBeenCalledTimes(1);
  });

  it("frozen in the Chamber: says so and opens it", async () => {
    const { scene } = mount(saveOf([CAGE, CHAMBER], [fomor()]), () => ({ ok: true, report: { added: true, into: "chamber" }, completed: [] }));
    vi.advanceTimersByTime(1_500);
    button(KRAMPUS_CLAIM_TEXT.button)!.click();
    await settle();
    expect(modal.textContent).toContain("He waits frozen in your Champion Chamber.");
    button("Open Chamber")!.click();
    expect(scene.focusBuilding).toHaveBeenCalledWith(9, true);
  });

  it("no room: says what to do, and goes to the Build menu at the Chamber", async () => {
    const { scene } = mount(saveOf([CAGE], [fomor()]), () => ({
      ok: false,
      refusal: { reason: "krampusNoRoom", message: "server words", detail: {} },
    }));
    vi.advanceTimersByTime(1_500);
    button(KRAMPUS_CLAIM_TEXT.button)!.click();
    await settle();
    expect(modal.textContent).toContain("No room: Fomor is in your cage.");
    expect(modal.querySelector(".krampus-popup__line--refused")).not.toBeNull();
    button("Build Chamber")!.click();
    expect(scene.openBuildMenu).toHaveBeenCalledWith(119);
  });

  it("any other refusal: the server's words and OK", async () => {
    mount(saveOf([CAGE]), () => ({ ok: false, refusal: { reason: "krampusClaimed", message: "You have claimed Krampus already.", detail: {} } }));
    vi.advanceTimersByTime(1_500);
    button(KRAMPUS_CLAIM_TEXT.button)!.click();
    await settle();
    expect(modal.textContent).toContain("You have claimed Krampus already.");
    button("OK")!.click();
    expect(modal.querySelector(".popup-backdrop")).toBeNull();
  });

  it("a test server's quiet login: not shown and the server not told", () => {
    setQuietLogin(true);
    try {
      mount(saveOf([CAGE]));
      vi.advanceTimersByTime(5_000);
      expect(modal.textContent).toBe("");
      expect(seen).not.toHaveBeenCalled();
    } finally {
      setQuietLogin(false);
    }
  });

  it("does nothing when the load does not ask, or on an outpost", () => {
    mount(saveOf([CAGE], [], false));
    mount(saveOf([CAGE]), undefined, "outpost");
    vi.advanceTimersByTime(5_000);
    expect(modal.textContent).toBe("");
    expect(seen).not.toHaveBeenCalled();
  });

  it("waits while another popup is on screen", () => {
    const other = document.createElement("div");
    other.className = "popup-backdrop";
    document.body.append(other);
    mount(saveOf([CAGE]));
    vi.advanceTimersByTime(3_000);
    expect(seen).not.toHaveBeenCalled();
    other.remove();
    vi.advanceTimersByTime(1_000);
    expect(seen).toHaveBeenCalledTimes(1);
  });
});
