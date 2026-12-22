// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BaseLoadResponse, BuildingData, FiredTrap, YardResponse } from "@/api/types";
import type { YardApi } from "@/api/yard";
import { repairActions, type RepairApi, type RepairReport } from "@/api/yardRepair";
import type { armTrapsAction } from "@/api/yardTraps";
import { YardStore } from "@/game/yard/YardStore";
import { Notices } from "@/ui/maproom/Notices";
import { YARD_PLUGINS, type YardMounts } from "../yardPlugins";
import { ATTACK_PLUGINS } from "@/game/attack/attackPlugins";
import { damageWindowPlugin, damageWindowYardPlugin, FIRST_LOOK_MS, RETRY_MS } from "./damageWindow";

/**
 * "Call the repairman!" on the own yard: when it opens (damage not being
 * repaired, the screen free, once a visit), and what its two answers do,
 * through the real store and repair queue with the server calls stubbed.
 */

const T0 = 2_000_000;

const snapper = (id: number, extra: Partial<BuildingData> = {}): BuildingData => ({
  id,
  t: 1,
  X: id * 40,
  Y: 0,
  ...extra,
});

/** The server's answer to Repair all: every damaged building now repairing. */
const answer = (buildings: BuildingData[]): YardResponse<RepairReport> =>
  ({
    error: 0,
    savetime: T0,
    currenttime: T0,
    completed: [],
    report: { started: buildings.filter((b) => b.hp !== undefined).map((b) => b.id), skipped: [], doneBy: T0 + 60 },
    buildingdata: Object.fromEntries(
      buildings.map((b) => [String(b.id), { ...b, ...(b.hp !== undefined && { rE: 1 }) }]),
    ),
    buildinghealthdata: {},
  }) as unknown as YardResponse<RepairReport>;

let notices: Notices;
let stop: (() => void) | void;
let busy: boolean;
let sound: ReturnType<typeof vi.fn>;
let openShop: ReturnType<typeof vi.fn>;
let api: RepairApi;
let store: YardStore;

const visit = (buildings: BuildingData[], options: { allowed?: boolean; firedtraps?: FiredTrap[]; arm?: typeof armTrapsAction } = {}): void => {
  api = {
    ids: vi.fn(),
    all: vi.fn(() => Promise.resolve(answer(buildings))),
    now: vi.fn(),
    finish: vi.fn(),
  } as unknown as RepairApi;
  store = new YardStore({
    save: {
      error: 0,
      currenttime: T0,
      savetime: T0,
      resources: { r1: 5000, r2: 5000, r3: 5000, r4: 0 },
      firedtraps: options.firedtraps ?? [],
      buildingdata: Object.fromEntries(buildings.map((b) => [String(b.id), b])),
      buildinghealthdata: {},
      storedata: {},
    } as unknown as BaseLoadResponse,
    api: { state: vi.fn() } as unknown as YardApi,
    clock: () => T0,
    timers: { set: () => 0, clear: () => undefined },
  });
  const mounts = {
    store,
    notices,
    overlay: { modal: document.body },
    scene: { openShop },
  } as unknown as YardMounts;
  stop = damageWindowPlugin({
    actions: repairActions(store, api),
    ...(options.arm ? { arm: options.arm } : {}),
    busy: () => busy,
    sound,
    allowed: () => options.allowed ?? true,
  })(mounts);
};

const leave = (): void => {
  if (typeof stop === "function") stop();
  stop = undefined;
};

const window_ = (): HTMLElement | null => document.querySelector(".damage-window");
const button = (name: RegExp): HTMLButtonElement => {
  const found = [...document.querySelectorAll<HTMLButtonElement>(".damage-window button")].find((one) =>
    name.test(one.textContent ?? ""),
  );
  if (!found) throw new Error(`no button ${name}`);
  return found;
};

beforeEach(() => {
  vi.useFakeTimers();
  document.body.replaceChildren();
  notices = new Notices().mount(document.body);
  busy = false;
  sound = vi.fn();
  openShop = vi.fn();
});

afterEach(() => {
  leave();
  notices.destroy();
  vi.useRealTimers();
});

