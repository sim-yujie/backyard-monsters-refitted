// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { IdleWatch, type DisconnectReason } from "@/game/presence/idleWatch";
import { ProtectionWatch } from "@/game/presence/protectionWatch";
import { YardAttackWatch } from "@/game/presence/yardAttack";
import { YardAttackGuard } from "@/game/yard/yardAttackGuard";
import { YardViewBar, YARD_VIEW_TEXT } from "@/ui/YardViewBar";
import {
  dreamOnDisconnect,
  enterYardView,
  offerYardView,
  resetYardViewForTests,
  setYardViewDisconnect,
  yardViewActive,
  type YardViewEntry,
} from "./yardView";

/**
 * Owner, 18 Dec 2026: when the "Stay protected?" minute runs out with no tap,
 * or the idle "Still there?" countdown runs out (the same rules), and the
 * player is on their own yard, Daydream opens for them instead of the Away
 * screen; any tap wakes them; an attack while they dream does not wake them,
 * and the wake shows it. Wired as `App.ts` wires the real watches.
 */

const T0_MS = 1_900_000_000_000;
const serverNow = (): number => Math.floor(Date.now() / 1000);
const minutes = (count: number): number => count * 60_000;

let away: DisconnectReason[];
let entries: YardViewEntry[];
let offline: number;
let promptUp: boolean;
let warnUp: boolean;
let reloads: number;
let bar: YardViewBar | null;
let idle: IdleWatch;
let protection: ProtectionWatch;
let host: HTMLElement;

/** The app's half, as `App.ts`: the idle watch, the protection watch, and Daydream's offline switch. */
const startApp = (): void => {
  idle = new IdleWatch({
    // "Stay protected?" waits while "Still there?" is up (`App.ts` holdBack).
    onWarn: () => {
      warnUp = true;
      protection.suppress(true);
    },
    onCancelWarn: () => {
      warnUp = false;
      protection.suppress(false);
    },
    onDisconnect: (reason) => {
      if (dreamOnDisconnect()) return;
      away.push(reason);
    },
    now: () => Date.now(),
  });
  protection = new ProtectionWatch({
    onShow: () => {
      promptUp = true;
    },
    onHide: () => {
      promptUp = false;
    },
    onLapse: (lapsed) => idle.lapse(lapsed),
    stay: async () => ({ now: serverNow(), lastAction: serverNow() }),
    now: () => Date.now(),
  });
  setYardViewDisconnect(() => {
    offline += 1;
    warnUp = false;
    idle.defer();
    protection.stop();
    promptUp = false;
  });
  idle.hold();
  protection.hold();
  // The last real action: now.
  protection.hear({ now: serverNow(), lastAction: serverNow() });
};

/** The yard screen's half, as `YardScene.ts`: the own Modern main yard offers Daydream. */
const openOwnYard = (): (() => void) =>
  offerYardView({
    enter: (how) => {
      entries.push(how ?? {});
      bar = new YardViewBar(host, () => (reloads += 1), { wakeOnTap: how?.wakeOnTap ?? false });
      bar.mount();
    },
  });

/** Minutes pass with the mouse moving (input, but no real game action). */
const wiggleFor = (count: number): void => {
  for (let i = 0; i < count * 2; i += 1) {
    vi.advanceTimersByTime(30_000);
    if (yardViewActive() || away.length > 0) continue;
    window.dispatchEvent(new Event("pointermove"));
  }
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(T0_MS);
  away = [];
  entries = [];
  offline = 0;
  promptUp = false;
  warnUp = false;
  reloads = 0;
  bar = null;
  host = document.createElement("div");
  document.body.append(host);
});

afterEach(() => {
  bar?.destroy();
  idle.destroy();
  protection.stop();
  resetYardViewForTests();
  document.body.replaceChildren();
  vi.useRealTimers();
});

