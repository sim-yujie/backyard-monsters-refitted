import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { post, send, setAuthToken } from "./http";
import { installPointerSignal, PRESS_FRESH_MS, resetPointerSignal } from "./pointerSignal";

/**
 * The game's note on every write (patch 11.7, the bot ban wave): once the
 * pointer signal is installed (the game's entry, before anything is sent),
 * every POST carries `pi=`, `pi=n` when no press is fresh: a key, a timer,
 * Repeat's setup, a retry after a reconnect, the game's own requests. So the
 * server can count a real action with no note as not sent by the game page
 * (`server/src/services/watch/noNote.ts`). Reads carry nothing.
 */

let urls: string[] = [];
const listeners = new Map<string, (event: unknown) => void>();

beforeEach(() => {
  urls = [];
  resetPointerSignal();
  vi.stubGlobal("fetch", (url: string) => {
    urls.push(url);
    return Promise.resolve(new Response(JSON.stringify({ error: 0 }), { status: 200, headers: { "Content-Type": "application/json" } }));
  });
  installPointerSignal({ addEventListener: (type: string, fn: (event: unknown) => void) => listeners.set(type, fn) } as never);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  resetPointerSignal();
  setAuthToken(null);
});

describe("every write the game sends carries its note", () => {
  it("a write with no press at all (a timer, the game's own request) says pi=n", async () => {
    await post("/api/:apiVersion/bm/yard/bank", { buildingId: 1 });
    expect(urls[0]).toMatch(/[?&]pi=n(&|$)/);
  });

  it("a touch says t; a press gone stale (a key long after) says n again", async () => {
    vi.spyOn(performance, "now").mockReturnValue(1_000);
    listeners.get("pointerdown")!({ isTrusted: true, pointerType: "touch", timeStamp: 1_000 });
    await post("/api/:apiVersion/bm/yard/bank", {});
    vi.spyOn(performance, "now").mockReturnValue(1_000 + PRESS_FRESH_MS + 1);
    await post("/api/:apiVersion/bm/yard/bank", {});
    expect(urls[0]).toMatch(/[?&]pi=t(&|$)/);
    expect(urls[1]).toMatch(/[?&]pi=n(&|$)/);
  });

  it("a path with its own query keeps one query string; a read carries no note", async () => {
    await send("POST", "/worldmapv2/autoattack?x=1", { form: { a: 1 } });
    await send("GET", "/api/:apiVersion/bm/yard/state");
    expect(urls[0]).toMatch(/autoattack\?x=1&pi=n$/);
    expect(urls[0]!.split("?")).toHaveLength(2);
    expect(urls[1]).not.toContain("pi=");
  });

  it("a Repeat attack carries the no-press log's numbers even when pressed; another pressed write does not (patch 11.8)", async () => {
    vi.spyOn(performance, "now").mockReturnValue(1_000);
    listeners.get("pointerdown")!({ isTrusted: true, pointerType: "touch", timeStamp: 1_000 });
    vi.spyOn(performance, "now").mockReturnValue(1_400);
    await post("/worldmapv2/autoattack", { baseid: "1" });
    await post("/api/:apiVersion/bm/yard/bank", {});
    expect(urls[0]).toMatch(/[?&]pi=t&pa=400&ph=400&pk=t$/);
    expect(urls[1]).toMatch(/[?&]pi=t$/);
  });
});
