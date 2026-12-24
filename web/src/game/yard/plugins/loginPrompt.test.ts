// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setAuthToken } from "@/api/http";
import type { LoginTipApi } from "@/api/loginTip";
import type { LoginTip, TipKind } from "@/game/loginPrompt/loginTips";
import { holdForBoard, releaseBoardHold, resetStartupGate, setBoardOpen } from "@/game/noticeBoard/startupGate";
import { setQuietLogin } from "@/game/quietLogin";
import { raidWatch } from "@/game/raid/raidWatch";
import { Popup } from "@/ui/Popup";
import type { YardMounts } from "../yardPlugins";
import { screenBusy } from "./announcements";
import { devLoginTip, followTip, loginPromptPlugin, resetLoginPrompt, SETTLE_MS, SHOWN_RETRY_MS } from "./loginPrompt";

const tipOfKind = (kind: TipKind): LoginTip =>
  (kind === "upgrade"
    ? { kind, building: { id: 28, type: 20, level: 1 }, monster: null, from: 1, to: 2 }
    : { kind, building: { id: 81, type: 8, level: 2 }, monster: { id: "C10", name: "Crabatron" } }) as unknown as LoginTip;

const prompt = (): HTMLElement | null => document.querySelector(".login-prompt");
/** Long enough for a look, the settle and the drawing. */
const wait = (ms = SETTLE_MS + 1_000): Promise<unknown> => vi.advanceTimersByTimeAsync(ms);

interface Setup {
  kinds?: readonly TipKind[];
  kind?: string;
  /** What the yard has to suggest; read afresh on each pick. */
  ready?: Set<TipKind>;
  claim?: LoginTipApi["claim"];
  guide?: string;
}

const mount = (setup: Setup = {}) => {
  const overlay = document.body.appendChild(document.createElement("div"));
  overlay.className = "overlay";
  const modal = overlay.appendChild(document.createElement("div"));
  const ready = setup.ready ?? new Set<TipKind>(["locker", "upgrade"]);
  const kinds = setup.kinds ?? ["locker", "academy", "lab", "hatchery", "upgrade"];
  const api = { claim: vi.fn(setup.claim ?? (async () => kinds)), shown: vi.fn((_kind: TipKind) => Promise.resolve() as Promise<unknown>), quiet: vi.fn(() => Promise.resolve() as Promise<unknown>) };
  const scene = { plannerOpen: () => false, carrying: vi.fn(() => false), openMonsters: vi.fn(), openUpgrade: vi.fn() };
  const mounts = {
    store: {
      kind: setup.kind ?? "main",
      save: { ...(kinds.length > 0 && { logintip: kinds }), onboarding: { guide: { state: setup.guide ?? "done" } } },
    },
    overlay: { modal },
    scene,
  } as unknown as YardMounts;
  const pick = (some: readonly TipKind[]): LoginTip | null => {
    const kind = some.find((one) => ready.has(one));
    return kind ? tipOfKind(kind) : null;
  };
  const stop = loginPromptPlugin({ api, pick })(mounts) as (() => void) | undefined;
  stops.push(() => stop?.());
  return { api, scene, mounts, modal, ready, stop };
};
const stops: (() => void)[] = [];

beforeEach(() => {
  vi.useFakeTimers();
  setAuthToken("login-1");
});

afterEach(() => {
  for (const stop of stops.splice(0)) stop();
  resetLoginPrompt();
  resetStartupGate();
  setQuietLogin(false);
  setAuthToken(null);
  raidWatch.set(null);
  document.body.replaceChildren();
  vi.useRealTimers();
});