describe("Stay protected? ran out: Daydream on the own yard", () => {
  it("opens Daydream (offline, wake on tap) instead of the Away screen on the own yard", () => {
    startApp();
    openOwnYard();
    wiggleFor(9);
    expect(promptUp).toBe(true);
    expect(yardViewActive()).toBe(false);
    // The minute runs out with no tap.
    wiggleFor(1.5);
    expect(yardViewActive()).toBe(true);
    expect(entries).toEqual([{ wakeOnTap: true }]);
    expect(offline).toBe(1);
    expect(promptUp).toBe(false);
    expect(away).toEqual([]);
    // Nothing on screen until a tap, as a Daydream opened by hand.
    expect(bar!.shown).toBe(false);
  });

  it("changes nothing off the own yard (the map or any other screen): the Away screen, as today", () => {
    startApp();
    const leave = openOwnYard();
    // The player opened the map: the yard screen withdrew its offer.
    leave();
    wiggleFor(10.5);
    expect(away).toEqual(["protection"]);
    expect(yardViewActive()).toBe(false);
    expect(entries).toEqual([]);
  });

  it("changes nothing when the yard is not ready (planner or compare open, attack lock): the Away screen", () => {
    startApp();
    offerYardView({ enter: () => entries.push({}), ready: () => false });
    wiggleFor(10.5);
    expect(away).toEqual(["protection"]);
    expect(entries).toEqual([]);
  });


  it("does not fight the idle watch once Daydream is open: no idle disconnect, no second entry", () => {
    startApp();
    openOwnYard();
    // Opened by hand from the More fan, then left alone for an hour.
    expect(enterYardView()).toBe(true);
    vi.advanceTimersByTime(minutes(60));
    expect(away).toEqual([]);
    expect(entries).toEqual([{}]);
    expect(dreamOnDisconnect()).toBe(false);
  });
});

describe("Still there? ran out (ten minutes with no input): Daydream on the own yard, the same rules", () => {
  it("opens Daydream (offline, wake on tap) instead of the Away screen on the own yard", () => {
    startApp();
    openOwnYard();
    // No input at all: the "Still there?" countdown comes first.
    vi.advanceTimersByTime(minutes(9) + 1_000);
    expect(warnUp).toBe(true);
    expect(yardViewActive()).toBe(false);
    vi.advanceTimersByTime(minutes(1));
    expect(yardViewActive()).toBe(true);
    expect(entries).toEqual([{ wakeOnTap: true }]);
    expect(offline).toBe(1);
    expect(warnUp).toBe(false);
    expect(promptUp).toBe(false);
    expect(away).toEqual([]);
    expect(bar!.shown).toBe(false);
    // Left dreaming for an hour: nothing else happens.
    vi.advanceTimersByTime(minutes(60));
    expect(away).toEqual([]);
    expect(entries).toHaveLength(1);
    // A tap wakes them.
    window.dispatchEvent(new Event("pointerdown"));
    expect(reloads).toBe(1);
  });

  it("changes nothing off the own yard: the Away screen, as today", () => {
    startApp();
    openOwnYard()();
    vi.advanceTimersByTime(minutes(10) + 1_000);
    expect(away).toEqual(["idle"]);
    expect(yardViewActive()).toBe(false);
  });

  it("changes nothing when the yard is not ready: the Away screen", () => {
    startApp();
    offerYardView({ enter: () => entries.push({}), ready: () => false });
    vi.advanceTimersByTime(minutes(10) + 1_000);
    expect(away).toEqual(["idle"]);
    expect(entries).toEqual([]);
  });

  it("input during the countdown cancels it, as before: no Daydream", () => {
    startApp();
    openOwnYard();
    vi.advanceTimersByTime(minutes(9) + 30_000);
    expect(warnUp).toBe(true);
    window.dispatchEvent(new Event("pointermove"));
    expect(warnUp).toBe(false);
    vi.advanceTimersByTime(40_000);
    expect(yardViewActive()).toBe(false);
    expect(away).toEqual([]);
  });

  it("an attack while dreaming does not wake them", () => {
    startApp();
    openOwnYard();
    const watch = new YardAttackWatch({ check: () => {} });
    const yardReloads = vi.fn();
    const guard = new YardAttackGuard({
      watch,
      view: { show: () => {}, hide: () => {} },
      reload: yardReloads,
      asleep: yardViewActive,
    });
    vi.advanceTimersByTime(minutes(10) + 1_000);
    expect(yardViewActive()).toBe(true);
    watch.hear({ now: serverNow(), attack: { by: "Bramble", ends: serverNow() + 300 } });
    vi.advanceTimersByTime(minutes(2));
    watch.hear({ now: serverNow(), attack: null });
    expect(yardReloads).not.toHaveBeenCalled();
    expect(reloads).toBe(0);
    expect(yardViewActive()).toBe(true);
    guard.destroy();
  });
});

