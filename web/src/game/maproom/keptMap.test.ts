import { beforeEach, describe, expect, it, vi } from "vitest";
import type { BaseLoadResponse, GetAreaResponse, MapCell, SightResponse } from "@/api/types";
import { ApiError } from "@/api/http";
import { forgetKeptMap, KEPT_MAX_MS, KeptMap, mapKeyOf, openKeptMap, type MapHost } from "./keptMap";
import { ZoneStore, type ZoneRecord } from "./ZoneStore";

/** Map Room 2 kept in memory while the player is away (`docs/design/kept-map.md`). */

const NOW = 1_800_000_000_000;
let now = NOW;
let answers: Map<string, Partial<GetAreaResponse>>;
let asked: string[];
let fail: unknown;
let sightAnswer: SightResponse;

const camp = (over: Record<string, unknown> = {}): MapCell =>
  ({ uid: 0, b: 1, i: 150, bid: "1", n: "Kozu", l: 30, dm: 0, d: 0, ...over }) as unknown as MapCell;
const own = (over: Record<string, unknown> = {}): MapCell =>
  ({ uid: 7, b: 3, bid: "9", n: "me", mine: 1, dm: 0, d: 0, ...over }) as unknown as MapCell;

const save = (over: Partial<BaseLoadResponse> = {}): BaseLoadResponse =>
  ({ worldid: "w", baseid: "500", homebase: ["5", "5"], ...over }) as BaseLoadResponse;

const host = () => {
  const drawn = new Map<number, ZoneRecord>();
  const heard: string[] = [];
  const it: MapHost = {
    onZone: (zone) => void drawn.set(zone.id, zone),
    onZoneRefreshed: () => undefined,
    onForgotten: (zones) => zones.forEach((zone) => drawn.delete(zone.id)),
    onSightChanged: () => void heard.push("sight"),
    onResources: () => void heard.push("resources"),
    onAlliance: (id) => void heard.push(`alliance ${id}`),
    onAllianceRoster: (roster) => void heard.push(`roster ${roster.map((one) => one.name).join()}`),
    onError: (error) => void heard.push(`error ${error.kind}`),
    onAuthFailure: () => void heard.push("auth"),
  };
  return { host: it, drawn, heard };
};

const make = (): KeptMap =>
  new KeptMap({
    userId: 7,
    now: () => now,
    sightFetcher: async () => sightAnswer,
    store: new ZoneStore({
      now: () => now,
      random: () => 0,
      fetcher: async (x, y) => {
        asked.push(`${x},${y}`);
        if (fail) throw fail;
        return { error: 0, x, y, data: {}, zv: 1, ...answers.get(`${x},${y}`) } as unknown as GetAreaResponse;
      },
    }),
  });

const VIEW = { minCol: 1, maxCol: 8, minRow: 1, maxRow: 8 };
const look = async (kept: KeptMap): Promise<void> => {
  kept.store.ensureVisible(VIEW);
  await kept.store.pump();
};

beforeEach(() => {
  now = NOW;
  asked = [];
  fail = null;
  answers = new Map([["0,0", { data: { 3: { 4: camp() } }, zv: 5, sv: "s1" }]]);
  sightAnswer = { error: 0, sv: "s1", sources: [{ x: 4, y: 4, reach: 10 }], revealed: [] } as unknown as SightResponse;
  forgetKeptMap();
});

const visited = async (): Promise<KeptMap> => {
  const kept = make();
  kept.open(host().host);
  kept.takeOwnYard(save());
  await kept.sight.refresh();
  await look(kept);
  return kept;
};