describe("the login tip", () => {
  it("opens on a free yard and tells the server once it is drawn", async () => {
    const { api } = mount();
    await wait();
    expect(prompt()?.textContent).toContain("Your Locker is idle!");
    expect(prompt()?.textContent).toContain("Unlock Crabatron?");
    expect(api.shown.mock.calls).toEqual([["locker"]]);
  });

  it("does nothing when the load names no kind: not again today, level 9, or the guided start", async () => {
    const { api } = mount({ kinds: [] });
    await wait(60_000);
    expect(prompt()).toBeNull();
    expect(api.claim).not.toHaveBeenCalled();
  });

  it("stays shut on a quiet login, an outpost and the Inferno yard", async () => {
    setQuietLogin(true);
    const quiet = mount();
    await wait(10_000);
    setQuietLogin(false);
    const others = [mount({ kind: "outpost" }), mount({ kind: "inferno" })];
    await wait(10_000);
    expect(prompt()).toBeNull();
    for (const one of [quiet, ...others]) expect(one.api.claim).not.toHaveBeenCalled();
  });

  it("comes after the Notice Board: not while it decides or is open, but once it has closed", async () => {
    holdForBoard();
    const { api } = mount();
    await wait(4_000);
    expect(prompt()).toBeNull();
    setBoardOpen(true);
    releaseBoardHold();
    await wait(60_000);
    expect(prompt()).toBeNull();
    expect(api.claim).not.toHaveBeenCalled();
    setBoardOpen(false);
    await wait(SETTLE_MS - 100);
    expect(prompt()).toBeNull();
    await wait();
    expect(prompt()).not.toBeNull();
  });

  it("waits for another pop-up, a raid, Bob's guided start and a building in hand", async () => {
    const guided = mount({ guide: "active" });
    await wait(10_000);
    expect(guided.api.claim).not.toHaveBeenCalled();
    guided.stop?.();

    const { modal, scene } = mount();
    const other = new Popup({ title: "Weekend" }).mount(modal);
    await wait(10_000);
    expect(prompt()).toBeNull();
    other.close();
    raidWatch.set({ id: "r1", phase: "warning", warned: 1, attackAt: 9e9 } as never);
    await wait(10_000);
    expect(prompt()).toBeNull();
    raidWatch.set(null);
    scene.carrying.mockReturnValue(true);
    await wait(10_000);
    expect(prompt()).toBeNull();
    scene.carrying.mockReturnValue(false);
    await wait();
    expect(prompt()).not.toBeNull();
  });

  it("holds the other pop-ups while it is open, and goes when a raid comes", async () => {
    const { mounts } = mount();
    expect(screenBusy(mounts)).toBe(false);
    await wait();
    expect(screenBusy(mounts)).toBe(true);
    raidWatch.set({ id: "r1", phase: "warning", warned: 1, attackAt: 9e9 } as never);
    await wait(500);
    expect(prompt()).toBeNull();
    expect(screenBusy(mounts)).toBe(false);
  });

  it("picks again at the last moment: another tip when the first stopped being true", async () => {
    const ready = new Set<TipKind>(["locker", "upgrade"]);
    const { api } = mount({
      ready,
      claim: async () => {
        ready.delete("locker");
        return ["locker", "upgrade"];
      },
    });
    await wait();
    expect(prompt()?.textContent).toContain("A worker is free!");
    expect(api.shown.mock.calls).toEqual([["upgrade"]]);
  });

  it("shows nothing when nothing is true any more, and asks the server nothing for no tip", async () => {
    const ready = new Set<TipKind>(["locker"]);
    const gone = mount({ ready, claim: async () => (ready.clear(), ["locker"]) });
    await wait(10_000);
    expect(prompt()).toBeNull();
    expect(gone.api.shown).not.toHaveBeenCalled();
    resetLoginPrompt();
    const none = mount({ ready: new Set() });
    await wait(10_000);
    expect(none.api.claim).not.toHaveBeenCalled();
  });

  it("stays shut when another device has it, or the server cannot be reached", async () => {
    const second = mount({ claim: async () => [] });
    await wait(10_000);
    expect(second.api.claim).toHaveBeenCalledOnce();
    resetLoginPrompt();
    const offline = mount({ claim: () => Promise.reject(new Error("offline")) });
    await wait(10_000);
    expect(offline.api.claim).toHaveBeenCalledOnce();
    expect(prompt()).toBeNull();
  });

  it("is not counted when a pop-up beat it to the screen; it asks again after", async () => {
    let other: Popup | null = null;
    const setup = mount({
      claim: async () => {
        other ??= new Popup({ title: "Level up!" }).mount(document.querySelector<HTMLElement>(".overlay > div")!);
        return ["locker"];
      },
    });
    await wait(5_000);
    expect(prompt()).toBeNull();
    expect(setup.api.shown).not.toHaveBeenCalled();
    other!.close();
    await wait();
    expect(prompt()).not.toBeNull();
    expect(setup.api.claim).toHaveBeenCalledTimes(2);
    expect(setup.api.shown).toHaveBeenCalledOnce();
  });

  it("comes once a login: not when the yard opens again, but after the next login", async () => {
    const first = mount();
    await wait();
    first.stop?.();
    expect(prompt()).toBeNull();
    const again = mount();
    await wait(10_000);
    expect(prompt()).toBeNull();
    expect(again.api.claim).not.toHaveBeenCalled();
    setAuthToken("login-2");
    mount();
    await wait();
    expect(prompt()).not.toBeNull();
  });

  it("sends 'shown' once more when it did not get through", async () => {
    const { api } = mount();
    api.shown.mockRejectedValueOnce(new Error("offline"));
    await wait();
    await wait(SHOWN_RETRY_MS);
    expect(api.shown).toHaveBeenCalledTimes(2);
  });

  it("closes by Escape, the X and a tap outside, and does not come back", async () => {
    const ways: (() => void)[] = [
      () => document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })),
      () => prompt()!.querySelector<HTMLElement>("[aria-label^='Close']")!.click(),
      () => document.querySelector(".popup-backdrop")!.dispatchEvent(new Event("pointerdown", { bubbles: true })),
    ];
    for (const close of ways) {
      resetLoginPrompt();
      const { scene, stop } = mount();
      await wait();
      (document.activeElement as HTMLElement | null)?.blur();
      close();
      expect(prompt()).toBeNull();
      await wait(10_000);
      expect(prompt()).toBeNull();
      expect(scene.openMonsters).not.toHaveBeenCalled();
      stop?.();
    }
  });

  it("tells the server \"not again today\" only when the box is ticked, however it closes", async () => {
    for (const [tick, how] of [[false, "[aria-label^='Close']"], [true, "[aria-label^='Close']"], [true, ".login-prompt__go"]] as const) {
      resetLoginPrompt();
      const { api, stop } = mount();
      await wait();
      if (tick) prompt()!.querySelector<HTMLInputElement>(".login-prompt__quiet input")!.click();
      expect(api.quiet).not.toHaveBeenCalled();
      prompt()!.querySelector<HTMLElement>(how)!.click();
      expect(api.quiet).toHaveBeenCalledTimes(tick ? 1 : 0);
      stop?.();
    }
  });

  it("its button closes it and opens the building", async () => {
    const { scene } = mount();
    await wait();
    prompt()!.querySelector<HTMLElement>(".login-prompt__go")!.click();
    expect(prompt()).toBeNull();
    expect(scene.openMonsters).toHaveBeenCalledWith("unlock", { buildingId: 81, monster: "C10" });
  });
});

describe("followTip", () => {
  it("opens an upgrade on the building's Upgrade tab", () => {
    const scene = { openMonsters: vi.fn(), openUpgrade: vi.fn() };
    followTip(tipOfKind("upgrade"), scene);
    expect(scene.openUpgrade).toHaveBeenCalledWith(28);
    expect(scene.openMonsters).not.toHaveBeenCalled();
  });
});

describe("devLoginTip", () => {
  it("knows the five kinds and nothing else", () => {
    expect(devLoginTip("?loginTip=lab")).toBe("lab");
    expect(devLoginTip("?loginTip=laser")).toBeNull();
    expect(devLoginTip("?loginprompt=a")).toBeNull();
  });
});
