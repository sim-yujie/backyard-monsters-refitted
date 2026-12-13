// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { WatchLinkSocket } from "@/api/watchSocket";
import { consumeViewTarget, peekViewTarget, setViewTarget } from "@/game/attack/attackTarget";
import {
  RELOAD_GAP_MS,
  openWatchYard,
  stopWatchYard,
  takeWatchYardParam,
  watchSceneOpening,
  watchYardParam,
  watchYardRunning,
  withWatchYardLeave,
  type AddressBar,
  type WatchYardDeps,
} from "./watchYard";

/**
 * The live yard view: only the owner gets it; it opens the watched player's
 * main yard read-only (no attack), and opens it again after their actions,
 * at most once every few seconds.
 */

class FakeSocket implements WatchLinkSocket {
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onclose: ((event: { code: number }) => void) | null = null;
  send(): void {}
  close(): void {}
  push(message: unknown): void {
    this.onmessage?.({ data: JSON.stringify(message) });
  }
}

describe("the live yard view", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    stopWatchYard();
    vi.useRealTimers();
    consumeViewTarget();
  });

  const depsWith = (owner: boolean) => {
    const sockets: FakeSocket[] = [];
    const deps: WatchYardDeps = {
      isOwner: async () => owner,
      yardOf: async () => ({ baseid: "250301", name: "yardtester" }),
      ticket: async () => ({ server: "localhost:3552", ticket: "t" }),
      socket: () => {
        const socket = new FakeSocket();
        sockets.push(socket);
        return socket;
      },
    };
    return { deps, sockets };
  };

  it("reads the player from the address", () => {
    expect(watchYardParam("?watchYard=2503")).toBe(2503);
    expect(watchYardParam("?watchYard=0")).toBeNull();
    expect(watchYardParam("?watchYard=abc")).toBeNull();
    expect(watchYardParam("")).toBeNull();
  });

  it("does nothing for anyone but the owner", async () => {
    const { deps } = depsWith(false);
    expect(await openWatchYard(2503, () => undefined, deps)).toBeNull();
    expect(consumeViewTarget()).toBeNull();
  });

  it("opens the yard read-only, and again after actions, at most once every few seconds", async () => {
    const { deps, sockets } = depsWith(true);
    const reloads: number[] = [];
    const watch = await openWatchYard(2503, () => reloads.push(Date.now()), deps);
    expect(watch).not.toBeNull();
    expect(consumeViewTarget()).toMatchObject({ baseid: "250301", kind: "main", attack: null });
    await vi.advanceTimersByTimeAsync(0);
    const socket = sockets[0]!;
    socket.push({ type: "watch.ok", u: 2503 });
    for (let i = 0; i < 5; i++) socket.push({ type: "watch.event", u: 2503, w: 1, e: { at: i, kind: "action" } });
    await vi.advanceTimersByTimeAsync(1_000);
    expect(reloads.length).toBe(1);
    expect(consumeViewTarget()?.baseid).toBe("250301");
    socket.push({ type: "watch.event", u: 2503, w: 1, e: { at: 9, kind: "action" } });
    await vi.advanceTimersByTimeAsync(1_000);
    expect(reloads.length).toBe(1);
    await vi.advanceTimersByTimeAsync(RELOAD_GAP_MS);
    expect(reloads.length).toBe(2);
    watch!.stop();
  });

  /** An address bar at `search`, recording what the page's history is told. */
  const barAt = (search: string, hash = "") => {
    const urls: string[] = [];
    const bar: AddressBar = {
      location: { pathname: "/", search, hash },
      history: { state: { keep: 1 }, replaceState: (_state: unknown, _unused: string, url?: string | URL | null) => void urls.push(String(url)) },
    };
    return { bar, urls };
  };

  /** Opens the watch, as the boot does, and lets its socket say it is on. */
  const watching = async () => {
    const { deps, sockets } = depsWith(true);
    const reloads: number[] = [];
    const watch = await openWatchYard(2503, () => reloads.push(Date.now()), deps);
    await vi.advanceTimersByTimeAsync(0);
    const socket = sockets[0]!;
    socket.push({ type: "watch.ok", u: 2503 });
    const act = async (at: number) => {
      socket.push({ type: "watch.event", u: 2503, w: 1, e: { at, kind: "action" } });
      await vi.advanceTimersByTimeAsync(RELOAD_GAP_MS + 1_000);
    };
    return { watch, reloads, act };
  };

  describe("patch 11.4: the Live yard link opens once", () => {
    it("takes watchYard off the address as it reads it, keeping the rest", () => {
      const { bar, urls } = barAt("?ref=desk&watchYard=2223&x=1", "#top");
      expect(takeWatchYardParam(bar)).toBe(2223);
      expect(urls).toEqual(["/?ref=desk&x=1#top"]);
      const alone = barAt("?watchYard=2223");
      expect(takeWatchYardParam(alone.bar)).toBe(2223);
      expect(alone.urls).toEqual(["/"]);
    });

    it("leaves an address without it alone, and drops a bad one too", () => {
      const none = barAt("?ref=desk");
      expect(takeWatchYardParam(none.bar)).toBeNull();
      expect(none.urls).toEqual([]);
      const bad = barAt("?watchYard=abc");
      expect(takeWatchYardParam(bad.bar)).toBeNull();
      expect(bad.urls).toEqual(["/"]);
    });

    it("keeps watching while the yard scene opens the watched yard, its reloads included", async () => {
      const { reloads, act } = await watching();
      watchSceneOpening(true);
      expect(watchYardRunning()).toBe(true);
      consumeViewTarget();
      await act(1);
      expect(reloads.length).toBe(1);
      watchSceneOpening(true);
      expect(watchYardRunning()).toBe(true);
    });

    it("stops when the owner goes Home, and never pulls them back", async () => {
      const { reloads, act } = await watching();
      watchSceneOpening(true);
      consumeViewTarget();
      // Home: the yard scene opens with no view target (the own yard).
      watchSceneOpening(true);
      expect(watchYardRunning()).toBe(false);
      await act(2);
      await act(3);
      expect(reloads.length).toBe(0);
      expect(peekViewTarget()).toBeNull();
    });

    it("stops on the Map, on another yard, or on any other screen", async () => {
      for (const leave of [
        () => watchSceneOpening(false),
        () => {
          setViewTarget({ baseid: "999", kind: "main", name: "someone", attack: null, refusal: null });
          watchSceneOpening(true);
        },
      ]) {
        const { reloads, act } = await watching();
        watchSceneOpening(true);
        consumeViewTarget();
        leave();
        consumeViewTarget();
        expect(watchYardRunning()).toBe(false);
        await act(4);
        expect(reloads.length).toBe(0);
      }
    });

    it("a screen wrapped by withWatchYardLeave checks before it opens", async () => {
      await watching();
      consumeViewTarget();
      const entered: string[] = [];
      const map = withWatchYardLeave(false, () => ({ enter: () => void entered.push("map") }))();
      await map.enter?.({} as never);
      expect(entered).toEqual(["map"]);
      expect(watchYardRunning()).toBe(false);
    });
  });
});
