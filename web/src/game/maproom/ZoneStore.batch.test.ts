import { beforeEach, describe, expect, it, vi } from "vitest";
import { getArea, getAreas } from "@/api/maproom";
import { ApiError, NetworkError } from "@/api/http";
import type { GetAreaResponse } from "@/api/types";
import { AREA_BURST, RESOURCE_SYNC_SECONDS } from "@/config";
import { LIVE_BATCH, ZoneStore, type AreasFetcher } from "./ZoneStore";
import { zonePriority, zoneFor } from "./zones";

vi.mock("@/api/maproom", async (importOriginal) => ({
  ...await importOriginal<Record<string, unknown>>(), getArea: vi.fn(), getAreas: vi.fn(),
}));
const response = ({ x, y }: { x: number; y: number }): GetAreaResponse => ({ error: 0, x, y, data: {} });
const view = { minCol: 100, maxCol: 199, minRow: 100, maxRow: 109 };
let now = 1_000_000;
beforeEach(() => { now = 1_000_000; vi.clearAllMocks(); });

describe("normal zone batches", () => {
  it("uses getareas, with visible zones first in today's distance order, at most ten per request", async () => {
    vi.mocked(getAreas).mockImplementation(async (zones) => ({ error: 0, areas: zones.map(response) }));
    const store = new ZoneStore({ now: () => now, maxConcurrent: 1, pumpOnSettle: false });
    store.invalidateCell(0, 0);
    store.ensureVisible(view);
    await store.pump();
    const first = vi.mocked(getAreas).mock.calls[0]![0];
    expect(first).toHaveLength(LIVE_BATCH);
    expect(first.every((zone) => zone.x >= 100)).toBe(true);
    const priorities = first.map((zone) => zonePriority(zoneFor(zone.x, zone.y), { x: 149.5, y: 104.5 }));
    expect(priorities).toEqual([...priorities].sort((a, b) => a - b));
    await store.pump();
    expect(vi.mocked(getAreas).mock.calls[1]![0]).toEqual([{ x: 0, y: 0 }]);
    expect(getArea).not.toHaveBeenCalled();
  });

  it("keeps several batches in flight and spends one budget token on each", async () => {
    const starts: (() => void)[] = [];
    const fetcher = vi.fn<AreasFetcher>((zones) => new Promise((resolve) => starts.push(() => resolve(zones.map(response)))));
    const store = new ZoneStore({ areasFetcher: fetcher, now: () => now, maxConcurrent: 3, pumpOnSettle: false });
    store.ensureVisible({ minCol: 0, maxCol: 199, minRow: 0, maxRow: 199 });
    const pending = store.pump();
    expect(fetcher).toHaveBeenCalledTimes(3);
    expect(fetcher.mock.calls.every(([zones]) => zones.length <= 10)).toBe(true);
    await store.pump();
    expect(fetcher).toHaveBeenCalledTimes(3);
    for (const release of starts) release();
    await pending;
    // Fast successful batches can use the full burst, ten zones per token.
    fetcher.mockImplementation(async (zones) => zones.map(response));
    for (let round = 0; round < AREA_BURST; round++) await store.pump();
    expect(fetcher).toHaveBeenCalledTimes(AREA_BURST);
    expect(store.loadedZones).toBe(AREA_BURST * LIVE_BATCH);
  });

  it.each(["network", "busy", "short", "shifted"])("requeues every unanswered zone after %s, with one back-off", async (kind) => {
    const fetcher = vi.fn<AreasFetcher>(async (zones) => {
      if (kind === "network") throw new NetworkError("offline", undefined);
      if (kind === "busy") throw new ApiError("busy", { status: 503, body: { retry: 4 } });
      return kind === "short" ? zones.slice(0, 2).map(response) : zones.slice(2).map(response);
    });
    const onError = vi.fn();
    const store = new ZoneStore({ areasFetcher: fetcher, now: () => now, maxConcurrent: 1, onError });
    store.ensureVisible(view);
    await store.pump();
    expect(store.loadedZones).toBe(kind === "short" ? 2 : kind === "shifted" ? 8 : 0);
    expect(store.pendingRequests + store.loadedZones).toBe(10);
    expect(store.paused).toBe(true);
    expect(onError).toHaveBeenCalledTimes(kind === "busy" ? 0 : 1);
    const backoff = kind === "busy" ? 4000 : 1000;
    now += backoff - 1;
    await store.pump();
    expect(fetcher).toHaveBeenCalledTimes(1);
    now += 1;
    fetcher.mockImplementation(async (zones) => zones.map(response));
    await store.pump();
    expect(store.loadedZones).toBe(10);
    expect(store.pendingRequests).toBe(0);
  });

  it("sends resources on only one batch per sync interval", async () => {
    const fetcher = vi.fn<AreasFetcher>(async (zones) => zones.map(response));
    const store = new ZoneStore({ areasFetcher: fetcher, now: () => now });
    store.ensureVisible({ minCol: 0, maxCol: 99, minRow: 0, maxRow: 99 });
    await store.pump();
    expect(fetcher.mock.calls.filter(([, options]) => options?.sendResources)).toHaveLength(1);
    now += RESOURCE_SYNC_SECONDS * 1000;
    store.refreshVisible();
    await store.pump();
    expect(fetcher.mock.calls.filter(([, options]) => options?.sendResources)).toHaveLength(2);
  });
});

it("keeps distance order as a viewport larger than the queue is filled", async () => {
  const fetcher = vi.fn<AreasFetcher>(async (zones) => zones.map(response));
  const store = new ZoneStore({ areasFetcher: fetcher, now: () => now, maxConcurrent: 1, pumpOnSettle: false });
  store.ensureVisible({ minCol: 0, maxCol: 99, minRow: 0, maxRow: 99 });
  for (let round = 0; round < 10; round++) await store.pump();
  const distances = fetcher.mock.calls.flatMap(([zones]) => zones.map((zone) =>
    zonePriority(zoneFor(zone.x, zone.y), { x: 49.5, y: 49.5 })));
  expect(distances).toHaveLength(100);
  expect(distances).toEqual([...distances].sort((a, b) => a - b));
});

it("applies the rate-limit pause and bucket drain once for a whole failed batch", async () => {
  const fetcher = vi.fn<AreasFetcher>(async () => { throw new ApiError("slow down", { status: 429 }); });
  const error = vi.fn();
  const store = new ZoneStore({ areasFetcher: fetcher, now: () => now, maxConcurrent: 1, onError: error });
  store.ensureVisible(view);
  await store.pump();
  expect(store.pendingRequests).toBe(10);
  expect(error).toHaveBeenCalledTimes(1);
  now += 14_999;
  await store.pump();
  expect(fetcher).toHaveBeenCalledTimes(1);
  fetcher.mockImplementation(async (zones) => zones.map(response));
  now += 1;
  await store.pump();
  expect(store.loadedZones).toBe(10);
});
