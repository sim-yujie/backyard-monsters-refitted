// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/api/http";
import type { RaidResult } from "@/api/raid";
import type { AttackMounts } from "@/game/attack/attackPlugins";
import type { AttackSessionState } from "@/game/attack/AttackSession";
import { battlePlugin } from "@/game/attack/plugins/battle";
import { CHRISTMAS_GIFT_TYPE, GIFT_BANNER, GIFT_BANNER_MS } from "@/game/gift/christmasGift";
import { TROJAN_HORSE_TYPE } from "@/game/trojan/trojanHorse";
import { TRAP_BANNER, TRAP_BANNER_MS } from "@/game/trojan/trojanText";
import { MOLOCH_RAID_GONE } from "@/game/inferno/emergenceText";
import { SheetQueue } from "@/game/attack/sheetQueue";
import { Notices } from "@/ui/maproom/Notices";
import {
  DOOR_OPEN_MS,
  LEAVE_LABEL,
  LEAVE_OFFER_MS,
  LEAVE_TEXT,
  RAID_PLUGINS,
  createRaidPlugin,
  finishNotice,
  raidPlugin,
} from "./raidPlugin";
import { consumeRaidNote, consumeRaidResult, resetRaidSession, type RaidRun } from "./raidSession";
import { DONT_PANIC } from "./raidText";

/**
 * The raid scene's package (issue #226 WP4): plays the server's waves, says
 * "Don't Panic!", and when the fight ends lands it and opens the yard.
 */

const RESULT: RaidResult = {
  id: "r1",
  tribe: "Kozu",
  at: 1_000,
  defended: false,
  health: 0.5,
  stolen: { r1: 10, r2: 0, r3: 0, r4: 0 },
  shiny: 0,
  damaged: [1],
  housedLost: 0,
};

const run = (trojan = false): RaidRun =>
  ({
    raid: { id: "r1", phase: "fighting", tribe: "Kozu", monsters: { C2: 3 }, attackAt: 1_000, warned: 1 },
    fight: {
      seed: 7,
      events: [{ kind: "raid", t: 0, x: 900, y: -700, r: 80, monsters: { C2: 3 } }, { kind: "fling", t: 5 }],
      tick: 480,
      seconds: 6,
      yard: { buildingdata: {}, buildinghealthdata: {}, resources: {} },
      defence: null,
    },
    save: {},
    ...(trojan ? { trojan: true } : {}),
  }) as unknown as RaidRun;

