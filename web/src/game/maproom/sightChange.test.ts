import { afterEach, describe, expect, it, vi } from "vitest";
import type { GetAreaResponse } from "@/api/types";
import { setHexShape } from "@/game/HexGrid";
import { SightServer, type SightWorld } from "@/testing/sightServer";
import { Sight, type SightListener } from "./Sight";
import { ZoneStore, type AreaFetcher, type ZoneRecord } from "./ZoneStore";
import { zoneFor } from "./zones";

/**
 * A sight change forgets only the zones it can reach (map lag, 25 Nov 2026). An alliance mate
 * taking one outpost used to empty the whole map cache (`dropAll`); now the zones the mate's new
 * circle touches are dropped and refetched, and every other zone stays. The "no memory" rule
 * (`fog-of-war.md` §6) still holds: a zone any of whose cells gained or lost sight is forgotten.
 */

afterEach(() => setHexShape("flat"));

const own = { x: 105, y: 105, reach: 6 };
const mate = { x: 305, y: 305, reach: 6 };
const mateOutpost = { x: 335, y: 305, reach: 3 };

/** A store holding zones round both circles, and the sight, both answered by `server`. */
const storeWith = async (shape: "flat" | "pointy", onDrop: (dropped: ZoneRecord[]) => void) => {
  const server = new SightServer({ own: [own], mates: [mate] }, shape);
  const fetcher: AreaFetcher = (x, y) => {
    const data: GetAreaResponse["data"] = {};
    for (let cx = x; cx <= x + 10; cx++) {
      data[String(cx)] = {};
      for (let cy = y; cy <= y + 10; cy++) data[String(cx)]![String(cy)] = server.visible(cx, cy) ? { i: 120 } : { fog: 1 };
    }
    return Promise.resolve({ error: 0, x, y, data, sv: server.sv });
  };
  const store = new ZoneStore({ fetcher, maxConcurrent: 64 });
  const sight = new Sight({
    fetcher: async (have) => server.answer(have),
    onChange: (keep, next) => onDrop(store.applySight(keep, next)),
  });
  await sight.refresh();
  for (const range of [
    { minCol: 100, maxCol: 115, minRow: 100, maxRow: 115 },
    { minCol: 300, maxCol: 345, minRow: 300, maxRow: 315 },
  ]) {
    store.ensureVisible(range);
    for (let round = 0; round < 10 && store.pendingRequests > 0; round++) await store.pump();
  }
  return { store, sight, server };
};

/** The sight becomes `world` and the map hears of it. */
const change = async (sight: Sight, server: SightServer, world: SightWorld): Promise<void> => {
  const from = sight.sv;
  server.set(world);
  sight.take({ from, ...server.answer(from) });
};

const ids = (zones: readonly ZoneRecord[]) => zones.map((zone) => zone.id).sort((a, b) => a - b);

describe.each(["flat", "pointy"] as const)("a sight change on %s-top hexes", (shape) => {
  it("keeps the zones a mate's one new outpost cannot reach, and drops the ones it does", async () => {
    setHexShape(shape);
    const onDrop = vi.fn();
    const { store, sight, server } = await storeWith(shape, onDrop);
    const before = store.loadedZones;
    expect(before).toBeGreaterThan(6);
    onDrop.mockClear();

    await change(sight, server, { own: [own], mates: [mate, mateOutpost] });

    expect(onDrop).toHaveBeenCalledTimes(1);
    const dropped: ZoneRecord[] = onDrop.mock.calls[0]![0];
    // The new circle (335,305 reach 3) lies in zones 330 and, at its edge, the ones beside.
    expect(ids(dropped)).toContain(zoneFor(335, 305).id);
    expect(dropped.every((zone) => zone.originX >= 320)).toBe(true);
    // The player's own zones and the mate's old ones stay, now stamped with the new sight.
    expect(store.getZone(zoneFor(105, 105).id)?.sv).toBe(server.sv);
    expect(store.getZone(zoneFor(305, 305).id)?.sv).toBe(server.sv);
    expect(store.loadedZones).toBe(before - dropped.length);
  });

  it("drops every zone a lost circle lit, and keeps the rest", async () => {
    setHexShape(shape);
    const onDrop = vi.fn();
    const { store, sight, server } = await storeWith(shape, onDrop);
    onDrop.mockClear();

    await change(sight, server, { own: [own], mates: [] });

    const dropped: ZoneRecord[] = onDrop.mock.calls[0]![0];
    expect(ids(dropped)).toContain(zoneFor(305, 305).id);
    expect(store.getZone(zoneFor(305, 305).id)).toBeUndefined();
    expect(store.getZone(zoneFor(105, 105).id)?.sv).toBe(server.sv);
  });

  it("judges a zone cut to a sight the map never held by its own cells", async () => {
    setHexShape(shape);
    const onDrop = vi.fn();
    const { store, sight, server } = await storeWith(shape, onDrop);
    // Two zones refetched between two changes the map hears of as one.
    const between = { x: 312, y: 305, reach: 3 };
    server.set({ own: [own], mates: [mate, between] });
    const from = sight.sv;
    store.invalidateCell(105, 105);
    store.invalidateCell(315, 305);
    for (let round = 0; round < 10 && store.pendingRequests > 0; round++) await store.pump();
    onDrop.mockClear();

    server.set({ own: [own], mates: [mate, mateOutpost] });
    sight.take({ from, ...server.answer(from) });

    // The first shows what it still may; the second shows ground that is dark again.
    expect(store.getZone(zoneFor(105, 105).id)?.sv).toBe(server.sv);
    expect(store.getZone(zoneFor(315, 305).id)).toBeUndefined();
  });

  it("never keeps a zone one of whose cells gained or lost sight", async () => {
    setHexShape(shape);
    let seed = 5;
    const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
    const source = () => ({ x: Math.floor(rnd() * 60), y: Math.floor(rnd() * 60), reach: 1 + Math.floor(rnd() * 8) });
    for (let round = 0; round < 15; round++) {
      const mates = Array.from({ length: 6 }, source);
      const was = new SightServer({ own: [own], mates }, shape);
      const server = new SightServer({ own: [own], mates }, shape);
      let keep: Parameters<SightListener>[0] = () => false;
      const sight = new Sight({ fetcher: async (have) => server.answer(have), onChange: (next) => (keep = next) });
      await sight.refresh();
      const sv = sight.sv;
      server.set({ own: [own], mates: rnd() < 0.5 ? [...mates, source()] : mates.slice(1) });
      await sight.refresh();
      let kept = 0;
      for (let zx = -2; zx < 10; zx++) {
        for (let zy = -2; zy < 10; zy++) {
          const zone = { id: 0, originX: ((zx + 80) % 80) * 10, originY: ((zy + 80) % 80) * 10, sv };
          if (!keep(zone)) continue;
          kept += 1;
          for (let x = zone.originX; x <= zone.originX + 10; x++) {
            for (let y = zone.originY; y <= zone.originY + 10; y++) expect(server.visible(x, y)).toBe(was.visible(x, y));
          }
        }
      }
      expect(kept).toBeGreaterThan(20);
    }
  }, 30_000);
});
