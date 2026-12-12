// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { WatchLinkSocket } from "@/api/watchSocket";
import { consumeViewTarget } from "@/game/attack/attackTarget";
import { RELOAD_GAP_MS, openWatchYard, watchYardParam, type WatchYardDeps } from "./watchYard";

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
});
