// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { IdleState, IdleWatch } from "@/game/presence/idleWatch";
import type { Scene, SceneContext } from "./SceneManager";
import { RESULT_MS, withIdle } from "./idleScene";

/** Every game screen holds the idle watch; an attack or a replay also defers the disconnect (#271). */

const fakeIdle = () => {
  const log: string[] = [];
  let state: IdleState = IdleState.WATCHING;
  const counted = (name: string) =>
    vi.fn(() => {
      log.push(`${name}+`);
      let released = false;
      return () => {
        if (released) return;
        released = true;
        log.push(`${name}-`);
      };
    });
  return {
    log,
    hold: counted("hold"),
    defer: counted("defer"),
    activity: vi.fn(),
    get state() {
      return state;
    },
    set state(next: IdleState) {
      state = next;
    },
  };
};

const context = {} as SceneContext;

const recording = (log: string[]): Scene => ({
  enter: () => void log.push("enter"),
  exit: () => void log.push("exit"),
  update: () => void log.push("update"),
  resize: () => void log.push("resize"),
});

describe("withIdle", () => {
  it("holds the watch from before enter to after exit", async () => {
    const idle = fakeIdle();
    const scene = withIdle(() => recording(idle.log), idle)();
    await scene.enter?.(context);
    scene.update?.(0.016);
    scene.exit?.();
    expect(idle.log).toEqual(["hold+", "enter", "update", "exit", "hold-"]);
    expect(idle.defer).not.toHaveBeenCalled();
  });

  it("defers for an attack and gives the deferral back before the hold", async () => {
    const idle = fakeIdle();
    const scene = withIdle(() => recording(idle.log), idle, { defer: true })();
    await scene.enter?.(context);
    scene.exit?.();
    expect(idle.log).toEqual(["hold+", "defer+", "enter", "exit", "defer-", "hold-"]);
  });

  it("gives everything back when the scene's exit throws", async () => {
    const idle = fakeIdle();
    const scene = withIdle(
      () => ({
        exit: () => {
          throw new Error("boom");
        },
      }),
      idle,
      { defer: true },
    )();
    await scene.enter?.(context);
    expect(() => scene.exit?.()).toThrow("boom");
    expect(idle.log).toEqual(["hold+", "defer+", "defer-", "hold-"]);
  });

  it("never starts a screen opened after the disconnect", async () => {
    const idle = fakeIdle();
    idle.state = IdleState.DISCONNECTED;
    const scene = withIdle(() => recording(idle.log), idle)();
    await scene.enter?.(context);
    scene.update?.(0.016);
    scene.resize?.(800, 600);
    scene.exit?.();
    expect(idle.log).toEqual(["hold+", "hold-"]);
  });
});

describe("an attack whose battle is over (owner, 28 Dec 2026)", () => {
  const MINUTE = 60_000;
  const fought = async (battleMinutes: number) => {
    vi.useFakeTimers();
    const onWarn = vi.fn();
    const onDisconnect = vi.fn();
    const idle = new IdleWatch({ onWarn, onCancelWarn: vi.fn(), onDisconnect });
    let tell = (): void => {};
    const heard = vi.fn();
    const over = (listener: () => void) => {
      tell = listener;
      return heard;
    };
    const scene = withIdle(() => ({}), idle, { defer: true, over })();
    await scene.enter?.(context);
    vi.advanceTimersByTime(battleMinutes * MINUTE);
    return { idle, scene, onWarn, onDisconnect, heard, tell: () => tell() };
  };
  afterEach(() => vi.useRealTimers());

  it("never disconnects during the battle, then asks 9 minutes after it and disconnects at 10", async () => {
    const { idle, tell, onWarn, onDisconnect } = await fought(12);
    expect(onDisconnect).not.toHaveBeenCalled();
    tell();
    vi.advanceTimersByTime(9 * MINUTE - 1000);
    expect(onWarn).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1000);
    expect(onWarn).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(MINUTE);
    expect(onDisconnect).toHaveBeenCalledWith("idle");
    idle.destroy();
  });

  it("a touch on the result starts the ten minutes again", async () => {
    const { idle, tell, onDisconnect } = await fought(5);
    tell();
    vi.advanceTimersByTime(8 * MINUTE);
    idle.activity();
    vi.advanceTimersByTime(9 * MINUTE);
    expect(onDisconnect).not.toHaveBeenCalled();
    idle.destroy();
  });

  it("protection that ran out in the battle leaves the result up for its two minutes", async () => {
    const { idle, tell, onDisconnect } = await fought(5);
    idle.lapse(true);
    tell();
    vi.advanceTimersByTime(RESULT_MS - 1000);
    expect(onDisconnect).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1000);
    expect(onDisconnect).toHaveBeenCalledWith("protection");
    idle.destroy();
  });

  it("leaving the result stops everything", async () => {
    const { idle, scene, tell, onDisconnect } = await fought(5);
    tell();
    scene.exit?.();
    vi.advanceTimersByTime(20 * MINUTE);
    expect(onDisconnect).not.toHaveBeenCalled();
    idle.destroy();
  });
});