describe("KeptMap", () => {
  it("hands the next scene every zone, the alliance and the roster, with no request", async () => {
    answers.get("0,0")!.myalliance = 3;
    answers.get("0,0")!.alliancedata = [{ alliance_id: 3, name: "Us", image: 2 }] as never;
    const kept = await visited();
    expect(kept.canShow).toBe(true);
    kept.close({ id: "5-0", heardAt: now });
    asked = [];

    const back = host();
    kept.open(back.host);
    kept.show();
    await look(kept);
    expect([...back.drawn.keys()]).toEqual([0]);
    expect(back.heard).toEqual(["alliance 3", "roster Us"]);
    expect(asked).toEqual([]);
    expect(kept.livePlace).toEqual({ id: "5-0", heardAt: now });
  });

  it("asks again only the zones whose version moved while it was closed", async () => {
    const kept = await visited();
    kept.store.ensureVisible({ minCol: 1, maxCol: 18, minRow: 1, maxRow: 8 });
    await kept.store.pump();
    kept.close(null);
    asked = [];
    kept.open(host().host);
    kept.show();
    kept.store.ensureVisible({ minCol: 1, maxCol: 18, minRow: 1, maxRow: 8 });
    kept.store.applyVersions([[0, 5], [10000, 2]], true);
    await kept.store.pumpLive();
    expect(asked).toEqual(["10,0"]);
  });

  it("asks the player's own cells again: their armies move no version", async () => {
    answers.set("0,0", { data: { 3: { 4: own() } }, zv: 5, sv: "s1" });
    const kept = await visited();
    kept.close(null);
    asked = [];
    const back = host();
    kept.open(back.host);
    kept.show();
    answers.set("0,0", { data: { 3: { 4: own({ m: { housed: { C1: 9 } } }) } }, zv: 5, sv: "s1" });
    kept.refreshOwn();
    await kept.store.pump();
    expect(asked).toEqual(["0,0"]);
    expect(kept.store.getCell(3, 4)).toMatchObject({ m: { housed: { C1: 9 } } });
  });

  it("a camp that regrew and a shield that ended while it was closed show as they are now", async () => {
    const at = NOW / 1000;
    answers.set("0,0", {
      data: { 3: { 4: camp({ dm: 60, rg: at + 100 }), 5: { ...own(), uid: 8, mine: 0, p: 1, pe: at + 200 } as never } },
      zv: 5,
      sv: "s1",
    });
    const kept = await visited();
    kept.close(null);
    now += 150_000;
    const back = host();
    kept.open(back.host);
    kept.show();
    expect(back.drawn.get(0)!.data["3"]!["4"]).toMatchObject({ dm: 0 });
    expect(back.drawn.get(0)!.data["3"]!["5"]).toMatchObject({ p: 1 });
    // By the server's clock, not this device's.
    kept.clockOffset = 100;
    kept.close(null);
    kept.open(back.host);
    kept.show();
    expect(back.drawn.get(0)!.data["3"]!["5"]).toMatchObject({ p: 0 });
  });

  it("an answer or a failure landing while it is closed reaches no scene, and the answer is kept", async () => {
    const first = host();
    const kept = make();
    kept.open(first.host);
    kept.takeOwnYard(save());
    kept.store.ensureVisible(VIEW);
    const flight = kept.store.pump();
    kept.close(null);
    await flight;
    expect(first.drawn.size).toBe(0);
    expect(kept.store.getCell(3, 4)).toBeDefined();

    fail = new ApiError("no", { status: 401 });
    kept.open(first.host);
    kept.store.invalidateCell(3, 4);
    const second = kept.store.pump();
    kept.close(null);
    await second;
    expect(first.heard).toEqual([]);

    // And the refusal does not hold back the next visit.
    fail = null;
    const back = host();
    kept.open(back.host);
    kept.store.invalidateCell(3, 4);
    await kept.store.pump();
    expect(back.drawn.size + back.heard.length).toBeGreaterThan(0);
  });

  it("a sight change landing while it is closed drops what may no longer be seen, before anything is shown", async () => {
    const kept = await visited();
    kept.close(null);
    sightAnswer = { error: 0, sv: "s2", sources: [], revealed: [] } as unknown as SightResponse;
    await kept.sight.refresh();
    const back = host();
    kept.open(back.host);
    expect(kept.store.loadedZones).toBe(0);
    expect(kept.canShow).toBe(false);
    kept.show();
    expect(back.drawn.size).toBe(0);
  });

  it("forgets everything for another world, another yard or a moved main yard, and only then", async () => {
    for (const [other, forgets] of [
      [save(), false],
      [save({ resources: { r1: 5 } as never }), false],
      [save({ worldid: "w2" }), true],
      [save({ baseid: "501" }), true],
      [save({ homebase: ["6", "5"] as never }), true],
    ] as const) {
      const kept = await visited();
      kept.close({ id: "5-0", heardAt: now });
      const back = host();
      kept.open(back.host);
      kept.show();
      expect(kept.takeOwnYard(other)).toBe(forgets);
      expect(back.drawn.size).toBe(forgets ? 0 : 1);
      expect(kept.store.loadedZones).toBe(forgets ? 0 : 1);
      expect(kept.livePlace === null).toBe(forgets);
    }
  });

  it("the main yard moved on the open map keeps its zones; another world never does", async () => {
    const kept = await visited();
    expect(kept.takeOwnYard(save({ homebase: ["6", "5"] as never }), true)).toBe(false);
    expect(kept.store.loadedZones).toBe(1);
    expect(kept.takeOwnYard(save({ worldid: "w2" }), true)).toBe(true);
    expect(kept.store.loadedZones).toBe(0);
  });

  it("knows a home cell sent as text or as numbers as the same", () => {
    expect(mapKeyOf(save({ homebase: [5, 5] as never }))).toBe(mapKeyOf(save()));
  });
});

describe("openKeptMap", () => {
  it("is one account's, and gone once closed too long", () => {
    vi.useFakeTimers({ now: NOW });
    const mine = openKeptMap(7);
    mine.close(null);
    expect(openKeptMap(7)).toBe(mine);
    vi.setSystemTime(NOW + KEPT_MAX_MS + 1);
    const later = openKeptMap(7);
    expect(later).not.toBe(mine);
    expect(openKeptMap(8)).not.toBe(later);
    expect(openKeptMap(7)).not.toBe(later);
    expect(openKeptMap(null)).not.toBe(openKeptMap(null));
    vi.useRealTimers();
  });
});