describe("Waking from a Daydream opened for the player", () => {
  it("any tap wakes them (reloads the game) at once, with no Back to game press", () => {
    startApp();
    openOwnYard();
    wiggleFor(10.5);
    expect(yardViewActive()).toBe(true);
    window.dispatchEvent(new Event("pointerdown"));
    expect(reloads).toBe(1);
    expect(bar!.shown).toBe(true);
    expect(host.textContent).toContain(YARD_VIEW_TEXT.waking);
    // Further taps while it reloads do not reload again.
    window.dispatchEvent(new Event("pointerdown"));
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "a" }));
    expect(reloads).toBe(1);
  });

  it("a key wakes them too", () => {
    startApp();
    openOwnYard();
    wiggleFor(10.5);
    window.dispatchEvent(new KeyboardEvent("keydown", { key: " " }));
    expect(reloads).toBe(1);
  });

  it("a Daydream opened by hand still only shows the bar on a tap", () => {
    startApp();
    openOwnYard();
    enterYardView();
    window.dispatchEvent(new Event("pointerdown"));
    expect(reloads).toBe(0);
    expect(bar!.shown).toBe(true);
    expect(host.textContent).toContain(YARD_VIEW_TEXT.back);
  });
});

describe("Attacked while dreaming", () => {
  const ATTACK = { by: "Bramble", ends: 0 };

  it("stays in Daydream through the attack, and the wake shows it", () => {
    startApp();
    openOwnYard();
    const watch = new YardAttackWatch({ check: () => {} });
    const lock: (string | null)[] = [];
    const yardReloads = vi.fn();
    const guard = new YardAttackGuard({
      watch,
      view: { show: (by) => lock.push(by), hide: () => lock.push("hidden") },
      reload: yardReloads,
      asleep: yardViewActive,
    });
    wiggleFor(10.5);
    expect(yardViewActive()).toBe(true);

    // An answer that was already on its way says the yard is attacked, then that it is over.
    watch.hear({ now: serverNow(), attack: { by: ATTACK.by, ends: serverNow() + 300 } });
    vi.advanceTimersByTime(minutes(3));
    watch.hear({ now: serverNow(), attack: null });
    // No wake: no yard reload, no page reload, still dreaming.
    expect(yardReloads).not.toHaveBeenCalled();
    expect(reloads).toBe(0);
    expect(yardViewActive()).toBe(true);
    guard.destroy();

    // The tap wakes them: the page reloads ...
    window.dispatchEvent(new Event("pointerdown"));
    expect(reloads).toBe(1);
    // ... and the fresh yard screen hears the attack still running and locks with the attacker's name.
    resetYardViewForTests();
    const fresh = new YardAttackWatch({ check: () => {} });
    fresh.hear({ now: serverNow(), attack: { by: ATTACK.by, ends: serverNow() + 120 } });
    const shownAfter: (string | null)[] = [];
    const after = new YardAttackGuard({
      watch: fresh,
      view: { show: (by) => shownAfter.push(by), hide: () => {} },
      reload: () => {},
      asleep: yardViewActive,
    });
    expect(after.locked).toBe(true);
    expect(shownAfter).toEqual([ATTACK.by]);
    after.destroy();
  });

  it("awake, the end of an attack still reloads the yard to show the damage", () => {
    const watch = new YardAttackWatch({ check: () => {} });
    const yardReloads = vi.fn();
    const guard = new YardAttackGuard({
      watch,
      view: { show: () => {}, hide: () => {} },
      reload: yardReloads,
      asleep: () => false,
    });
    watch.hear({ now: serverNow(), attack: { by: ATTACK.by, ends: serverNow() + 300 } });
    watch.hear({ now: serverNow(), attack: null });
    expect(yardReloads).toHaveBeenCalledTimes(1);
    guard.destroy();
    // The suite's afterEach tidies an app; give it one.
    startApp();
  });
});
