// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BaseLoadResponse, ChampionSaveEntry } from "@/api/types";
import {
  KRAMPUS_CLAIMING_LINE,
  KRAMPUS_NICE,
  KRAMPUS_UNLOCKED_LINE,
  KRAMPUS_UNLOCKED_TITLE,
  krampusClaimedStep,
  krampusHasRoom,
  krampusNoRoomStep,
  krampusStepLine,
  type KrampusStep,
} from "@/game/wasteland/krampusNotice";
import type { YardMounts } from "@/game/yard/yardPlugins";
import { setQuietLogin } from "@/game/quietLogin";
import { krampusPlugin, resetKrampusPlugin } from "./krampus";

/**
 * Krampus (patch 11.10, owner 17 Dec 2026: no claim button): where the claim
 * put him and what the pop-up says, and the plugin that shows "Krampus
 * unlocked" once on the main yard, claims him by itself as it shows (only
 * "Nice!", which closes it), and claims him again quietly on a later load,
 * or as soon as the yard gains room, when there was none.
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

const saveOf = (
  buildings: object[],
  champion: ChampionSaveEntry[] = [],
  krampusnotice = true,
  krampusclaim = true,
): BaseLoadResponse =>
  ({
    buildingdata: Object.fromEntries(buildings.map((one) => [String((one as { id: number }).id), one])),
    champion,
    krampusnotice,
    krampusclaim,
  }) as unknown as BaseLoadResponse;

describe("where the claim put Krampus, and what the pop-up says", () => {
  it("in the cage; no cage yet: build one; one going up: wait", () => {
    expect(krampusClaimedStep(saveOf([CAGE]), "cage")).toEqual({ kind: "inCage" });
    expect(krampusClaimedStep(saveOf([]), "cage")).toEqual({ kind: "buildCage" });
    expect(krampusClaimedStep(saveOf([{ ...CAGE, cB: 500 }]), "cage")).toEqual({ kind: "cageBuilding" });
    expect(krampusStepLine({ kind: "inCage" })).toBe("He is in your Champion Cage.");
  });

  it("frozen in the Chamber", () => {
    expect(krampusClaimedStep(saveOf([CAGE, CHAMBER], [fomor()]), "chamber")).toEqual({ kind: "inChamber" });
    expect(krampusStepLine({ kind: "inChamber" })).toBe("He waits frozen in your Champion Chamber.");
  });

  it("no room: build a Chamber, or wait for the one going up", () => {
    expect(krampusNoRoomStep(saveOf([CAGE], [fomor()]))).toEqual({ kind: "noRoomBuild" });
    expect(krampusNoRoomStep(saveOf([CAGE, { ...CHAMBER, cB: 900 }], [fomor()]))).toEqual({ kind: "noRoomWait" });
    expect(krampusStepLine({ kind: "noRoomBuild" })).toBe("Build a Champion Chamber to make room for him. He joins by himself.");
  });

  it("room, by the server's rule: a free cage, or a finished Chamber", () => {
    expect(krampusHasRoom(saveOf([CAGE]))).toBe(true);
    expect(krampusHasRoom(saveOf([]))).toBe(true);
    expect(krampusHasRoom(saveOf([CAGE], [fomor({ status: 1 })]))).toBe(true);
    expect(krampusHasRoom(saveOf([CAGE], [fomor()]))).toBe(false);
    expect(krampusHasRoom(saveOf([CAGE], [fomor({ status: 3 })]))).toBe(false);
    expect(krampusHasRoom(saveOf([CAGE, { ...CHAMBER, cB: 900 }], [fomor()]))).toBe(false);
    expect(krampusHasRoom(saveOf([CAGE, CHAMBER], [fomor()]))).toBe(true);
  });

  it("keeps the text short (the owner wants little text)", () => {
    const steps: KrampusStep[] = [
      { kind: "inCage" },
      { kind: "buildCage" },
      { kind: "cageBuilding" },
      { kind: "inChamber" },
      { kind: "claimed" },
      { kind: "noRoomBuild" },
      { kind: "noRoomWait" },
      { kind: "failed" },
    ];
    for (const step of steps) expect(krampusStepLine(step).split(" ").length).toBeLessThanOrEqual(13);
    expect(KRAMPUS_UNLOCKED_LINE.split(" ").length).toBeLessThanOrEqual(8);
  });
});

describe("the Krampus plugin", () => {
  let modal: HTMLDivElement;
  const seen = vi.fn(async () => ({ error: 0 }));

  type Run = (save: BaseLoadResponse) => unknown;
  const intoCage: Run = () => ({ ok: true, report: { added: true, into: "cage" }, completed: [] });
  const noRoom: Run = () => ({ ok: false, refusal: { reason: "krampusNoRoom", message: "server words", detail: {} } });

  const mount = (save: BaseLoadResponse, run: Run = intoCage, kind = "main") => {
    const scene = { plannerOpen: () => false, carrying: () => false };
    const listeners = new Set<() => void>();
    const store = {
      kind,
      save,
      run: vi.fn(async () => run(save)),
      subscribe: (listener: () => void) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
      /** The yard changed (as the store announces after every answer). */
      change(next: Partial<BaseLoadResponse>) {
        Object.assign(save, next);
        for (const listener of listeners) listener();
      },
    };
    const mounts = { store, overlay: { modal }, scene } as unknown as YardMounts;
    const teardown = krampusPlugin(mounts, seen);
    return { store, teardown };
  };
  const title = () => modal.querySelector(".panel__title, h2")?.textContent ?? "";
  const buttons = () => [...modal.querySelectorAll(".krampus-popup__actions button")].map((one) => one.textContent);
  const line = () => modal.querySelector(".krampus-popup__line")?.textContent ?? "";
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

  it("shows once, tells the server, claims him by itself, and has only Nice!", async () => {
    const { store } = mount(saveOf([CAGE]));
    expect(modal.textContent).toBe("");
    expect(store.run).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1_500);
    expect(title()).toContain(KRAMPUS_UNLOCKED_TITLE);
    expect(modal.textContent).toContain(KRAMPUS_UNLOCKED_LINE);
    expect(line()).toBe(KRAMPUS_CLAIMING_LINE);
    expect(seen).toHaveBeenCalledTimes(1);
    expect(store.run).toHaveBeenCalledTimes(1);
    expect(buttons()).toEqual([KRAMPUS_NICE]);

    await settle();
    expect(line()).toBe("He is in your Champion Cage.");
    expect(buttons()).toEqual([KRAMPUS_NICE]);
    (modal.querySelector(".krampus-popup__actions button") as HTMLButtonElement).click();
    expect(modal.querySelector(".popup-backdrop")).toBeNull();

    // The same load's yard opened again: neither shown nor claimed twice.
    const again = mount(saveOf([CAGE]));
    vi.advanceTimersByTime(5_000);
    await settle();
    expect(modal.textContent).toBe("");
    expect(again.store.run).not.toHaveBeenCalled();
    expect(seen).toHaveBeenCalledTimes(1);
  });

  it("frozen in the Chamber: says so", async () => {
    mount(saveOf([CAGE, CHAMBER], [fomor()]), () => ({ ok: true, report: { added: true, into: "chamber" }, completed: [] }));
    vi.advanceTimersByTime(1_500);
    await settle();
    expect(line()).toBe("He waits frozen in your Champion Chamber.");
  });

  it("no room: says to build a Chamber, then claims him once one is finished", async () => {
    const save = saveOf([CAGE], [fomor()]);
    let room = false;
    const { store } = mount(save, () =>
      room ? { ok: true, report: { added: true, into: "chamber" }, completed: [] } : noRoom(save),
    );
    vi.advanceTimersByTime(1_500);
    await settle();
    expect(line()).toBe("Build a Champion Chamber to make room for him. He joins by himself.");
    expect(modal.querySelector(".krampus-popup__line--refused")).not.toBeNull();
    expect(buttons()).toEqual([KRAMPUS_NICE]);

    // A Chamber going up is no room yet; finished, he joins by himself.
    store.change({ buildingdata: { ...save.buildingdata, 9: { ...CHAMBER, cB: 900 } } } as Partial<BaseLoadResponse>);
    await settle();
    expect(store.run).toHaveBeenCalledTimes(1);
    room = true;
    store.change({ buildingdata: { ...save.buildingdata, 9: { ...CHAMBER } } } as Partial<BaseLoadResponse>);
    await settle();
    expect(store.run).toHaveBeenCalledTimes(2);
    // Claimed: later changes ask nothing more.
    store.change({ buildingdata: { ...save.buildingdata } } as Partial<BaseLoadResponse>);
    await settle();
    expect(store.run).toHaveBeenCalledTimes(2);
  });

  it("shown already and still unclaimed: claims him quietly on the next load, no pop-up", async () => {
    const { store } = mount(saveOf([CAGE, CHAMBER], [fomor()], false, true));
    expect(store.run).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(5_000);
    await settle();
    expect(modal.textContent).toBe("");
    expect(seen).not.toHaveBeenCalled();
  });

  it("a failed call (the network): a quiet line, and the next load tries again", async () => {
    mount(saveOf([CAGE]), () => ({ ok: false, refusal: { reason: "error", message: "Network down", detail: {} } }));
    vi.advanceTimersByTime(1_500);
    await settle();
    expect(line()).toBe("He joins your champions on your next visit.");

    // The next load: shown already, the claim still open.
    const next = mount(saveOf([CAGE], [], false, true));
    expect(next.store.run).toHaveBeenCalledTimes(1);
  });

  it("claimed already elsewhere: says so and stops", async () => {
    mount(saveOf([CAGE]), () => ({ ok: false, refusal: { reason: "krampusClaimed", message: "You have claimed Krampus already.", detail: {} } }));
    vi.advanceTimersByTime(1_500);
    await settle();
    expect(line()).toBe("He is already one of your champions.");
    const next = mount(saveOf([CAGE], [], false, true));
    expect(next.store.run).not.toHaveBeenCalled();
  });

  it("a test server's quiet login: not shown, not claimed and the server not told", () => {
    setQuietLogin(true);
    try {
      const { store } = mount(saveOf([CAGE]));
      vi.advanceTimersByTime(5_000);
      expect(modal.textContent).toBe("");
      expect(seen).not.toHaveBeenCalled();
      expect(store.run).not.toHaveBeenCalled();
    } finally {
      setQuietLogin(false);
    }
  });

  it("does nothing when the claim is not open, or on an outpost", () => {
    const closed = mount(saveOf([CAGE], [], false, false));
    const outpost = mount(saveOf([CAGE]), undefined, "outpost");
    vi.advanceTimersByTime(5_000);
    expect(modal.textContent).toBe("");
    expect(seen).not.toHaveBeenCalled();
    expect(closed.store.run).not.toHaveBeenCalled();
    expect(outpost.store.run).not.toHaveBeenCalled();
  });

  it("waits while another popup is on screen", () => {
    const other = document.createElement("div");
    other.className = "popup-backdrop";
    document.body.append(other);
    const { store } = mount(saveOf([CAGE]));
    vi.advanceTimersByTime(3_000);
    expect(seen).not.toHaveBeenCalled();
    expect(store.run).not.toHaveBeenCalled();
    other.remove();
    vi.advanceTimersByTime(1_000);
    expect(seen).toHaveBeenCalledTimes(1);
    expect(store.run).toHaveBeenCalledTimes(1);
  });
});