const fakeSession = () => {
  let phase: AttackSessionState["phase"] = "running";
  let tick = 0;
  const listeners = new Set<(state: AttackSessionState) => void>();
  const state = () => ({ phase, tick }) as AttackSessionState;
  return {
    playScript: vi.fn(),
    hold: vi.fn(),
    state,
    subscribe: (listener: (state: AttackSessionState) => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    end: () => {
      phase = "ended";
      for (const listener of listeners) listener(state());
    },
    /** Moves the playback's tick forward, as `advance` would each frame. */
    advanceTick: (next: number) => {
      tick = next;
      for (const listener of listeners) listener(state());
    },
  };
};

const mount = (
  finish: () => Promise<unknown>,
  withRun = true,
  theRun: RaidRun = run(),
  renderer: {
    setAnimFrame: ReturnType<typeof vi.fn>;
    yardToWorld: ReturnType<typeof vi.fn>;
  } = {
    setAnimFrame: vi.fn(),
    yardToWorld: vi.fn(),
  },
  holdSheets?: () => () => void,
  clearRaidImpl: () => void = () => {},
  playing?: () => boolean,
) => {
  const session = fakeSession();
  const hudSlot = document.createElement("span");
  const goToYard = vi.fn();
  const clearRaid = vi.fn(clearRaidImpl);
  const notices = new Notices();
  const mounts = {
    session,
    hudSlot,
    goToYard,
    notices,
    renderer,
    ...(withRun ? { raid: theRun } : {}),
    ...(playing ? { presentation: { playing } } : {}),
  } as unknown as AttackMounts;
  const plugin = createRaidPlugin({
    api: { finish: vi.fn(finish) as never },
    serverNow: () => 1_000,
    clearRaid,
    wait: async () => {},
    ...(holdSheets ? { holdSheets } : {}),
  });
  const teardown = plugin(mounts);
  return { session, hudSlot, goToYard, clearRaid, notices, renderer, teardown };
};

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

const HORSE_ID = 5;

const trojanRunWithHorse = (): RaidRun =>
  ({
    raid: { id: "r1", phase: "fighting", tribe: "wild", monsters: { C1: 2 }, attackAt: 1_000, warned: 1 },
    fight: {
      seed: 7,
      events: [
        { kind: "raid", t: 0, x: 820, y: -592, r: 0, monsters: { C1: 1 } },
        { kind: "raid", t: 40, x: 820, y: -592, r: 0, monsters: { C1: 1 } },
      ],
      tick: 960,
      seconds: 46,
      yard: {
        buildingdata: { [HORSE_ID]: { X: 0, Y: 0, t: TROJAN_HORSE_TYPE, id: HORSE_ID } },
        buildinghealthdata: {},
        resources: {},
      },
      defence: null,
    },
    save: {},
    trojan: true,
  }) as unknown as RaidRun;

afterEach(() => resetRaidSession());

describe("raidPlugin", () => {
  it("mounts with the battle layer alone", () => {
    expect(RAID_PLUGINS).toEqual([battlePlugin, raidPlugin]);
  });

  it("does nothing on any other attack", () => {
    const { session, hudSlot } = mount(async () => ({}), false);
    expect(session.playScript).not.toHaveBeenCalled();
    expect(hudSlot.children).toHaveLength(0);
  });

  it("plays the server's raid waves only, to its end tick, with Don't Panic!", () => {
    const { session, hudSlot } = mount(async () => ({}));
    expect(session.playScript).toHaveBeenCalledTimes(1);
    const [events, end] = session.playScript.mock.calls[0]!;
    expect(events).toHaveLength(1);
    expect(events[0].kind).toBe("raid");
    expect(end).toBe(480);
    expect(hudSlot.textContent).toBe("Don't Panic!");
  });

  it("lands the fight when it ends and opens the yard on the result", async () => {
    const t = mount(async () => ({ error: 0, result: RESULT }));
    t.session.end();
    await settle();
    expect(consumeRaidResult()).toEqual(RESULT);
    expect(t.clearRaid).toHaveBeenCalled();
    expect(t.goToYard).toHaveBeenCalledTimes(1);
  });

  it("lets the raiders still standing walk off before it opens the yard (raid timer, 20 Dec 2026)", async () => {
    let walking = true;
    const t = mount(async () => ({ error: 0, result: RESULT }), true, run(), undefined, undefined, undefined, () => walking);
    t.session.end();
    await settle();
    expect(consumeRaidResult()).toEqual(RESULT);
    await new Promise((resolve) => setTimeout(resolve, 250));
    expect(t.goToYard).not.toHaveBeenCalled();
    walking = false;
    await new Promise((resolve) => setTimeout(resolve, 250));
    expect(t.goToYard).toHaveBeenCalledTimes(1);
  });

  it("holds the sheet downloads while the finish is out, and lets go once it is back", async () => {
    let answer!: (value: unknown) => void;
    const order: string[] = [];
    const release = vi.fn(() => order.push("release"));
    const hold = vi.fn(() => {
      order.push("hold");
      return release;
    });
    const t = mount(
      () => {
        order.push("finish");
        return new Promise((resolve) => (answer = resolve));
      },
      true,
      run(),
      undefined,
      hold,
    );
    expect(hold).not.toHaveBeenCalled();
    t.session.end();
    await settle();
    expect(order).toEqual(["hold", "finish"]);
    expect(release).not.toHaveBeenCalled();
    answer({ error: 0, result: RESULT });
    await settle();
    expect(order).toEqual(["hold", "finish", "release"]);
    expect(t.goToYard).toHaveBeenCalledTimes(1);
    consumeRaidResult();
  });

  it("lets the sheet downloads go if the screen leaves while the finish is still out", async () => {
    const release = vi.fn();
    const t = mount(() => new Promise(() => {}), true, run(), undefined, () => release);
    t.session.end();
    await settle();
    expect(release).not.toHaveBeenCalled();
    t.teardown?.();
    expect(release).toHaveBeenCalledTimes(1);
  });

  it("finish goes out at once with paintings still coming: the queue holds two at most, and drops the rest", async () => {
    // The real queue over a loader that never finishes: a slow line.
    const started: string[] = [];
    const queue = new SheetQueue({
      load: (url) => {
        started.push(url);
        return new Promise(() => {});
      },
    });
    const names = ["pokey", "octo", "bolt", "fink", "ichi", "bandito", "fang", "brain", "crabatron", "projectx"];
    for (const name of names) queue.load(`/assets/monsters/${name}-anim@4x.png`).catch(() => {});
    expect(started).toHaveLength(2);

    let finishAsked = 0;
    const t = mount(
      async () => {
        finishAsked += 1;
        // At most three sheets hold a connection of the six: the finish has one.
        expect(queue.snapshot().active.small + queue.snapshot().active.full).toBeLessThanOrEqual(3);
        expect(queue.snapshot().waiting).toEqual({ small: [], full: [] });
        return { error: 0, result: RESULT };
      },
      true,
      run(),
      undefined,
      () => {
        queue.dropWaiting();
        return queue.hold();
      },
    );
    t.session.end();
    await settle();
    expect(finishAsked).toBe(1);
    // Nothing more was started for a fight that is over.
    expect(started).toHaveLength(2);
    expect(t.goToYard).toHaveBeenCalledTimes(1);
    consumeRaidResult();
  });

  it("opens the yard with a line when the raid was called off", async () => {
    const t = mount(async () => {
      throw new ApiError("refused", { status: 409, details: { data: { reason: "cancelled" } } });
    });
    t.session.end();
    await settle();
    expect(consumeRaidResult()).toBeNull();
    expect(consumeRaidNote()).toContain("called off");
    expect(t.goToYard).toHaveBeenCalledTimes(1);
  });

  it("offers the way back once the finish is slow, and only after the fight is over (reports 44, 45)", async () => {
    vi.useFakeTimers();
    try {
      const t = mount(() => new Promise(() => {}));
      const leaveButton = () =>
        [...t.notices.element.querySelectorAll("button")].find((one) => one.textContent === LEAVE_LABEL);
      // While the raid plays there is no way out.
      await vi.advanceTimersByTimeAsync(LEAVE_OFFER_MS * 2);
      expect(leaveButton()).toBeUndefined();

      t.session.end();
      await vi.advanceTimersByTimeAsync(LEAVE_OFFER_MS - 1);
      expect(leaveButton()).toBeUndefined();
      await vi.advanceTimersByTimeAsync(1);
      expect(leaveButton()).toBeDefined();
      // One short line and the button, nothing about servers (owner, 15 Nov).
      expect(t.notices.element.querySelector(".notice__text")?.textContent).toBe("Raid over");
      expect(LEAVE_LABEL).toBe("Back to yard");
      expect(LEAVE_TEXT.split(" ").length).toBeLessThanOrEqual(2);

      // Dismissed, it comes back while the screen still waits.
      t.notices.clear("raid-leave");
      await vi.advanceTimersByTimeAsync(LEAVE_OFFER_MS);
      leaveButton()!.click();
      expect(t.goToYard).toHaveBeenCalledTimes(1);
      expect(leaveButton()).toBeUndefined();
      t.teardown?.();
      await vi.advanceTimersByTimeAsync(LEAVE_OFFER_MS * 2);
      expect(leaveButton()).toBeUndefined();
    } finally {
      vi.useRealTimers();
    }
  });

  it("still opens the yard when landing the result throws", async () => {
    const t = mount(
      async () => ({ error: 0, result: RESULT }),
      true,
      run(),
      undefined,
      undefined,
      () => {
        throw new Error("a raid listener broke");
      },
    );
    const rejected = new Promise<unknown>((resolve) => {
      const onRejection = (reason: unknown) => {
        process.off("unhandledRejection", onRejection);
        resolve(reason);
      };
      process.on("unhandledRejection", onRejection);
    });
    t.session.end();
    await settle();
    expect(t.goToYard).toHaveBeenCalledTimes(1);
    expect(await rejected).toMatchObject({ message: "a raid listener broke" });
    consumeRaidResult();
  });

  it("says Moloch's raid called off is gone, not coming back", () => {
    expect(finishNotice({ kind: "cancelled" }, "moloch")).toBe(MOLOCH_RAID_GONE);
    expect(finishNotice({ kind: "cancelled" }, "legionnaire")).toContain("will be back");
  });

  it("keeps the result but does not leave once the scene has gone", async () => {
    let release: (value: unknown) => void = () => {};
    const t = mount(() => new Promise((resolve) => (release = resolve)));
    t.session.end();
    if (typeof t.teardown === "function") t.teardown();
    release({ error: 0, result: RESULT });
    await settle();
    expect(consumeRaidResult()).toEqual(RESULT);
    expect(t.goToYard).not.toHaveBeenCalled();
    expect(t.hudSlot.children).toHaveLength(0);
  });

  it("shows the trap banner before Don't Panic! on a Trojan Horse's fight (#327)", () => {
    vi.useFakeTimers();
    try {
      const t = mount(async () => ({}), true, run(true));
      expect(t.hudSlot.textContent).toBe(TRAP_BANNER);
      expect(t.session.playScript).not.toHaveBeenCalled();

      vi.advanceTimersByTime(TRAP_BANNER_MS);

      expect(t.session.playScript).toHaveBeenCalledTimes(1);
      expect(t.hudSlot.textContent).toBe(DONT_PANIC);
    } finally {
      vi.useRealTimers();
    }
  });

  it("a Christmas present: torn open under its own banner, the clock held until the fight starts (beta 13)", () => {
    vi.useFakeTimers();
    try {
      const plain = trojanRunWithHorse() as unknown as Record<string, unknown>;
      const { trojan: _trojan, ...rest } = plain;
      const fight = rest["fight"] as { yard: object };
      const theRun = {
        ...rest,
        fight: { ...fight, yard: { ...fight.yard, buildingdata: { 9: { X: 1_020, Y: -70, t: CHRISTMAS_GIFT_TYPE, id: 9 } } } },
        gift: true,
      } as unknown as RaidRun;
      const setBuildingDamage = vi.fn();
      const t = mount(async () => ({}), true, theRun, { setAnimFrame: vi.fn(), yardToWorld: vi.fn(), setBuildingDamage } as never);
      expect(t.hudSlot.textContent).toBe(GIFT_BANNER);
      expect(setBuildingDamage).toHaveBeenCalledWith(9, 0);
      expect(t.session.hold).toHaveBeenLastCalledWith(true);
      expect(t.session.playScript).not.toHaveBeenCalled();

      vi.advanceTimersByTime(GIFT_BANNER_MS);
      expect(t.session.playScript).toHaveBeenCalledTimes(1);
      expect(t.session.hold).toHaveBeenLastCalledWith(false);
      expect(t.hudSlot.textContent).toBe(DONT_PANIC);
    } finally {
      vi.useRealTimers();
    }
  });

  it("opens the belly door on each spawn and closes it shortly after (#327)", () => {
    vi.useFakeTimers();
    try {
      const t = mount(async () => ({}), true, trojanRunWithHorse());
      vi.advanceTimersByTime(TRAP_BANNER_MS); // the trap banner clears, the fight starts playing

      t.session.advanceTick(0); // the first wave's tick
      expect(t.renderer.setAnimFrame).toHaveBeenCalledTimes(1);
      expect(t.renderer.setAnimFrame).toHaveBeenLastCalledWith(HORSE_ID, 0, 1);

      vi.advanceTimersByTime(DOOR_OPEN_MS);
      expect(t.renderer.setAnimFrame).toHaveBeenCalledTimes(2);
      expect(t.renderer.setAnimFrame).toHaveBeenLastCalledWith(HORSE_ID, 0, 0);

      t.session.advanceTick(40); // the second wave's tick
      expect(t.renderer.setAnimFrame).toHaveBeenCalledTimes(3);
      expect(t.renderer.setAnimFrame).toHaveBeenLastCalledWith(HORSE_ID, 0, 1);

      vi.advanceTimersByTime(DOOR_OPEN_MS);
      expect(t.renderer.setAnimFrame).toHaveBeenCalledTimes(4);
      expect(t.renderer.setAnimFrame).toHaveBeenLastCalledWith(HORSE_ID, 0, 0);
    } finally {
      vi.useRealTimers();
    }
  });

  it("never touches the door on a plain wild raid (no horse on the fight's yard)", () => {
    const t = mount(async () => ({}));
    t.session.advanceTick(480);
    expect(t.renderer.setAnimFrame).not.toHaveBeenCalled();
  });
});