describe("damageWindowPlugin", () => {
  it("is an own-yard plugin: mounted on the player's yards only, never on a visit or in a fight", () => {
    // YARD_PLUGINS mount on the own yard only (yardPlugins.ts: "Never on a visit");
    // a fight is the attack or raid scene, whose plugins are ATTACK_PLUGINS.
    expect(YARD_PLUGINS).toContain(damageWindowYardPlugin);
    expect(ATTACK_PLUGINS as unknown[]).not.toContain(damageWindowYardPlugin);
  });

  it("opens once the yard has loaded, counting damaged buildings not being repaired", async () => {
    visit([snapper(1, { hp: 100 }), snapper(2, { hp: 50 }), snapper(3, { hp: 50, rE: 1 }), snapper(4)]);
    expect(window_()).toBeNull();
    await vi.advanceTimersByTimeAsync(FIRST_LOOK_MS);
    expect(window_()).not.toBeNull();
    expect(document.querySelector(".panel__title")?.textContent).toBe("Call the repairman!");
    expect(document.querySelector(".damage-window__count")?.getAttribute("aria-label")).toBe(
      "Your base has 2 damaged buildings.",
    );
  });

  it("does not open when nothing is damaged", async () => {
    visit([snapper(1), snapper(2)]);
    await vi.advanceTimersByTimeAsync(FIRST_LOOK_MS + 10 * RETRY_MS);
    expect(window_()).toBeNull();
  });

  it("does not open when every damaged building is already repairing", async () => {
    visit([snapper(1, { hp: 100, rE: 1 }), snapper(2, { hp: 10, rE: 1 })]);
    await vi.advanceTimersByTimeAsync(FIRST_LOOK_MS + 10 * RETRY_MS);
    expect(window_()).toBeNull();
  });

  it("waits while something else has the screen, then opens", async () => {
    busy = true;
    visit([snapper(1, { hp: 100 })]);
    await vi.advanceTimersByTimeAsync(FIRST_LOOK_MS + 3 * RETRY_MS);
    expect(window_()).toBeNull();
    busy = false;
    await vi.advanceTimersByTimeAsync(RETRY_MS);
    expect(window_()).not.toBeNull();
  });

  it("stays shut under a test server's quiet login", async () => {
    visit([snapper(1, { hp: 100 })], { allowed: false });
    await vi.advanceTimersByTimeAsync(FIRST_LOOK_MS + 5 * RETRY_MS);
    expect(window_()).toBeNull();
  });

  it("Start the repairs: Repair all on the wire, Flash's repair sound, and the window goes", async () => {
    visit([snapper(1, { hp: 100 }), snapper(2, { hp: 50 })]);
    await vi.advanceTimersByTimeAsync(FIRST_LOOK_MS);
    button(/Start the repairs/).click();
    await vi.advanceTimersByTimeAsync(0);
    expect(window_()).toBeNull();
    expect(api.all).toHaveBeenCalledTimes(1);
    expect(api.now).not.toHaveBeenCalled();
    expect(sound).toHaveBeenCalledTimes(1);
    expect(openShop).not.toHaveBeenCalled();
    // The answer merged: both buildings are repairing now.
    expect(Object.values(store.save.buildingdata ?? {}).every((one) => one.rE)).toBe(true);
  });

  it("Repair Now: the same repairs, then the Shop on its Repairs card", async () => {
    visit([snapper(1, { hp: 100 })]);
    await vi.advanceTimersByTimeAsync(FIRST_LOOK_MS);
    button(/Repair Now/).click();
    await vi.advanceTimersByTimeAsync(0);
    expect(window_()).toBeNull();
    expect(api.all).toHaveBeenCalledTimes(1);
    // Paying happens in the Shop, priced as the building panel prices it: nothing bought here.
    expect(api.now).not.toHaveBeenCalled();
    expect(openShop).toHaveBeenCalledWith("repairs");
    expect(sound).not.toHaveBeenCalled();
  });

  it("opens once a visit: not again on the same visit, again on the next", async () => {
    const yard = [snapper(1, { hp: 100 })];
    visit(yard);
    await vi.advanceTimersByTimeAsync(FIRST_LOOK_MS);
    button(/Start the repairs/).click();
    await vi.advanceTimersByTimeAsync(FIRST_LOOK_MS + 10 * RETRY_MS);
    expect(window_()).toBeNull();
    leave();
    visit(yard);
    await vi.advanceTimersByTimeAsync(FIRST_LOOK_MS);
    expect(document.querySelectorAll(".damage-window")).toHaveLength(1);
  });

  it("closes without repairing when the yard goes", async () => {
    visit([snapper(1, { hp: 100 })]);
    await vi.advanceTimersByTimeAsync(FIRST_LOOK_MS);
    leave();
    expect(window_()).toBeNull();
    expect(api.all).not.toHaveBeenCalled();
  });

  it("a refused Repair all says why in the yard's notices", async () => {
    visit([snapper(1, { hp: 100 })]);
    api.all = vi.fn(() => Promise.reject(new Error("Repairs are off for a moment.")));
    await vi.advanceTimersByTimeAsync(FIRST_LOOK_MS);
    button(/Start the repairs/).click();
    await vi.advanceTimersByTimeAsync(0);
    expect(document.querySelector(".notice")?.textContent).toContain("Repairs are off for a moment.");
  });
});

/** Used traps (owner, 22 Dec 2026): one button beside the repairs, never a pop-up of their own. */
describe("used traps", () => {
  const traps: FiredTrap[] = [5, 6].map((id) => ({ t: 24, X: id * 40, Y: 200, at: 1, id }));

  it("alone open nothing, however many", () => {
    visit([snapper(1)], { firedtraps: traps });
    vi.advanceTimersByTime(FIRST_LOOK_MS + 5 * RETRY_MS);
    expect(window_()).toBeNull();
  });

  it("with damage: Arm all shows the count and price, arms, and leaves the repairs to be asked for", async () => {
    const arm = vi.fn(() => Promise.resolve({ ok: true })) as unknown as typeof armTrapsAction;
    visit([snapper(1, { hp: 5 })], { firedtraps: traps, arm });
    vi.advanceTimersByTime(FIRST_LOOK_MS);
    const all = button(/Arm all 2 traps/);
    expect(all.textContent).toContain("2,000");
    all.click();
    await Promise.resolve();
    expect(arm).toHaveBeenCalledWith(store, [5, 6]);
    expect(api.all).not.toHaveBeenCalled();
    expect(window_()).not.toBeNull();
  });

  it("Start the repairs arms nothing", async () => {
    const arm = vi.fn() as unknown as typeof armTrapsAction;
    visit([snapper(1, { hp: 5 })], { firedtraps: traps, arm });
    vi.advanceTimersByTime(FIRST_LOOK_MS);
    button(/Start the repairs/).click();
    await Promise.resolve();
    expect(api.all).toHaveBeenCalled();
    expect(arm).not.toHaveBeenCalled();
  });

  it("no used traps, no button", () => {
    visit([snapper(1, { hp: 5 })]);
    vi.advanceTimersByTime(FIRST_LOOK_MS);
    expect(document.querySelector(".damage-window .arm-all")).toBeNull();
  });
});
