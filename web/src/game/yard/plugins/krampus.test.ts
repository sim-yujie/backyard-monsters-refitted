// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BaseLoadResponse, ChampionSaveEntry } from "@/api/types";
import { KRAMPUS_NICE, KRAMPUS_UNLOCKED_LINE, KRAMPUS_UNLOCKED_TITLE } from "@/game/wasteland/krampusNotice";
import type { YardMounts } from "@/game/yard/yardPlugins";
import { setQuietLogin } from "@/game/quietLogin";
import { krampusPlugin, resetKrampusPlugin } from "./krampus";

/**
 * Krampus (patch 11.10; raised in the cage like Korath since 14.2): the plugin
 * that shows "Krampus unlocked" once on the main yard with the next step,
 * settles the claim as it shows, and again on a later load when that failed.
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

describe("the Krampus plugin", () => {
  let modal: HTMLDivElement;
  const seen = vi.fn(async () => ({ error: 0 }));

  type Run = (save: BaseLoadResponse) => unknown;
  const settled: Run = () => ({ ok: true, report: {}, completed: [] });

  const mount = (save: BaseLoadResponse, run: Run = settled, kind = "main") => {
    const scene = { plannerOpen: () => false, carrying: () => false };
    const store = {
      kind,
      save,
      run: vi.fn(async () => run(save)),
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
    expect(line()).toBe("Open your Champion Cage to raise him.");
    expect(seen).toHaveBeenCalledTimes(1);
    expect(store.run).toHaveBeenCalledTimes(1);
    expect(buttons()).toEqual([KRAMPUS_NICE]);

    await settle();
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

  it("a full cage: the line says how to make room, and the claim still goes through", () => {
    const { store } = mount(saveOf([CAGE], [fomor()]));
    vi.advanceTimersByTime(1_500);
    expect(line()).toBe("Fomor is in your cage. Build a Champion Chamber to freeze it first.");
    expect(store.run).toHaveBeenCalledTimes(1);
  });

  it("shown already and still unclaimed: claims him quietly on the next load, no pop-up", async () => {
    const { store } = mount(saveOf([CAGE, CHAMBER], [fomor()], false, true));
    expect(store.run).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(5_000);
    await settle();
    expect(modal.textContent).toBe("");
    expect(seen).not.toHaveBeenCalled();
  });

  it("a failed call (the network): the next load tries again", async () => {
    mount(saveOf([CAGE]), () => ({ ok: false, refusal: { reason: "error", message: "Network down", detail: {} } }));
    vi.advanceTimersByTime(1_500);
    await settle();

    // The next load: shown already, the claim still open.
    const next = mount(saveOf([CAGE], [], false, true));
    expect(next.store.run).toHaveBeenCalledTimes(1);
  });

  it("claimed already elsewhere: stops", async () => {
    mount(saveOf([CAGE]), () => ({ ok: false, refusal: { reason: "krampusClaimed", message: "You have claimed Krampus already.", detail: {} } }));
    vi.advanceTimersByTime(1_500);
    await settle();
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
